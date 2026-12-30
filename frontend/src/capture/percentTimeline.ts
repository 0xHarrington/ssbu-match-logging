// Turns a stream of raw meter reads into one percent timeline per match.
//
// Single reads can be wrong, so a new percent counts only once it repeats. A
// knocked-out player's meter goes blank and comes back at 0.0. On the last
// stock it stays blank while the winner's stays up, which shows who won.
//
// The hit that takes a stock is often read only once before the meter goes
// blank. That one read counts, but only when the 0.0 that follows shows it came
// right before the blank; see `lastHit`.
//
// A lost stock always blanks the meter. So digits that show but cannot be read
// still rule one out, while time when nobody was watching does not. A TV
// blocked from view looks just like the end of a match, so percents that come
// back soon after carry on the same match. See docs/PERCENTS.md.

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
  /** Reads stopped for long enough to hide a lost stock. */
  readonly interrupted: boolean;
  /** Both meters were being watched when they went blank for good. */
  readonly endSeen: boolean;
  readonly sides: Sides<SidePercents>;
}

interface Candidate {
  readonly percent: number;
  readonly since: number;
  readonly lastAt: number;
}

interface SingleRead {
  readonly percent: number;
  readonly at: number;
}

interface Return {
  /** How long digits have shown since then without being believed. */
  readonly shownSec: number;
  /** The other meter stayed up meanwhile, so the TV was not just blocked. */
  readonly alone: boolean;
}

interface SideWatch extends SidePercents {
  readonly percent: number | null;
  readonly candidate: Candidate | null;
  /** The latest rise read only once. It counts if a lost stock follows. */
  readonly lone: SingleRead | null;
  /** When digits, readable or not, were last in the meter. */
  readonly shownAt: number;
  /** The same, but only for as long as they never left after the last believed
   *  percent. Digits that flash up later are scenery. */
  readonly stayedUntil: number;
  /** Set when digits come back after a blank long enough for a lost stock, until
   *  a percent is believed again. */
  readonly back: Return | null;
  /** A lost stock may have gone by without its 0.0 being read. */
  readonly missedStock: boolean;
}

interface Pause {
  readonly from: number;
  readonly to: number;
}

export interface PercentWatch {
  readonly sides: Sides<SideWatch>;
  readonly current: MatchPercents | null;
  readonly finished: readonly MatchPercents[];
  readonly sampledAt: number;
  /** When either meter last had digits in it. */
  readonly shownAt: number;
  /** Longest time without digits since a percent was last believed. */
  readonly longestBlankSec: number;
  /** Time both meters were seen to be blank since then, added up. */
  readonly blankSec: number;
  /** The latest stretch without samples. */
  readonly pause: Pause | null;
  readonly interrupted: boolean;
  /** Where the last finished match stood, in case it was not over. */
  readonly closed: Sides<SideWatch> | null;
}

