// Groupings of the match log that follow time: rolling rates, months, breaks,
// the running score and nights.
import type { Player } from '../types';
import { clock, fighterOf, wonBy, type Game } from './gameLog';
import { NIGHT_STARTS, groupBy, rateFor, type Rate } from './stats';

export const ROLLING_WINDOW = 100;
/** A gap this long is marked on charts that run by game number. */
export const BREAK_DAYS = 60;
const DAY_MINUTES = 24 * 60;

/** Win rate over the `window` games ending at each game. */
export function rollingRate(
  games: Game[],
  player: Player,
  window = ROLLING_WINDOW,
): Array<{ n: number; rate: number }> {
  let wins = 0;
  const points: Array<{ n: number; rate: number }> = [];
  games.forEach((g, i) => {
    if (wonBy(g, player)) wins += 1;
    if (i >= window && wonBy(games[i - window], player)) wins -= 1;
    if (i >= window - 1) points.push({ n: g.n, rate: (100 * wins) / window });
  });
  return points;
}

// --- Months -----------------------------------------------------------------

export interface Month extends Rate {
  /** "2025-02" */
  key: string;
}

const monthKey = (t: number): string => clock(t).toISOString().slice(0, 7);

function nextMonth(key: string): string {
  const [year, month] = key.split('-').map(Number);
  return month === 12 ? `${year + 1}-01` : `${year}-${String(month + 1).padStart(2, '0')}`;
}

/** Every calendar month from the first game to the last, empty ones included. */
function monthGroups(games: Game[]): Array<[string, Game[]]> {
  if (games.length === 0) return [];
  const groups = groupBy(games, (g) => monthKey(g.t));
  const last = monthKey(games[games.length - 1].t);
  const months: Array<[string, Game[]]> = [];
  for (let key = monthKey(games[0].t); key <= last; key = nextMonth(key)) {
    months.push([key, groups.get(key) ?? []]);
  }
  return months;
}

export const byMonth = (games: Game[], player: Player): Month[] =>
  monthGroups(games).map(([key, group]) => ({ key, ...rateFor(group, player) }));

/** Share of a player's games each month that were on `fighter`; null if none. */
export const monthlyShare = (
  games: Game[],
  player: Player,
  fighter: string,
): Array<{ key: string; games: number; share: number | null }> =>
  monthGroups(games).map(([key, group]) => ({
    key,
    games: group.length,
    share: group.length
      ? (100 * group.filter((g) => fighterOf(g, player) === fighter).length) / group.length
      : null,
  }));

/** Stretches of months without a game, as index ranges. */
export function emptyRuns(months: Array<{ games: number }>): Array<{ from: number; to: number }> {
  const runs: Array<{ from: number; to: number }> = [];
  months.forEach((m, i) => {
    if (m.games > 0) return;
    const last = runs[runs.length - 1];
    if (last && last.to === i - 1) runs[runs.length - 1] = { ...last, to: i };
    else runs.push({ from: i, to: i });
  });
  return runs;
}

export const monthsOff = (days: number): string => `${Math.round(days / 30.44)} months off`;

/** Long gaps, placed at the first game back. */
export function breaks(games: Game[]): Array<{ n: number; days: number; label: string }> {
  return games.flatMap((g, i) => {
    if (i === 0) return [];
    const days = Math.floor((g.t - games[i - 1].t) / DAY_MINUTES);
    if (days < BREAK_DAYS) return [];
    return [{ n: g.n, days, label: monthsOff(days) }];
  });
}

/** The first game of each month played, for axis labels on game-number charts. */
export const monthStarts = (games: Game[]): Array<{ key: string; n: number }> =>
  games.flatMap((g, i) =>
    i === 0 || monthKey(g.t) !== monthKey(games[i - 1].t) ? [{ key: monthKey(g.t), n: g.n }] : [],
  );

// --- Leads ------------------------------------------------------------------

/** Axis range for a lead: always reaches both sides of zero. */
export const leadDomain = (leads: number[]): [number, number] => [
  Math.min(-1, ...leads),
  Math.max(1, ...leads),
];

export function runningScore(games: Game[], player: Player): Array<{ n: number; lead: number }> {
  let lead = 0;
  return games.map((g) => {
    lead += wonBy(g, player) ? 1 : -1;
    return { n: g.n, lead };
  });
}

/** The leader's longest stretch without a new high, by game number. */
export function longestStall(
  games: Game[],
  leader: Player,
): { from: number; to: number; games: number; lead: number } | null {
  let peak = { n: 0, lead: 0 };
  let best: { from: number; to: number; games: number; lead: number } | null = null;
  for (const point of runningScore(games, leader)) {
    if (point.lead > peak.lead) {
      peak = point;
      continue;
    }
    const length = point.n - peak.n;
    if (!best || length > best.games) {
      best = { from: peak.n, to: point.n, games: length, lead: peak.lead };
    }
  }
  return best;
}

// --- Sessions and nights ----------------------------------------------------

const AVERAGE_OVER = 5;

/** Games on `fighter` in every session, with the average of the last five. */
export function sessionUsage(
  games: Game[],
  player: Player,
  fighter: string,
): Array<{ session: string; t: number; games: number; average: number }> {
  const counts = [...groupBy(games, (g) => g.session)].map(([session, group]) => ({
    session,
    t: group[0].t,
    games: group.filter((g) => fighterOf(g, player) === fighter).length,
  }));
  return counts.map((row, i) => {
    const recent = counts.slice(Math.max(0, i - AVERAGE_OVER + 1), i + 1);
    return { ...row, average: recent.reduce((sum, r) => sum + r.games, 0) / recent.length };
  });
}

export interface SessionScore {
  session_id: string;
  start_time: string;
  matt_wins: number;
  shayne_wins: number;
}

export interface Night {
  date: string;
  matt: number;
  shayne: number;
  /** The night's longest session. */
  session: string;
}

/** Sessions joined into nights that run from 6am to 6am. */
export function nights(sessions: SessionScore[]): Night[] {
  const byDate = new Map<string, SessionScore[]>();
  for (const s of sessions) {
    const start = Date.parse(`${s.start_time.replace(' ', 'T')}Z`) - NIGHT_STARTS * 3600000;
    const date = new Date(start).toISOString().slice(0, 10);
    byDate.set(date, [...(byDate.get(date) ?? []), s]);
  }
  const size = (s: SessionScore) => s.matt_wins + s.shayne_wins;
  return [...byDate]
    .map(([date, group]) => ({
      date,
      matt: group.reduce((sum, s) => sum + s.matt_wins, 0),
      shayne: group.reduce((sum, s) => sum + s.shayne_wins, 0),
      session: [...group].sort((a, b) => size(b) - size(a))[0].session_id,
    }))
    .sort((a, b) => a.date.localeCompare(b.date));
}
