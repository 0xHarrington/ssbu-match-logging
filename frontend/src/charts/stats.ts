// Groupings of the match log that ignore order: rates by fighter, matchup,
// stage, hour and situation. Everything over time is in overTime.ts.
import type { Player } from '../types';
import { clock, fighterOf, opponentOf, wonBy, type Game } from './gameLog';
import { hasEnough } from './minGames';

/** 95% two-sided. */
const Z = 1.96;

export interface Rate {
  games: number;
  wins: number;
  /** All three in percent, 0-100. `lo` and `hi` are the 95% Wilson range. */
  rate: number;
  lo: number;
  hi: number;
}

export interface NamedRate extends Rate {
  name: string;
}

/** Rows with enough games, and how much was left out. */
export interface Ranked<T> {
  rows: T[];
  left: { count: number; games: number };
}

export function rateOf(wins: number, games: number): Rate {
  if (games === 0) return { games: 0, wins: 0, rate: 0, lo: 0, hi: 100 };
  const p = wins / games;
  const z2 = (Z * Z) / games;
  const centre = (p + z2 / 2) / (1 + z2);
  const half = (Z * Math.sqrt((p * (1 - p)) / games + z2 / (4 * games))) / (1 + z2);
  return {
    games,
    wins,
    rate: 100 * p,
    lo: Math.max(0, 100 * (centre - half)),
    hi: Math.min(100, 100 * (centre + half)),
  };
}

export const rateFor = (games: Game[], player: Player): Rate =>
  rateOf(games.filter((g) => wonBy(g, player)).length, games.length);

export function groupBy<K>(games: Game[], key: (g: Game) => K): Map<K, Game[]> {
  const groups = new Map<K, Game[]>();
  for (const g of games) {
    const k = key(g);
    const group = groups.get(k);
    if (group) group.push(g);
    else groups.set(k, [g]);
  }
  return groups;
}

function ranked(games: Game[], player: Player, key: (g: Game) => string): Ranked<NamedRate> {
  const all = [...groupBy(games, key)].map(([name, group]) => ({ name, ...rateFor(group, player) }));
  const under = all.filter((r) => !hasEnough(r.games));
  return {
    rows: all.filter((r) => hasEnough(r.games)).sort((a, b) => b.games - a.games),
    left: { count: under.length, games: under.reduce((sum, r) => sum + r.games, 0) },
  };
}

/** A player's fighters, most played first. */
export const fighterRates = (games: Game[], player: Player): Ranked<NamedRate> =>
  ranked(games, player, (g) => fighterOf(g, player));

/** How a player's fighter does against each fighter it has faced. */
export const matchupRates = (games: Game[], player: Player, fighter: string): Ranked<NamedRate> =>
  ranked(
    games.filter((g) => fighterOf(g, player) === fighter),
    player,
    (g) => fighterOf(g, opponentOf(player)),
  );

/** Rows whose whole range misses `average`, from those with enough games. */
export const outsideRange = <T extends Rate>(rows: T[], average: number): T[] =>
  rows.filter((r) => hasEnough(r.games) && (r.lo > average || r.hi < average));

// --- Time of day ------------------------------------------------------------

/** Nights run from 6am to 6am, so games after midnight belong to the evening. */
export const NIGHT_STARTS = 6;
const HOURS_PER_BIN = 2;

export interface HourRate extends Rate {
  hour: number;
}

export interface TimeBin {
  label: string;
  games: number;
}

export interface NightCell extends Rate {
  /** 0 is Monday. */
  day: number;
  bin: number;
}

const hourIntoNight = (g: Game): number => (clock(g.t).getUTCHours() - NIGHT_STARTS + 24) % 24;

const nightDay = (g: Game): number => (clock(g.t - NIGHT_STARTS * 60).getUTCDay() + 6) % 7;

