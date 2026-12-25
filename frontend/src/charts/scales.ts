// Shared axis arithmetic.
import { hasEnough, MIN_GAMES } from './minGames';
import type { Rate } from './stats';

/** An axis range for rates that holds every range drawn plus `include`. */
export function rateDomain(rows: Rate[], include: number[] = [50], pad = 3): [number, number] {
  const lows = rows.map((r) => r.lo).concat(include);
  const highs = rows.map((r) => r.hi).concat(include);
  return [Math.max(0, Math.floor(Math.min(...lows) - pad)), Math.min(100, Math.ceil(Math.max(...highs) + pad))];
}

/** Round ticks inside a range, always with 50. */
export function rateTicks([lo, hi]: [number, number]): number[] {
  const step = hi - lo > 45 ? 25 : 10;
  const ticks = [];
  for (let v = Math.ceil(lo / step) * step; v <= hi; v += step) ticks.push(v);
  return ticks.includes(50) || lo > 50 || hi < 50 ? ticks : [...ticks, 50].sort((a, b) => a - b);
}

/** The first month label carries a year and starts at its mark, so it's wider. */
const FIRST_LABEL_EXTRA = 16;
/** A centred label needs this much room before the right edge. */
const LABEL_HALF = 22;

/** Drops labels that would run into the one before, or past `end`. */
export function thinLabels<T extends { x: number }>(labels: T[], gap: number, end = Infinity): T[] {
  return labels.reduce<T[]>((kept, label) => {
    if (kept.length === 0) return [label];
    const needed = gap + (kept.length === 1 ? FIRST_LABEL_EXTRA : 0);
    const fits = label.x - kept[kept.length - 1].x >= needed && label.x + LABEL_HALF <= end;
    return fits ? [...kept, label] : kept;
  }, []);
}

/** "Left out: 58 fighters with under 25 games (187 games)." */
export function leftOut({ count, games }: { count: number; games: number }, noun: string): string | null {
  if (count === 0) return null;
  const s = count === 1 ? '' : 's';
  return `Left out: ${count} ${noun}${s} with under ${MIN_GAMES} games (${games.toLocaleString('en-US')} game${games === 1 ? '' : 's'}).`;
}

/** "57%" from enough games, otherwise null. */
export const shownRate = (wins: number, games: number, digits = 0): string | null =>
  hasEnough(games) ? `${((100 * wins) / games).toFixed(digits)}%` : null;