export interface StockSummary {
  /** Stocks each side lost, or null when some may have been missed. */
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
// Measured on one evening: a lost stock blanks the meter for 1.4 s or more,
// while a meter that merely flickers at 0.0 is back within 1.1 s.
const KNOCKOUT_BLANK_SEC = 1.25;
/** The blank of a lost stock is an animation of fixed length: the 0.0 is read
 *  1.4 s after the last digits, now and then 1.5. After a longer gap the digits
 *  stood a while longer, and another hit may have gone unread. The rest is room
 *  for rounding. */
const LAST_HIT_WITHIN_SEC = 1.55;
/** Of 2,128 rises between believed percents, all but one were 1.2 to 37.7. */
const SMALLEST_RISE = 1;
const LARGEST_RISE = 40;
/** A new stock was never hit sooner than 2.8 s after its 0.0 appeared. */
const NEW_STOCK_SHOWS_SEC = 2;
/** Digits gone for no longer than this never left. */
const FLICKER_SEC = 0.6;
/** Samples further apart than this mean nobody was watching in between. */
const PAUSE_SEC = 1;
/** In play, both meters are never blank together for longer than 2.4 s. */
const INTERRUPTED_SEC = 3;
/** Both meters blank for this long means the match is over. */
const OVER_AFTER_SEC = 5;
/** Any longer, and what happened after the last percent is anyone's guess. */
const CLEAN_END_SEC = 10;
/** The next match never starts sooner than about 25 s after the last. */
const RESUME_WITHIN_SEC = 20;
/** The winner's meter normally outlives the loser's by about four seconds. Two
 *  stocks lost no further apart than this were lost at the same moment. */
export const OUTLIVES_SEC = 1;

const NEW_SIDE: SideWatch = {
  points: [],
  knockouts: [],
  lastSeenAt: -Infinity,
  percent: null,
  candidate: null,
  lone: null,
  shownAt: -Infinity,
  stayedUntil: -Infinity,
  back: null,
  missedStock: false,
};

export const NEW_WATCH: PercentWatch = {
  sides: [NEW_SIDE, NEW_SIDE],
  current: null,
  finished: [],
  sampledAt: -Infinity,
  shownAt: -Infinity,
  longestBlankSec: 0,
  blankSec: 0,
  pause: null,
  interrupted: false,
  closed: null,
};

/** Digits still settling after a hit are often read with an 8 for the tenths: 36
 *  of 82 such single reads were too high, and none of 128 others. */
const endsInEight = (percent: number): boolean => Math.round(percent * 10) % 10 === 8;

/** Whether a single read could be the hit that takes the stock. */
function couldBeLastHit(side: SideWatch, percent: number): boolean {
  const rise = percent - (side.percent ?? percent);
  return rise >= SMALLEST_RISE && rise <= LARGEST_RISE && !endsInEight(percent);
}

/** The single read a stock was lost at, given when its 0.0 came back. */
function lastHit({ lone }: SideWatch, backAt: number): SingleRead | null {
  if (lone === null) return null;
  const blankSec = backAt - lone.at;
  return blankSec >= KNOCKOUT_BLANK_SEC && blankSec <= LAST_HIT_WITHIN_SEC ? lone : null;
}

/** Moves a side on to a percent that is now believed. */
function accept(side: SideWatch, since: number, at: number, percent: number): SideWatch {
  const before = side.percent;
  const wasAway = since - side.lastSeenAt >= KNOCKOUT_BLANK_SEC;
  const lostStock = before !== null && percent === 0 && wasAway;
  const hit = lostStock ? lastHit(side, since) : null;
  const points: readonly PercentPoint[] = hit
    ? [...side.points, [hit.at, hit.percent]]
    : side.points;
  // Either the percent is lower, or it had time to climb past the old one: a
  // new stock shows 0.0 for a while before anything can hit it.
  const couldHideStock =
    (before !== null && percent < before && wasAway) ||
    (side.back !== null && side.back.shownSec >= NEW_STOCK_SHOWS_SEC);
  return {
    points: before === percent && !hit ? points : [...points, [since, percent]],
    knockouts: lostStock
      ? [...side.knockouts, hit ?? { at: side.lastSeenAt, percent: before }]
      : side.knockouts,
    lastSeenAt: at,
    percent,
    candidate: null,
    lone: null,
    shownAt: at,
    stayedUntil: at,
    back: null,
    missedStock: side.missedStock || (percent > 0 && couldHideStock),
  };
}

function isConfirmed(side: SideWatch, candidate: Candidate): boolean {
  if (candidate.lastAt === candidate.since) return false;
  const falls = side.percent !== null && candidate.percent < side.percent;
  const newStock =
    candidate.percent === 0 && candidate.since - side.lastSeenAt >= KNOCKOUT_BLANK_SEC;
  return !falls || newStock || candidate.lastAt - candidate.since >= FALL_HOLDS_SEC;
}

/** Notes that a meter has digits in it, readable or not. */
function showing(side: SideWatch, other: SideWatch, at: number): SideWatch {
  const goneSec = at - side.shownAt;
  const flicker = goneSec <= FLICKER_SEC;
  let { back } = side;
  if (side.percent !== null && goneSec >= KNOCKOUT_BLANK_SEC) {
    back = { shownSec: 0, alone: other.shownAt - side.shownAt >= OUTLIVES_SEC };
  } else if (back && flicker) {
    back = { ...back, shownSec: back.shownSec + goneSec };
  }
  const stayedUntil = flicker && side.stayedUntil === side.shownAt ? at : side.stayedUntil;
  return { ...side, shownAt: at, stayedUntil, back };
}

function observeSide(
  before: SideWatch,
  other: SideWatch,
  at: number,
  percent: number | null,
  shows: boolean,
): SideWatch {
  if (!shows) return before;
  const side = showing(before, other, at);
  if (percent === null) return side;
  if (percent === side.percent) {
    // A stock lost at 0.0 comes back at 0.0.
    return percent === 0 && side.back?.alone
      ? accept(side, at, at, percent)
      : { ...side, lastSeenAt: at, stayedUntil: at, candidate: null, lone: null, back: null };
  }

  const previous = side.candidate;
  const repeats =
    previous !== null &&
    previous.percent === percent &&
    at - previous.lastAt <= AGREE_WITHIN_SEC;
  const candidate = { percent, since: repeats ? previous.since : at, lastAt: at };
  if (isConfirmed(side, candidate)) return accept(side, candidate.since, at, percent);
  const lone = couldBeLastHit(side, percent) ? { percent, at } : side.lone;
  return { ...side, candidate, lone };
}

/** Before a match, forget a side that has not been seen for a moment. */
const freshen = (side: SideWatch, at: number): SideWatch =>
  side.percent !== null && at - side.lastSeenAt > AGREE_WITHIN_SEC ? NEW_SIDE : side;

function toMatch(sides: Sides<SideWatch>, interrupted: boolean): MatchPercents {
  const trim = ({ points, knockouts, lastSeenAt }: SideWatch): SidePercents => ({
    points,
    knockouts,
    lastSeenAt,
  });
  return {
    startedAt: Math.min(sides[0].points[0][0], sides[1].points[0][0]),
    endedAt: Math.max(sides[0].lastSeenAt, sides[1].lastSeenAt),
    joinedLate: sides.some((side) => side.points[0][1] !== 0),
    interrupted: interrupted || sides.some((side) => side.missedStock),
    endSeen: false,
    sides: [trim(sides[0]), trim(sides[1])],
  };
}

/** Whether a pause may hide which meter went blank first, or a last read. */
function hidesTheEnd(pause: Pause | null, [a, b]: Sides<SideWatch>): boolean {
  return (
    pause !== null &&
    pause.to > Math.min(a.lastSeenAt, b.lastSeenAt) &&
    pause.from < Math.max(a.lastSeenAt, b.lastSeenAt) + OUTLIVES_SEC
  );
}

/** Which meter outlived the other: 0, 1, or null when both went together. */
function outliver(a: number, b: number): SideIndex | null {
  if (Math.abs(a - b) <= OUTLIVES_SEC) return null;
  return a > b ? 0 : 1;
}

/** Whether digits that lingered unread say otherwise about who went first. */
const isOrderClear = ([a, b]: Sides<SideWatch>): boolean =>
  outliver(a.lastSeenAt, b.lastSeenAt) === outliver(a.stayedUntil, b.stayedUntil);

function close(watch: PercentWatch, match: MatchPercents, endSeen: boolean): PercentWatch {
  return {
    ...NEW_WATCH,
    sampledAt: watch.sampledAt,
    shownAt: watch.shownAt,
    finished: [...watch.finished, { ...match, endSeen }],
    closed: watch.sides,
  };
}

/** A match has just come into view: a new one, or the last one carrying on. */
function begin(watch: PercentWatch, sides: Sides<SideWatch>): PercentWatch {
  const fresh = toMatch(sides, false);
  const last = watch.finished[watch.finished.length - 1];
  const tooSoon =
    watch.closed !== null && fresh.startedAt - last.endedAt <= RESUME_WITHIN_SEC;
  if (!tooSoon || !watch.closed || !fresh.joinedLate) {
    const current = { ...fresh, interrupted: tooSoon };
    return { ...watch, sides, current, interrupted: tooSoon, closed: null };
  }
  // At 0.0 before and after, there is no telling whether a stock was lost.
  const carryOn = (old: SideWatch, now: SideWatch): SideWatch =>
    now.percent === old.percent
      ? { ...old, lastSeenAt: now.lastSeenAt, shownAt: now.shownAt, stayedUntil: now.stayedUntil }
      : accept(old, now.points[0][0], now.lastSeenAt, now.percent ?? 0);
  const resumed: Sides<SideWatch> = [
    carryOn(watch.closed[0], sides[0]),
    carryOn(watch.closed[1], sides[1]),
  ];
  return {
    ...watch,
    sides: resumed,
    current: toMatch(resumed, true),
    finished: watch.finished.slice(0, -1),
    interrupted: true,
    closed: null,
  };
}

/** Feeds one pair of reads, taken at `at` seconds, into the watch. `shows` says
 *  which meters had digits in them, readable or not. Leave out moments when the
 *  meters could not be watched at all. */
export function observe(
  before: PercentWatch,
  at: number,
  percents: Sides<number | null>,
  shows: Sides<boolean> = [percents[0] !== null, percents[1] !== null],
): PercentWatch {
  const sinceLast = at - before.sampledAt;
  const paused = sinceLast > PAUSE_SEC;
  const watch =
    before.current && sinceLast > RESUME_WITHIN_SEC
      ? close(before, before.current, false)
      : before;
  const playing = watch.current !== null;
  const known: Sides<SideWatch> = playing
    ? watch.sides
    : [freshen(watch.sides[0], at), freshen(watch.sides[1], at)];
  const sides: Sides<SideWatch> = [
    observeSide(known[0], known[1], at, percents[0], shows[0]),
    observeSide(known[1], known[0], at, percents[1], shows[1]),
  ];

  const isShown = shows[0] || shows[1];
  const isBelieved = sides.some((side) => side.lastSeenAt === at);
  const longestBlankSec = isShown
    ? Math.max(watch.longestBlankSec, at - watch.shownAt)
    : watch.longestBlankSec;
  const seenBlankSec = isShown || paused ? 0 : sinceLast;
  const next: PercentWatch = {
    ...watch,
    sides,
    sampledAt: at,
    shownAt: isShown ? at : watch.shownAt,
    longestBlankSec: isBelieved ? 0 : longestBlankSec,
    blankSec: isBelieved ? 0 : watch.blankSec + seenBlankSec,
    pause: paused ? { from: before.sampledAt, to: at } : watch.pause,
    interrupted:
      playing &&
      (watch.interrupted || (isBelieved && longestBlankSec > INTERRUPTED_SEC)),
  };
  if (!playing) {
    return sides.some((side) => side.percent === null) ? next : begin(next, sides);
  }
  const match = toMatch(sides, next.interrupted);
  if (next.blankSec < OVER_AFTER_SEC) return { ...next, current: match };
  const endSeen =
    at - match.endedAt <= CLEAN_END_SEC &&
    !hidesTheEnd(next.pause, sides) &&
    isOrderClear(sides);
  return close(next, match, endSeen);
}

/** Closes a match still open when reading stops. Its end was not seen. */
export function finish(watch: PercentWatch): PercentWatch {
  return watch.current
    ? { ...close(watch, watch.current, false), closed: null }
    : watch;
}

const NOTHING_KNOWN: StockSummary = { stocksLost: null, winner: null, stocksLeft: null };

export function summarise(match: MatchPercents): StockSummary {
  if (!match.endSeen) return NOTHING_KNOWN;
  const { sides } = match;
  const last = outliver(sides[0].lastSeenAt, sides[1].lastSeenAt);
  if (match.joinedLate || match.interrupted) {
    return { ...NOTHING_KNOWN, winner: last };
  }
  const lost = (i: SideIndex) => sides[i].knockouts.length + (last === i ? 0 : 1);
  const stocksLost: Sides<number> = [lost(0), lost(1)];
  // Someone has won only if exactly one side is out of stocks. Otherwise the
  // match was quit, or the TV was blocked and never came back.
  const isOut = stocksLost.map((stocks) => stocks === STOCKS_PER_PLAYER);
  if (isOut[0] === isOut[1]) return { stocksLost, winner: null, stocksLeft: null };
  const winner = isOut[0] ? 1 : 0;
  return { stocksLost, winner, stocksLeft: STOCKS_PER_PLAYER - stocksLost[winner] };
}