/** First and last index with enough games; what lies outside is too quiet to show. */
function busyRange(counts: number[]): [number, number] {
  const busy = counts.flatMap((n, i) => (hasEnough(n) ? [i] : []));
  return busy.length ? [busy[0], busy[busy.length - 1]] : [0, -1];
}

export function byHour(games: Game[], player: Player): HourRate[] {
  const groups = groupBy(games, hourIntoNight);
  const rows = Array.from({ length: 24 }, (_, i) => ({
    hour: (i + NIGHT_STARTS) % 24,
    ...rateFor(groups.get(i) ?? [], player),
  }));
  const [first, last] = busyRange(rows.map((r) => r.games));
  return rows.slice(first, last + 1);
}

function binLabel(bin: number): string {
  const start = (NIGHT_STARTS + bin * HOURS_PER_BIN) % 24;
  const end = (start + HOURS_PER_BIN) % 24;
  return `${start % 12 || 12}–${end % 12 || 12}${start < 12 ? 'a' : 'p'}`;
}

export function byDayAndTime(
  games: Game[],
  player: Player,
): { bins: TimeBin[]; cells: NightCell[]; outside: number } {
  const binOf = (g: Game) => Math.floor(hourIntoNight(g) / HOURS_PER_BIN);
  const counts = Array.from({ length: 24 / HOURS_PER_BIN }, () => 0);
  for (const g of games) counts[binOf(g)] += 1;
  const [first, last] = busyRange(counts);
  const shown = games.filter((g) => binOf(g) >= first && binOf(g) <= last);
  const cells = [...groupBy(shown, (g) => nightDay(g) * 100 + binOf(g))]
    .sort(([a], [b]) => a - b)
    .map(([key, group]) => ({
      day: Math.floor(key / 100),
      bin: (key % 100) - first,
      ...rateFor(group, player),
    }));
  return {
    bins: counts.slice(first, last + 1).map((n, i) => ({ label: binLabel(first + i), games: n })),
    cells,
    outside: games.length - shown.length,
  };
}

// --- Matchups ---------------------------------------------------------------

export interface GridCell extends Rate {
  row: string;
  column: string;
}

/** `rowPlayer`'s fighters down the side against `columnPlayer`'s along the top,
 *  each with enough games overall. Cells hold every count; the caller decides
 *  which have enough games for a rate. */
export function matchupGrid(
  games: Game[],
  rowPlayer: Player,
  columnPlayer: Player,
): { rows: string[]; columns: string[]; cells: GridCell[] } {
  const rows = fighterRates(games, rowPlayer).rows.map((r) => r.name);
  const columns = fighterRates(games, columnPlayer).rows.map((r) => r.name);
  const cells = rows.flatMap((row) => {
    const faced = groupBy(
      games.filter((g) => fighterOf(g, rowPlayer) === row),
      (g) => fighterOf(g, columnPlayer),
    );
    return columns.flatMap((column) => {
      const group = faced.get(column);
      return group ? [{ row, column, ...rateFor(group, rowPlayer) }] : [];
    });
  });
  return { rows, columns, cells };
}

export interface Endings {
  name: string;
  games: number;
  /** Lost by 3, 2, 1 stocks, then won by 1, 2, 3. */
  counts: number[];
}

const MAX_STOCKS = 3;

function endingsOf(name: string, games: Game[], player: Player): Endings {
  const counts = Array.from({ length: MAX_STOCKS * 2 }, () => 0);
  for (const g of games) {
    if (g.stocks == null || g.stocks < 1 || g.stocks > MAX_STOCKS) continue;
    counts[wonBy(g, player) ? MAX_STOCKS - 1 + g.stocks : MAX_STOCKS - g.stocks] += 1;
  }
  return { name, games: counts.reduce((a, b) => a + b, 0), counts };
}

