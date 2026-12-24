// Finds each damage meter by itself, because corners dragged by finger are
// several pixels out and the percent reader allows only two or three.
//
// The ones digit is on screen whenever a meter is, so it is looked for across
// a wide patch. Several sightings in the same place settle where the meter is.
import {
  BIG_DIGITS,
  CROP_HEIGHT,
  CROP_ORIGINS,
  CROP_WIDTH,
  ONES_SLOT,
  SMALL_DIGITS,
  TENTHS_SLOT,
  scoreAt,
  type DigitSet,
  type GreyImage,
} from './percentReader';

/** Where a meter crop sits in the straightened 1280x720 picture. */
export interface MeterBox {
  readonly x: number;
  readonly y: number;
  /** Picture pixels per crop pixel; 1 when the corners are exact. */
  readonly scale: number;
}

export interface Sighting {
  readonly image: GreyImage;
  readonly box: MeterBox;
  readonly score: number;
}

/** How far the meter is searched for, beyond the crop, in every direction. */
export const MARGIN = 24;
export const WIDE_WIDTH = CROP_WIDTH + 2 * MARGIN;
export const WIDE_HEIGHT = CROP_HEIGHT + 2 * MARGIN;
/** Sightings needed before a meter counts as found. */
export const SIGHTINGS_NEEDED = 6;

const REACH = 20;
const COARSE_SCALES = [0.97, 1, 1.03];
const COARSE_STEP = 2;
const MIN_SIGHTING_SCORE = 0.8;
/** Sightings this close together, in pixels, are of the same meter. */
const SAME_PLACE = 4;

export const DEFAULT_BOXES: readonly [MeterBox, MeterBox] = [
  { ...CROP_ORIGINS[0], scale: 1 },
  { ...CROP_ORIGINS[1], scale: 1 },
];

/** The wide patch searched for a meter. */
export const wideBox = (side: 0 | 1): MeterBox => ({
  x: CROP_ORIGINS[side].x - MARGIN,
  y: CROP_ORIGINS[side].y - MARGIN,
  scale: 1,
});

/** Cuts a crop out of a wide patch; `box` is relative to the patch. */
export function cut(image: GreyImage, box: MeterBox, width: number, height: number): GreyImage {
  const data = new Uint8Array(width * height);
  for (let row = 0; row < height; row++) {
    const y = Math.min(Math.max(box.y + row * box.scale, 0), image.height - 1.001);
    const top = Math.floor(y);
    const fy = y - top;
    for (let col = 0; col < width; col++) {
      const x = Math.min(Math.max(box.x + col * box.scale, 0), image.width - 1.001);
      const left = Math.floor(x);
      const fx = x - left;
      const p = top * image.width + left;
      const upper = image.data[p] * (1 - fx) + image.data[p + 1] * fx;
      const lower =
        image.data[p + image.width] * (1 - fx) + image.data[p + image.width + 1] * fx;
      data[row * width + col] = Math.round(upper * (1 - fy) + lower * fy);
    }
  }
  return { data, width, height };
}

const bestDigit = (image: GreyImage, set: DigitSet, x: number, y: number) =>
  Math.max(...set.digits.map((digit) => scoreAt(image, set, digit, x, y)));

/** Best place for a meter in one wide patch, or null when none stands out. */
export function sight(image: GreyImage): Sighting | null {
  let best: { box: MeterBox; score: number } | null = null;
  for (const scale of COARSE_SCALES) {
    const width = Math.floor(image.width / scale);
    const height = Math.floor(image.height / scale);
    const scaled =
      scale === 1 ? image : cut(image, { x: 0, y: 0, scale }, width, height);
    const from = Math.ceil((MARGIN - REACH) / scale);
    const to = Math.floor((MARGIN + REACH) / scale);
    for (let y = from; y <= to; y += COARSE_STEP) {
      for (let x = from; x <= to; x += COARSE_STEP) {
        const score = bestDigit(scaled, BIG_DIGITS, x + ONES_SLOT.x, y + ONES_SLOT.y);
        if (!best || score > best.score) {
          best = { box: { x: x * scale, y: y * scale, scale }, score };
        }
      }
    }
  }
  return best && best.score >= MIN_SIGHTING_SCORE ? { image, ...best } : null;
}

function median(values: readonly number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)];
}

function fit(images: readonly GreyImage[], box: MeterBox): number {
  const scores = images.map((image) => {
    const crop = cut(image, box, CROP_WIDTH, CROP_HEIGHT);
    return (
      bestDigit(crop, BIG_DIGITS, ONES_SLOT.x, ONES_SLOT.y) +
      bestDigit(crop, SMALL_DIGITS, TENTHS_SLOT.x, TENTHS_SLOT.y)
    );
  });
  return median(scores);
}

/** Climbs to the best fit in ever smaller steps. */
function refine(images: readonly GreyImage[], start: MeterBox): MeterBox {
  let best = { box: start, score: fit(images, start) };
  for (const [move, zoom] of [[2, 0.02], [1, 0.01], [0.5, 0.005]]) {
    for (let improved = true; improved; ) {
      improved = false;
      const { x, y, scale } = best.box;
      // Zooming about the ones digit keeps it in place.
      const zoomed = (by: number): MeterBox => ({
        x: x - by * ONES_SLOT.x,
        y: y - by * ONES_SLOT.y,
        scale: scale + by,
      });
      const options: MeterBox[] = [
        { x: x + move, y, scale },
        { x: x - move, y, scale },
        { x, y: y + move, scale },
        { x, y: y - move, scale },
        zoomed(zoom),
        zoomed(-zoom),
      ];
      for (const box of options) {
        const score = fit(images, box);
        if (score > best.score + 1e-4) {
          best = { box, score };
          improved = true;
        }
      }
    }
  }
  return best.box;
}

/** Settles on a box once enough sightings agree. The result is in picture
 *  coordinates for the given side. */
export function settle(sightings: readonly Sighting[], side: 0 | 1): MeterBox | null {
  if (sightings.length < SIGHTINGS_NEEDED) return null;
  // Compare where the ones digit was seen, which a wrong scale barely moves.
  const at = ({ box }: Sighting) => ({
    x: box.x + ONES_SLOT.x * box.scale,
    y: box.y + ONES_SLOT.y * box.scale,
  });
  const x = median(sightings.map((s) => at(s).x));
  const y = median(sightings.map((s) => at(s).y));
  const agreeing = sightings.filter(
    (s) => Math.abs(at(s).x - x) <= SAME_PLACE && Math.abs(at(s).y - y) <= SAME_PLACE,
  );
  if (agreeing.length < SIGHTINGS_NEEDED) return null;
  const start = { x: x - ONES_SLOT.x, y: y - ONES_SLOT.y, scale: 1 };
  const found = refine(
    agreeing.map((s) => s.image),
    start,
  );
  const origin = wideBox(side);
  return { x: origin.x + found.x, y: origin.y + found.y, scale: found.scale };
}
