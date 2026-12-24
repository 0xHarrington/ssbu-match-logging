import type { GreyImage } from '../percentReader';
import fixture from './meterPatches.json';

export interface Patch {
  readonly percent: number | null;
  readonly image: GreyImage;
}

function unpack(text: string): Uint8Array {
  const bytes = Uint8Array.from(atob(text), (c) => c.charCodeAt(0));
  const pixels = new Uint8Array(bytes.length * 2);
  bytes.forEach((b, i) => {
    pixels[2 * i] = (b >> 4) * 17;
    pixels[2 * i + 1] = (b & 15) * 17;
  });
  return pixels;
}

/** Real meters, eight readable and then two that show no percent. */
export const PATCHES: readonly Patch[] = fixture.patches.map(({ percent, pixels }) => ({
  percent,
  image: { data: unpack(pixels), width: fixture.width, height: fixture.height },
}));

/** Averages over a square, like a camera that is out of focus. */
export function blur(image: GreyImage, reach: number): GreyImage {
  const { data, width, height } = image;
  const out = data.map((_, p) => {
    const cx = p % width;
    const cy = Math.floor(p / width);
    let sum = 0;
    let count = 0;
    for (let y = Math.max(cy - reach, 0); y <= Math.min(cy + reach, height - 1); y++) {
      for (let x = Math.max(cx - reach, 0); x <= Math.min(cx + reach, width - 1); x++) {
        sum += data[y * width + x];
        count++;
      }
    }
    return sum / count;
  });
  return { data: out, width, height };
}
