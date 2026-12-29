// What one match's percent timeline shows, and how much of it may be claimed.
// See capture/percentTimeline.ts for what the timeline and its flags mean.
import { formatClock } from '../capture/replay';
import { summarise } from '../capture/percentTimeline';
import { parseStocks } from '../session/format';
import type { LinkedPercents, Match, Player } from '../types';
import { pct } from './theme';

/** Seconds since reading began, and a percent. */
export type DamagePoint = readonly [number, number];

export interface DamageLine {
  /** The percent from each moment on, with the drop to zero at a lost stock. */
  readonly steps: readonly DamagePoint[];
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
  /** Null when a lost stock may have gone unseen. */
  readonly stocksLost: Readonly<Record<Player, number>> | null;
  readonly stocksLeft: number | null;
}

/** Shown under every chart. 48 knockouts of the 2026-12-23 recording were checked
 *  by eye: 6 stored percents were low, 5 of them by 15.0 to 17.7, none high. */
export const READ_LIMITS =
  'Read off the screen. The hit that takes a stock is sometimes too quick to read, so a last read can be low: ' +
  '6 of the 48 checked on the test night were, typically by 15 to 18 points. ' +
  'A misread can put one high; none of those checked was.';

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
    return {
      steps: [
        ...points.map(([at, percent]): DamagePoint => [since(at), percent]),
        ...drops.map(([at]): DamagePoint => [at, 0]),
      ].sort((a, b) => a[0] - b[0]),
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
    stocksLost:
      winner === null || !stocksLost ? null : { Matt: stocksLost[matt], Shayne: stocksLost[shayne] },
    stocksLeft,
  };
}

/** The percent showing at a moment, or null outside the reads. */
export function percentAt({ steps, end }: DamageLine, sec: number): number | null {
  if (sec > end[0]) return null;
  return steps.reduce<number | null>((held, [at, percent]) => (at <= sec ? percent : held), null);
}

const stocks = (n: number) => `${n} stock${n === 1 ? '' : 's'}`;

type Logged = Pick<Match, 'winner' | 'stocks_remaining'>;

function contradiction({ winner, stocksLeft }: DamageStory, logged: Logged): string | null {
  if (winner === null || (logged.winner !== 'Matt' && logged.winner !== 'Shayne')) return null;
  const loggedLeft = parseStocks(logged.stocks_remaining);
  const sameStocks = stocksLeft === null || loggedLeft === null || stocksLeft === loggedLeft;
  if (winner === logged.winner && sameStocks) return null;
  const left = stocksLeft === null ? '' : ` with ${stocks(stocksLeft)} left`;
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
