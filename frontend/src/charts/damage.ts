// What one match's percent timeline shows, and how much of it may be claimed.
// See capture/percentTimeline.ts for what the timeline and its flags mean.
import { formatClock } from '../capture/replay';
import { STOCKS_PER_PLAYER, summarise, type MatchPercents } from '../capture/percentTimeline';
import { parseStocks } from '../session/format';
import type { LinkedPercents, Match, Player } from '../types';
import { pct } from './theme';

/** Seconds since reading began, and a percent. */
export type DamagePoint = readonly [number, number];

/** One stock: its percents, up to the drop that ended it or the last read. */
export interface DamageStock {
  readonly steps: readonly DamagePoint[];
  readonly until: number;
  readonly lost: boolean;
}

export interface DamageLine {
  /** The percent from each moment on, with the drop to zero at a lost stock. */
  readonly steps: readonly DamagePoint[];
  /** The same steps, one stock at a time. */
  readonly stocks: readonly DamageStock[];
  /** The last read before each stock seen lost, the last stock included when
   *  `out`. Sometimes a hit short of the percent the stock was really lost at. */
  readonly lost: readonly DamagePoint[];
  /** The last read. The line stops here. */
  readonly end: DamagePoint;
  /** Knocked out at the end, which leaves no return to zero in the reads. */
  readonly out: boolean;
}

export interface DamageStory {
  readonly seconds: number;
  readonly lines: Readonly<Record<Player, DamageLine>>;
  readonly endSeen: boolean;
  /** Null when the reads don't settle it. */
  readonly winner: Player | null;
  readonly stocksLeft: number | null;
  /** False when a stock lost before or between the reads may have gone unseen. */
  readonly stocksCounted: boolean;
}

/** Shown under every chart, and the key to its crosses. 48 knockouts of the
 *  2026-12-23 recording were checked by eye: 6 stored percents were low, 5 of
 *  them by 15.0 to 17.7, none high. A misread can still put one high. */
export const READ_LIMITS =
  '✕ is the last percent read before a lost stock. ' +
  '6 of the 48 checked were low, usually by 15 to 18 points; none was high.';

/** Cuts a line at the drop of each fall. That is the first zero from the fall
 *  on: later than the fall itself after a hit that was read only once. */
function stocksOf(steps: readonly DamagePoint[], falls: readonly DamagePoint[], end: DamagePoint, out: boolean): DamageStock[] {
  const starts = falls.reduce<number[]>((found, [fell]) => {
    const from = found[found.length - 1];
    const drop = steps.findIndex(([at, percent], i) => i > from && at >= fell && percent === 0);
    return drop === -1 ? found : [...found, drop];
  }, [0]);
  return starts.map((start, i) => {
    const next = starts[i + 1];
    const last = next === undefined;
    return { steps: steps.slice(start, next), until: last ? end[0] : steps[next][0], lost: last ? out : true };
  });
}

export type UncountedWhy = 'joinedLate' | 'interrupted';

/** Why a stock lost before or between the reads may have gone unseen. Empty when
 *  none can have. */
export const uncountedBecause = ({ joinedLate, interrupted }: MatchPercents): UncountedWhy[] => [
  ...(joinedLate ? (['joinedLate'] as const) : []),
  ...(interrupted ? (['interrupted'] as const) : []),
];

export function damageStory({ timeline, mattSide }: LinkedPercents): DamageStory {
  const { winner, stocksLost, stocksLeft } = summarise(timeline);
  const matt = mattSide === 'left' ? 0 : 1;
  const shayne = matt === 0 ? 1 : 0;

  const lineOf = (side: 0 | 1): DamageLine => {
    const { points, knockouts, lastSeenAt } = timeline.sides[side];
    const since = (at: number) => at - timeline.startedAt;
    const falls = knockouts.map(({ at, percent }): DamagePoint => [since(at), percent]);
    // A hit read only once starts at its knockout, and a drop there would hide
    // it. The 0.0 that proved it, read within 1.55 s, is its drop.
    const drops = falls.filter(([at]) => !points.some(([start]) => since(start) === at));
    // With no winner the match was not played out, so a line that stops first
    // may just be a match that was quit. With one, both can still go out at once.
    const lostLast = stocksLost ? stocksLost[side] > knockouts.length : side !== winner;
    const out = winner !== null && lostLast;
    const end: DamagePoint = [since(lastSeenAt), points[points.length - 1][1]];
    const steps = [
      ...points.map(([at, percent]): DamagePoint => [since(at), percent]),
      ...drops.map(([at]): DamagePoint => [at, 0]),
    ].sort((a, b) => a[0] - b[0]);
    return {
      steps,
      stocks: stocksOf(steps, falls, end, out),
      lost: out ? [...falls, end] : falls,
      end,
      out,
    };
  };

  return {
    seconds: timeline.endedAt - timeline.startedAt,
    lines: { Matt: lineOf(matt), Shayne: lineOf(shayne) },
    endSeen: timeline.endSeen,
    winner: winner === null ? null : winner === matt ? 'Matt' : 'Shayne',
    stocksLeft,
    stocksCounted: uncountedBecause(timeline).length === 0,
  };
}

