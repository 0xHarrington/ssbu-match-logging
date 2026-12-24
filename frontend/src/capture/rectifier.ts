// Draws the TV region of a video frame as a flat 16:9 picture, on the GPU.
import { squareToQuad, type Quad } from './homography';

export const OUTPUT_W = 1280;
export const OUTPUT_H = 720;
const JPEG_QUALITY = 0.85;

// Both the output coordinate and the texture run top to bottom, so nothing
// needs flipping on upload.
const VERTEX = `
attribute vec2 a_uv;
varying vec2 v_uv;
void main() {
  v_uv = a_uv;
  gl_Position = vec4(a_uv.x * 2.0 - 1.0, 1.0 - a_uv.y * 2.0, 0.0, 1.0);
}`;

const FRAGMENT = `
precision highp float;
varying vec2 v_uv;
uniform sampler2D u_frame;
uniform mat3 u_map;
void main() {
  vec3 p = u_map * vec3(v_uv, 1.0);
  gl_FragColor = vec4(texture2D(u_frame, p.xy / p.z).rgb, 1.0);
}`;

function compile(gl: WebGLRenderingContext, type: number, source: string): WebGLShader {
  const shader = gl.createShader(type);
  if (!shader) throw new Error('Could not create a shader');
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    throw new Error(`Shader failed: ${gl.getShaderInfoLog(shader) ?? 'unknown'}`);
  }
  return shader;
}

export class Rectifier {
  private readonly canvas: HTMLCanvasElement;
  private readonly gl: WebGLRenderingContext;
  private readonly mapLocation: WebGLUniformLocation | null;

  constructor() {
    this.canvas = document.createElement('canvas');
    this.canvas.width = OUTPUT_W;
    this.canvas.height = OUTPUT_H;
    const gl = this.canvas.getContext('webgl', { preserveDrawingBuffer: true });
    if (!gl) throw new Error('This browser cannot process the camera picture (no WebGL)');
    this.gl = gl;

    const program = gl.createProgram();
    gl.attachShader(program, compile(gl, gl.VERTEX_SHADER, VERTEX));
    gl.attachShader(program, compile(gl, gl.FRAGMENT_SHADER, FRAGMENT));
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      throw new Error(`Shader link failed: ${gl.getProgramInfoLog(program) ?? 'unknown'}`);
    }
    gl.useProgram(program);
    this.mapLocation = gl.getUniformLocation(program, 'u_map');

    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]), gl.STATIC_DRAW);
    const uv = gl.getAttribLocation(program, 'a_uv');
    gl.enableVertexAttribArray(uv);
    gl.vertexAttribPointer(uv, 2, gl.FLOAT, false, 0, 0);

    gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
    // Video frames are not power-of-two sized, which WebGL 1 only samples
    // with clamped edges and no mipmaps.
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  }

  /** iOS can drop the GPU context while the page is in the background. */
  get lost(): boolean {
    return this.gl.isContextLost();
  }

  toJpeg(video: HTMLVideoElement, quad: Quad): Promise<Blob> {
    const { gl } = this;
    const m = squareToQuad(quad);
    // WebGL takes matrices column by column.
    const columns = [m[0], m[3], m[6], m[1], m[4], m[7], m[2], m[5], m[8]];
    gl.viewport(0, 0, OUTPUT_W, OUTPUT_H);
    gl.uniformMatrix3fv(this.mapLocation, false, columns);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, video);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    return new Promise((resolve, reject) => {
      this.canvas.toBlob(
        (blob) => (blob ? resolve(blob) : reject(new Error('Could not encode the frame'))),
        'image/jpeg',
        JPEG_QUALITY,
      );
    });
  }
}
