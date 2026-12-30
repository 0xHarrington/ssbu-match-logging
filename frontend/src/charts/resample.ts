// Medians, their ranges, and whether a gap between two of them is clear.
//
// A range comes from redrawing the session's matches at random, 10,000 times:
// as many matches as there are, any of them more than once. Whole matches are
// drawn, because the stocks of one match aren't independent of each other. The
// random stream is fixed, so the same session always gives the same numbers.
//
// Seconds and percents are counted in whole tenths, so sums and comparisons are
// exact. `inUnits` turns them back.

export const tenths = (value: number): number => Math.round(value * 10);

/** Tenths to units with one decimal. Halves go away from zero. */
export const inUnits = (value: number): number => (Math.sign(value) * Math.round(Math.abs(value))) / 10 + 0;

const ascending = (values: readonly number[]): Float64Array => Float64Array.from(values).sort();

export function median(values: readonly number[]): number | null {
  if (values.length === 0) return null;
  const sorted = ascending(values);
  const upper = sorted.length >> 1;
  return sorted.length % 2 ? sorted[upper] : (sorted[upper - 1] + sorted[upper]) / 2;
}

/** Interpolated linearly at position (n - 1) * q. */
export function quantile(values: readonly number[], q: number): number | null {
  if (values.length === 0) return null;
  const sorted = ascending(values);
  const position = (sorted.length - 1) * q;
  const low = Math.floor(position);
  const high = Math.min(low + 1, sorted.length - 1);
  return sorted[low] + (sorted[high] - sorted[low]) * (position - low);
}

// --- Redrawing the matches --------------------------------------------------

const DRAWS = 10_000;
/** The fixed start of the random stream. Two sets of matches drawn side by side
 *  use this and the next number. */
export const SEED = 20261223;

/** The usual small random generator: numbers from 0 up to 1, set by the seed. */
export function mulberry32(seed: number): () => number {
  let state = seed | 0;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), state | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** A number worked out from how often each match was drawn, or null when that
 *  draw gives none. The array is reused, so don't keep it. */
export type DrawnValue = (drawn: Uint16Array) => number | null;

export function drawValues(matches: number, seed: number, value: DrawnValue): Array<number | null> {
  const rand = mulberry32(seed);
  const drawn = new Uint16Array(matches);
  return Array.from({ length: DRAWS }, () => {
    drawn.fill(0);
    for (let i = 0; i < matches; i += 1) drawn[Math.floor(rand() * matches)] += 1;
    return value(drawn);
  });
}

/** The median of every stock in the drawn matches, given each match's stocks.
 *  Sorting once and counting is what makes 10,000 draws quick. */
export function medianByMatch(stocks: ReadonlyArray<readonly number[]>): DrawnValue {
  const sorted = stocks
    .flatMap((values, match) => values.map((value) => ({ value, match })))
    .sort((a, b) => a.value - b.value);
  const values = Float64Array.from(sorted, ({ value }) => value);
  const matches = Uint16Array.from(sorted, ({ match }) => match);
  return (drawn) => {
    let total = 0;
    for (let match = 0; match < stocks.length; match += 1) total += drawn[match] * stocks[match].length;
    if (total === 0) return null;
    // Walk up to the lower of the two middle stocks, then on to the upper.
    let i = 0;
    let passed = drawn[matches[0]];
    while (passed <= (total - 1) >> 1) passed += drawn[matches[(i += 1)]];
    const low = values[i];
    while (passed <= total >> 1) passed += drawn[matches[(i += 1)]];
    return (low + values[i]) / 2;
  };
}

export interface Range {
  readonly lo: number;
  readonly hi: number;
}

/** The middle 95% of the draws that gave a value. */
export function rangeOf(values: ReadonlyArray<number | null>): Range | null {
  const sorted = ascending(values.filter((value) => value !== null));
  if (sorted.length === 0) return null;
  return {
    lo: sorted[Math.floor(0.025 * sorted.length)],
    hi: sorted[Math.ceil(0.975 * sorted.length) - 1],
  };
}

// --- The reader's misses ----------------------------------------------------

/** How many of the last reads before a lost stock to take as low. It is an
 *  estimate from the evening of 2026-12-23, checked by eye in part: about 26 of
 *  its 144 knockouts. */
const LOW_READS = 26;
const OF_READS = 144;
/** The furthest a last read is known to have been low, in tenths. */
export const LARGEST_MISS = 196;

export const lowReadsAmong = (reads: number): number => Math.ceil((reads * LOW_READS) / OF_READS);

/** The furthest low reads could be holding this median down: one in six is short
 *  by the largest miss, at the spot where that moves the median the most. */
export function lowReadAllowance(reads: readonly number[]): number {
  const before = median(reads);
  if (before === null) return 0;
  const sorted = ascending(reads);
  const low = lowReadsAmong(reads.length);
  const raised = Array.from(sorted, (_, last) =>
    median(Array.from(sorted, (read, i) => (i > last - low && i <= last ? read + LARGEST_MISS : read))),
  );
  return Math.max(...raised.map((value) => value ?? before)) - before;
}

// --- Whether a gap is clear -------------------------------------------------

/** In tenths. */
export interface RawGap extends Range {
  readonly value: number;
  /** How much of the gap the reader's misses could account for. */
  readonly allowance: number;
}

/** One number less another, in units with one decimal. */
export interface Gap extends RawGap {
  readonly clear: boolean;
}

const isPastZero = (gap: RawGap | null): boolean =>
  gap !== null && (gap.lo > gap.allowance || gap.hi < -gap.allowance);

/** A gap is clear when its whole range is on one side of zero, further out than
 *  the reader's misses could push it, with every match in and with any one of
 *  them left out. `gapOf` works the gap out for the matches it is given, and the
 *  misses' allowance with it. */
export function judge<T>(matches: readonly T[], gapOf: (kept: readonly T[]) => RawGap | null): Gap {
  const full = gapOf(matches);
  if (!full) throw new Error('A gap needs a value on both sides');
  const clear =
    isPastZero(full) &&
    matches.every((_, out) => isPastZero(gapOf(matches.filter((__, i) => i !== out))));
  return {
    value: inUnits(full.value),
    lo: inUnits(full.lo),
    hi: inUnits(full.hi),
    allowance: inUnits(full.allowance),
    clear,
  };
}