/** How games end overall and in the most played matchups, best for `player` first. */
export function stockEndings(
  games: Game[],
  player: Player,
  opponent: Player,
  limit = 8,
): { all: Endings; matchups: Array<Endings & { fighter: string; against: string }> } {
  const pairs = groupBy(games, (g) => `${fighterOf(g, player)}|${fighterOf(g, opponent)}`);
  const wonShare = (e: Endings) => e.counts.slice(MAX_STOCKS).reduce((a, b) => a + b, 0) / e.games;
  return {
    all: endingsOf('All games', games, player),
    matchups: [...pairs]
      .map(([key, group]) => {
        const [fighter, against] = key.split('|');
        return { ...endingsOf(key, group, player), fighter, against };
      })
      .filter((e) => hasEnough(e.games))
      .sort((a, b) => b.games - a.games)
      .slice(0, limit)
      .sort((a, b) => wonShare(b) - wonShare(a)),
  };
}

// --- Stages -----------------------------------------------------------------

export const NO_STAGE = 'No Stage';

export interface StageEdge {
  name: string;
  games: number;
  /** Win rate minus what the matchups played there predict, in points, with its
   *  95% range. */
  edge: number;
  lo: number;
  hi: number;
}

export function stageEdge(
  games: Game[],
  player: Player,
): { rows: StageEdge[]; left: { count: number; games: number }; unlogged: number } {
  const pair = (g: Game) => `${g.matt}|${g.shayne}`;
  const expected = new Map(
    [...groupBy(games, pair)].map(([key, group]) => [key, rateFor(group, player).rate / 100]),
  );
  const stages = [...groupBy(games.filter((g) => g.stage !== NO_STAGE), (g) => g.stage)];
  const rows = stages
    .filter(([, group]) => hasEnough(group.length))
    .map(([name, group]) => {
      const chances = group.map((g) => expected.get(pair(g)) ?? 0);
      const mean = chances.reduce((a, b) => a + b, 0) / group.length;
      const variance = chances.reduce((sum, p) => sum + p * (1 - p), 0);
      const edge = rateFor(group, player).rate - 100 * mean;
      const half = (100 * Z * Math.sqrt(variance)) / group.length;
      return { name, games: group.length, edge, lo: edge - half, hi: edge + half };
    })
    .sort((a, b) => b.edge - a.edge);
  const under = stages.filter(([, group]) => !hasEnough(group.length));
  return {
    rows,
    left: { count: under.length, games: under.reduce((sum, [, group]) => sum + group.length, 0) },
    unlogged: games.filter((g) => g.stage === NO_STAGE).length,
  };
}

// --- Tilt and fatigue -------------------------------------------------------

const POINTS: Array<[string, number, number]> = [
  ['Game 1–10', 0, 10],
  ['Game 11–20', 10, 20],
  ['Game 21–30', 20, 30],
  ['Game 31–40', 30, 40],
  ['Game 41–60', 40, 60],
  ['Game 61+', 60, Infinity],
];

/** Win rate after recent results, and by how deep into the session it is. */
export function situations(
  games: Game[],
  player: Player,
): { afterLast: NamedRate[]; byPoint: NamedRate[] } {
  const placed = [...groupBy(games, (g) => g.session).values()].flatMap((session) =>
    session.map((g, i) => ({ g, i, last: session[i - 1], before: session[i - 2] })),
  );
  type Placed = (typeof placed)[number];
  const row = (name: string, keep: (p: Placed) => boolean): NamedRate => ({
    name,
    ...rateFor(placed.filter(keep).map((p) => p.g), player),
  });
  const won = (g?: Game) => g !== undefined && wonBy(g, player);
  const lost = (g?: Game) => g !== undefined && !wonBy(g, player);
  return {
    afterLast: [
      row('After 2+ losses', (p) => lost(p.last) && lost(p.before)),
      row('After a loss', (p) => lost(p.last)),
      row('After a win', (p) => won(p.last)),
      row('After 2+ wins', (p) => won(p.last) && won(p.before)),
    ],
    byPoint: POINTS.map(([name, from, to]) => row(name, (p) => p.i >= from && p.i < to)),
  };
}
