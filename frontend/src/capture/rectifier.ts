// Draws the TV region of a video frame as a flat 16:9 picture, on the GPU.
import { boxInQuad, squareToQuad, type Mat3, type Quad } from './homography';
import type { MeterBox } from './meterLock';
import type { GreyImage } from './percentReader';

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

  constructor(width = OUTPUT_W, height = OUTPUT_H) {
    this.canvas = document.createElement('canvas');
    this.canvas.width = width;
    this.canvas.height = height;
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

  /** Draws the part of the uploaded frame that `m` maps to, `x` pixels in. */
  private draw(m: Mat3, x: number, width: number, height: number): void {
    const { gl } = this;
    // WebGL takes matrices column by column.
    const columns = [m[0], m[3], m[6], m[1], m[4], m[7], m[2], m[5], m[8]];
    gl.viewport(x, 0, width, height);
    gl.uniformMatrix3fv(this.mapLocation, false, columns);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }

  private upload(video: HTMLVideoElement): void {
    const { gl } = this;
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, video);
  }

  toJpeg(video: HTMLVideoElement, quad: Quad): Promise<Blob> {
    this.upload(video);
    this.draw(squareToQuad(quad), 0, OUTPUT_W, OUTPUT_H);
    return new Promise((resolve, reject) => {
      this.canvas.toBlob(
        (blob) => (blob ? resolve(blob) : reject(new Error('Could not encode the frame'))),
        'image/jpeg',
        JPEG_QUALITY,
      );
    });
  }

  /** The red channel of several same-sized boxes of the straightened picture.
   *  The canvas must be at least `boxes.length * width` by `height`. */
  redBoxes(
    video: HTMLVideoElement,
    quad: Quad,
    boxes: readonly MeterBox[],
    width: number,
    height: number,
  ): GreyImage[] {
    const { gl } = this;
    this.upload(video);
    boxes.forEach((box, i) => {
      const place = {
        x: box.x / OUTPUT_W,
        y: box.y / OUTPUT_H,
        w: (width * box.scale) / OUTPUT_W,
        h: (height * box.scale) / OUTPUT_H,
      };
      this.draw(boxInQuad(quad, place), i * width, width, height);
    });
    const total = boxes.length * width;
    const rgba = new Uint8Array(total * height * 4);
    gl.readPixels(0, 0, total, height, gl.RGBA, gl.UNSIGNED_BYTE, rgba);
    return boxes.map((_, i) => {
      const data = new Uint8Array(width * height);
      for (let row = 0; row < height; row++) {
        // readPixels starts from the bottom row.
        const from = (height - 1 - row) * total + i * width;
        for (let col = 0; col < width; col++) {
          data[row * width + col] = rgba[(from + col) * 4];
        }
      }
      return { data, width, height };
    });
  }
}
