// Turns a stream of raw meter reads into one percent timeline per match.
//
// Single reads can be wrong, so a new percent counts only once it repeats. A
// knocked-out player's meter goes blank and comes back at 0.0. On the last
// stock it stays blank while the winner's stays up, which shows who won.
// See plans/012.

/** Player 1 is on the left of the screen, player 2 on the right. */
export type Sides<T> = readonly [T, T];
type SideIndex = 0 | 1;

export interface Knockout {
  readonly at: number;
  /** Percent the player was at when knocked out. */
  readonly percent: number;
}

/** Second, percent. One point for each change. */
export type PercentPoint = readonly [number, number];

export interface SidePercents {
  readonly points: readonly PercentPoint[];
  /** Every stock lost except the last one, which has no return to zero. */
  readonly knockouts: readonly Knockout[];
  readonly lastSeenAt: number;
}

export interface MatchPercents {
  readonly startedAt: number;
  readonly endedAt: number;
  /** Reading began partway through, so earlier stocks are unknown. */
  readonly joinedLate: boolean;
  readonly sides: Sides<SidePercents>;
}

interface Candidate {
  readonly percent: number;
  readonly since: number;
  readonly lastAt: number;
}

interface SideWatch extends SidePercents {
  readonly percent: number | null;
  readonly candidate: Candidate | null;
}

export interface PercentWatch {
  readonly sides: Sides<SideWatch>;
  readonly current: MatchPercents | null;
  readonly finished: readonly MatchPercents[];
}

export interface StockSummary {
  /** Stocks each side lost, or null when the start was missed. */
  readonly stocksLost: Sides<number> | null;
  /** 0 for player 1, 1 for player 2, null when it is unclear. */
  readonly winner: SideIndex | null;
  /** Stocks the winner had left, when the loser is known to have lost all. */
  readonly stocksLeft: number | null;
}

export const STOCKS_PER_PLAYER = 3;
/** Two equal reads count as agreeing when they are this close, in seconds. */
const AGREE_WITHIN_SEC = 1.2;
// Percent almost never falls except to zero, so a fall must hold for longer.
const FALL_HOLDS_SEC = 1;
/** Both meters blank for this long means the match is over. */
const OVER_AFTER_SEC = 5;
/** The winner's meter normally outlives the loser's by about four seconds. */
const OUTLIVES_SEC = 1;

const NEW_SIDE: SideWatch = {
  points: [],
  knockouts: [],
  lastSeenAt: -Infinity,
  percent: null,
  candidate: null,
};

export const NEW_WATCH: PercentWatch = {
  sides: [NEW_SIDE, NEW_SIDE],
  current: null,
  finished: [],
};

function isConfirmed(side: SideWatch, candidate: Candidate): boolean {
  if (candidate.lastAt === candidate.since) return false;
  const falls =
    side.percent !== null && candidate.percent < side.percent && candidate.percent > 0;
  return !falls || candidate.lastAt - candidate.since >= FALL_HOLDS_SEC;
}

function observeSide(side: SideWatch, at: number, percent: number | null): SideWatch {
  if (percent === null) return side;
  if (percent === side.percent) return { ...side, lastSeenAt: at, candidate: null };

  const previous = side.candidate;
  const repeats =
    previous !== null &&
    previous.percent === percent &&
    at - previous.lastAt <= AGREE_WITHIN_SEC;
  const candidate = { percent, since: repeats ? previous.since : at, lastAt: at };
  if (!isConfirmed(side, candidate)) return { ...side, candidate };

  const lostStock = percent === 0 && side.percent !== null;
  return {
    points: [...side.points, [candidate.since, percent]],
    knockouts: lostStock
      ? [...side.knockouts, { at: side.lastSeenAt, percent: side.percent }]
      : side.knockouts,
    lastSeenAt: at,
    percent,
    candidate: null,
  };
}

/** Before a match, forget a side that has not been seen for a moment. */
const freshen = (side: SideWatch, at: number): SideWatch =>
  side.percent !== null && at - side.lastSeenAt > AGREE_WITHIN_SEC ? NEW_SIDE : side;

function toMatch(sides: Sides<SideWatch>): MatchPercents {
  const trim = ({ points, knockouts, lastSeenAt }: SideWatch): SidePercents => ({
    points,
    knockouts,
    lastSeenAt,
  });
  return {
    startedAt: Math.min(sides[0].points[0][0], sides[1].points[0][0]),
    endedAt: Math.max(sides[0].lastSeenAt, sides[1].lastSeenAt),
    joinedLate: sides.some((side) => side.points[0][1] !== 0),
    sides: [trim(sides[0]), trim(sides[1])],
  };
}

/** Feeds one pair of reads, taken at `at` seconds, into the watch. */
export function observe(
  watch: PercentWatch,
  at: number,
  percents: Sides<number | null>,
): PercentWatch {
  const playing = watch.current !== null;
  const step = (i: SideIndex) => {
    const side = playing ? watch.sides[i] : freshen(watch.sides[i], at);
    return observeSide(side, at, percents[i]);
  };
  const sides: Sides<SideWatch> = [step(0), step(1)];

  if (!playing && sides.some((side) => side.percent === null)) return { ...watch, sides };
  const match = toMatch(sides);
  return at - match.endedAt < OVER_AFTER_SEC
    ? { ...watch, sides, current: match }
    : { ...NEW_WATCH, finished: [...watch.finished, match] };
}

/** Closes a match still open when reading stops. */
export function finish(watch: PercentWatch): PercentWatch {
  return watch.current
    ? { ...NEW_WATCH, finished: [...watch.finished, watch.current] }
    : watch;
}

export function summarise({ sides, joinedLate }: MatchPercents): StockSummary {
  const outlived = sides[0].lastSeenAt - sides[1].lastSeenAt;
  const bothOut = Math.abs(outlived) <= OUTLIVES_SEC;
  const lost = (i: SideIndex) => {
    const out = bothOut || (i === 0 ? outlived < 0 : outlived > 0);
    return sides[i].knockouts.length + (out ? 1 : 0);
  };
  const stocksLost: Sides<number> = [lost(0), lost(1)];

  let winner: SideIndex | null = null;
  if (!bothOut) winner = outlived > 0 ? 0 : 1;
  else if (!joinedLate && stocksLost[0] !== stocksLost[1])
    winner = stocksLost[0] < stocksLost[1] ? 0 : 1;

  if (joinedLate) return { stocksLost: null, winner, stocksLeft: null };
  const loserIsOut =
    winner !== null && stocksLost[winner === 0 ? 1 : 0] === STOCKS_PER_PLAYER;
  return {
    stocksLost,
    winner,
    stocksLeft: loserIsOut ? STOCKS_PER_PLAYER - stocksLost[winner!] : null,
  };
}
