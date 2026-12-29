// Cuts damage meters out of the raw frames of an iPhone HDR recording, with the
// same colours and geometry as backend/tools/build_percent_templates.py, which
// made the digit shapes the reader compares with.
import { project, squareToQuad, type Mat3 } from '../../src/capture/homography';
import { WIDE_HEIGHT, wideBox, type MeterBox } from '../../src/capture/meterLock';
import type { GreyImage } from '../../src/capture/percentReader';

/** The TV's corners in video pixels: top-left, top-right, bottom-right, bottom-left. */
export type QuadPx = readonly (readonly [number, number])[];

/** The rows of the video that hold the meters. */
export interface StripLayout {
  readonly top: number;
  readonly width: number;
  readonly height: number;
}

/** 16-bit RGB, as HLG signal. */
export interface Strip extends StripLayout {
  readonly data: Uint16Array;
}

const PICTURE = { width: 1280, height: 720 };
/** Spare picture rows, for a meter that turns out to sit a little off. */
const SPARE_ROWS = 16;

// HLG (ITU-R BT.2100) constants, and BT.2020 to BT.709 red.
const HLG = { a: 0.17883277, b: 0.28466892, c: 0.55991073 };
const LUMA_2020 = [0.2627, 0.678, 0.0593];
const TO_RED_709 = [1.6605, -0.5876, -0.0728];
const HLG_WHITE = 0.9;

const light = (e: number) =>
  e <= 0.5 ? e ** 2 / 3 : (Math.exp((e - HLG.c) / HLG.a) + HLG.b) / 12;
const LIGHT = Float64Array.from({ length: 65536 }, (_, i) => light(i / 65535));
const WHITE = light(HLG_WHITE) ** 1.2;

/** The red an ordinary screen would show, 0 to 255, for a 16-bit HLG colour. */
export function redLevel(r: number, g: number, b: number): number {
  const [lr, lg, lb] = [LIGHT[Math.round(r)], LIGHT[Math.round(g)], LIGHT[Math.round(b)]];
  const luma = LUMA_2020[0] * lr + LUMA_2020[1] * lg + LUMA_2020[2] * lb;
  const red = TO_RED_709[0] * lr + TO_RED_709[1] * lg + TO_RED_709[2] * lb;
  const linear = (red * Math.max(luma, 1e-6) ** 0.2) / WHITE;
  return 255 * Math.min(Math.max(linear, 0), 1) ** (1 / 2.2);
}

const toVideo = (quad: QuadPx): Mat3 => {
  const [a, b, c, d] = quad.map(([x, y]) => ({ x, y }));
  return squareToQuad([a, b, c, d]);
};

export function stripFor(
  quad: QuadPx,
  video: { readonly width: number; readonly height: number },
): StripLayout {
  const matrix = toVideo(quad);
  const top = wideBox(0).y - SPARE_ROWS;
  const bottom = top + WIDE_HEIGHT + 2 * SPARE_ROWS;
  const rowsAt = (y: number) =>
    [0, 1].map((x) => project(matrix, { x, y: y / PICTURE.height }).y);
  // Even rows, because the video stores colour for pairs of rows.
  const from = Math.max(2 * Math.floor(Math.min(...rowsAt(top)) / 2), 0);
  const to = Math.min(2 * Math.ceil(Math.max(...rowsAt(bottom)) / 2), video.height);
  return { top: from, width: video.width, height: to - from };
}

/** One box of the straightened picture, red channel only. */
export function cutRed(
  strip: Strip,
  quad: QuadPx,
  box: MeterBox,
  width: number,
  height: number,
): GreyImage {
  const matrix = toVideo(quad);
  const out = new Uint8Array(width * height);
  const { data } = strip;
  for (let row = 0; row < height; row++) {
    for (let col = 0; col < width; col++) {
      const at = project(matrix, {
        x: (box.x + col * box.scale) / PICTURE.width,
        y: (box.y + row * box.scale) / PICTURE.height,
      });
      const x = Math.min(Math.max(at.x, 0), strip.width - 1.001);
      const y = Math.min(Math.max(at.y - strip.top, 0), strip.height - 1.001);
      const [left, upper] = [Math.floor(x), Math.floor(y)];
      const [fx, fy] = [x - left, y - upper];
      const p = (upper * strip.width + left) * 3;
      const q = p + strip.width * 3;
      const mix = (c: number) =>
        (data[p + c] * (1 - fx) + data[p + c + 3] * fx) * (1 - fy) +
        (data[q + c] * (1 - fx) + data[q + c + 3] * fx) * fy;
      out[row * width + col] = Math.round(redLevel(mix(0), mix(1), mix(2)));
    }
  }
  return { data: out, width, height };
}