/** The percent showing at a moment, or null outside the reads. */
export function percentAt({ steps, end }: DamageLine, sec: number): number | null {
  if (sec > end[0]) return null;
  return steps.reduce<number | null>((held, [at, percent]) => (at <= sec ? percent : held), null);
}

/** How a player stands at one moment. */
export interface Standing {
  /** Null once their reads have stopped. */
  readonly percent: number | null;
  /** Out of the match. Not so for a winner who lost a stock on the last hit. */
  readonly out: boolean;
  /** Null when a lost stock may have gone unseen, so also at the end of a match
   *  whose end was. */
  readonly stocksLeft: number | null;
}

/** At a moment, or as the match ended when there is none. */
export function standingAt({ lines, stocksCounted, winner }: DamageStory, player: Player, sec: number | null): Standing {
  const line = lines[player];
  const at = sec ?? Infinity;
  // A drop shows a zero at once. The last stock has none, so its percent stays
  // up through the last read.
  const lost = line.stocks.filter(
    (stock, i) => stock.lost && (at > stock.until || (at === stock.until && i < line.stocks.length - 1)),
  );
  const counted = stocksCounted && (sec !== null || winner !== null);
  return {
    percent: sec === null && !line.out ? line.end[1] : percentAt(line, at),
    out: line.out && player !== winner && at > line.end[0],
    stocksLeft: counted ? Math.max(0, STOCKS_PER_PLAYER - lost.length) : null,
  };
}

export const stocksText = (n: number) => `${n} stock${n === 1 ? '' : 's'}`;

type Logged = Pick<Match, 'winner' | 'stocks_remaining'>;

/** What to say when the percents and the log disagree on a match, or null. */
export function contradiction({ winner, stocksLeft }: DamageStory, logged: Logged): string | null {
  if (winner === null || (logged.winner !== 'Matt' && logged.winner !== 'Shayne')) return null;
  const loggedLeft = parseStocks(logged.stocks_remaining);
  const sameStocks = stocksLeft === null || loggedLeft === null || stocksLeft === loggedLeft;
  if (winner === logged.winner && sameStocks) return null;
  const left = stocksLeft === null ? '' : ` with ${stocksText(stocksLeft)} left`;
  // The logged result stands right above, so it isn't said again.
  return `This doesn’t match the log: the percents have ${winner} winning${left}.`;
}

/** What the reads leave open or dispute, one line each. */
export function notesFor(
  story: DamageStory,
  { timeline, sidesSure }: LinkedPercents,
  logged: Logged,
): string[] {
  const notes = [
    timeline.joinedLate &&
      'Reading began partway through the match. Stocks lost before that weren’t seen, and the times count from there.',
    timeline.interrupted && 'Reading was interrupted, so a lost stock may be missing.',
    !timeline.endSeen && 'The end of the match wasn’t seen, so the last knockout isn’t shown.',
    timeline.endSeen && story.winner === null && 'The percents don’t show who won.',
    // A side that was assumed can't contradict anything.
    sidesSure
      ? contradiction(story, logged)
      : 'The name tags weren’t read, so which line is whose is assumed.',
  ];
  return notes.filter((note): note is string => typeof note === 'string');
}

/** "73%, 99% and 146%" */
const listed = (points: readonly DamagePoint[]) => {
  const all = points.map(([, percent]) => pct(percent));
  return all.length < 2 ? all.join('') : `${all.slice(0, -1).join(', ')} and ${all[all.length - 1]}`;
};

/** Nothing is said of who was still in when the end wasn't seen. */
export const lastReadLabel = ({ winner }: DamageStory): string =>
  winner === null ? 'Last read at' : 'Still in, last read at';

/** The chart in words, for a screen reader. */
export function summaryOf(story: DamageStory, order: readonly Player[]): string {
  const sentences = order.map((player) => {
    const { lost, end, out } = story.lines[player];
    const each = lost.length === 1 ? 'the' : 'each';
    const last = `${lastReadLabel(story).replace(/^./, (c) => c.toLowerCase())} ${pct(end[1])}`;
    if (lost.length === 0) return `${player}: ${last}.`;
    return `${player}’s last read before ${each} lost stock: ${listed(lost)}${out ? '' : `; ${last}`}.`;
  });
  return [`Damage over ${formatClock(story.seconds)}.`, ...sentences].join(' ');
}
