// Reads a damage meter by comparing each digit slot with ten digit shapes.
//
// It works on the red channel, where white, yellow, orange and red digits all
// turn into white shapes with a black outline. The shapes come from
// backend/tools/build_percent_templates.py. See docs/PERCENTS.md.
import templateData from './percentTemplates.json';

interface DigitData {
  readonly width: number;
  readonly height: number;
  readonly step: number;
  readonly shiftsX: readonly number[];
  readonly shiftsY: readonly number[];
  readonly shapes: readonly string[];
  readonly weights: readonly string[];
}

interface Digit {
  /** Weights sum to 1. */
  readonly weights: Float32Array;
  readonly weightedShape: Float32Array;
  readonly mean: number;
  readonly spread: number;
}

export interface DigitSet {
  readonly width: number;
  readonly height: number;
  readonly step: number;
  readonly shiftsX: readonly number[];
  readonly shiftsY: readonly number[];
  readonly digits: readonly Digit[];
}

/** One brightness value per pixel, 0 to 255, rows from the top. */
export interface GreyImage {
  readonly data: Uint8Array;
  readonly width: number;
  readonly height: number;
}

export interface DigitMatch {
  readonly digit: number;
  /** 1 is a perfect match, whatever the brightness. */
  readonly score: number;
  /** Distance to the second-best digit. */
  readonly lead: number;
}

export interface MeterRead {
  /** Percent, or null when the meter is blank, covered or unclear. */
  readonly percent: number | null;
  /** How well the small tenths digit matched; falls as the picture blurs. */
  readonly sharpness: number;
}

const toPoint = ([x, y]: readonly number[]) => ({ x, y });

export const CROP_WIDTH = templateData.cropSize[0];
export const CROP_HEIGHT = templateData.cropSize[1];
/** Top-left of each player's meter in the straightened 1280x720 picture. */
export const CROP_ORIGINS = templateData.cropOrigins.map(toPoint);
export const ONES_SLOT = toPoint(templateData.slots.ones);
export const TENTHS_SLOT = toPoint(templateData.slots.tenths);

const MIN_BIG_SCORE = 0.7;
const MIN_SMALL_SCORE = 0.68;
const MIN_BIG_LEAD = 0.03;
const MIN_SMALL_LEAD = 0.025;
/** Below this a slot holds no digit. In between, the slot is unclear. */
const EMPTY_SCORE = 0.5;
// Keeps a nearly flat patch from being stretched into a digit.
const FLAT = 4e-4;

function decode(text: string): Float32Array {
  const bytes = atob(text);
  return Float32Array.from(bytes, (c) => c.charCodeAt(0) / 255);
}

function toDigit(shapeText: string, weightText: string): Digit {
  const shape = decode(shapeText);
  const raw = decode(weightText);
  const total = raw.reduce((sum, w) => sum + w, 0);
  const weights = raw.map((w) => w / total);
  const weightedShape = weights.map((w, i) => w * shape[i]);
  const mean = weightedShape.reduce((sum, v) => sum + v, 0);
  const variance = weights.reduce((sum, w, i) => sum + w * (shape[i] - mean) ** 2, 0);
  return { weights, weightedShape, mean, spread: Math.sqrt(variance) };
}

function toDigitSet(data: DigitData): DigitSet {
  return {
    width: data.width,
    height: data.height,
    step: data.step,
    shiftsX: data.shiftsX,
    shiftsY: data.shiftsY,
    digits: data.shapes.map((shape, i) => toDigit(shape, data.weights[i])),
  };
}

export const BIG_DIGITS = toDigitSet(templateData.big);
export const SMALL_DIGITS = toDigitSet(templateData.small);

/** Correlation of one digit shape with the picture at (x, y). */
export function scoreAt(
  image: GreyImage,
  set: DigitSet,
  digit: Digit,
  x: number,
  y: number,
): number {
  let mean = 0;
  let square = 0;
  let cross = 0;
  let i = 0;
  for (let row = 0; row < set.height; row++) {
    let p = (y + row * set.step) * image.width + x;
    for (let col = 0; col < set.width; col++, i++, p += set.step) {
      const v = image.data[p] / 255;
      const wv = digit.weights[i] * v;
      mean += wv;
      square += wv * v;
      cross += digit.weightedShape[i] * v;
    }
  }
  const variance = Math.max(square - mean * mean, 0);
  return (cross - mean * digit.mean) / (Math.sqrt(variance + FLAT) * digit.spread);
}

/** Best digit in a slot, allowing for the small shake when a hit lands. */
export function matchDigit(image: GreyImage, set: DigitSet, x: number, y: number): DigitMatch {
  const scores = set.digits.map((digit) => {
    let best = -1;
    for (const dy of set.shiftsY) {
      for (const dx of set.shiftsX) {
        best = Math.max(best, scoreAt(image, set, digit, x + dx, y + dy));
      }
    }
    return best;
  });
  const score = Math.max(...scores);
  const digit = scores.indexOf(score);
  const second = Math.max(...scores.filter((_, i) => i !== digit));
  return { digit, score, lead: score - second };
}

const isDigit = (m: DigitMatch, minScore: number, minLead: number) =>
  m.score >= minScore && m.lead >= minLead;

const isBig = (m: DigitMatch) => isDigit(m, MIN_BIG_SCORE, MIN_BIG_LEAD);

/** Reads one CROP_WIDTH x CROP_HEIGHT meter. An unclear digit anywhere means
 *  no reading, because a wrong percent is worse than a missing one. */
export function readMeter(image: GreyImage): MeterRead {
  const { slots } = templateData;
  const big = ([x, y]: readonly number[]) => matchDigit(image, BIG_DIGITS, x, y);

  const ones = big(slots.ones);
  if (!isBig(ones)) return { percent: null, sharpness: 0 };
  const tenths = matchDigit(image, SMALL_DIGITS, slots.tenths[0], slots.tenths[1]);
  const unclear: MeterRead = { percent: null, sharpness: tenths.score };
  if (!isDigit(tenths, MIN_SMALL_SCORE, MIN_SMALL_LEAD)) return unclear;

  let whole = ones.digit;
  const tens = big(slots.tens);
  if (tens.score >= EMPTY_SCORE) {
    if (!isBig(tens)) return unclear;
    whole += 10 * tens.digit;
    const hundreds = big(slots.hundreds);
    if (hundreds.score >= EMPTY_SCORE) {
      if (!isBig(hundreds)) return unclear;
      whole += 100 * hundreds.digit;
    }
  }
  return { percent: (whole * 10 + tenths.digit) / 10, sharpness: tenths.score };
}
