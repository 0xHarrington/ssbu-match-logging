// Whole made-up sessions, for tests.
import { timelineStats, type TimelineStats } from '../timelineStats';
import { madeUp, type MadeUpMatch } from './madeUp';

const ON_FALCON = { Matt: 'Captain Falcon', Shayne: 'Snake' };

/** Matt wins with `left` stocks. He goes ahead at 30 s and is never behind. Each of
 *  his lost stocks ends at `matt` percent and each of Shayne's at `shayne`. */
export function mattWins(i: number, fields: Partial<MadeUpMatch> = {}, { left = 2, matt = 90, shayne = 90 } = {}): MadeUpMatch {
  const mattLoses = Array.from({ length: 3 - left }, (_, n) => ({ reads: [[41 + 20 * n, matt]] as const, lostAt: 50 + 20 * n }));
  return {
    id: `m${i}`,
    startedAt: 1000 + 200 * i,
    winner: 'Matt',
    stocksLeft: left,
    fighters: ON_FALCON,
    Matt: { lastSeenAt: 124, stocks: [...mattLoses, { reads: [[115, 10]] }] },
    Shayne: {
      lastSeenAt: 120,
      stocks: [{ reads: [[10, shayne]], lostAt: 30 }, { reads: [[40, shayne]], lostAt: 100 }, { reads: [[110, shayne]] }],
    },
    ...fields,
  };
}

/** Matt wins with one stock left, and nobody is ahead before the last stock: both
 *  players lose their first two within the same second. */
export const neverLed = (i: number): MadeUpMatch => mattWins(i, {
  stocksLeft: 1,
  Matt: { lastSeenAt: 104, stocks: [{ reads: [[10, 80]], lostAt: 20 }, { reads: [[50, 90]], lostAt: 60 }, { reads: [[95, 30]] }] },
  Shayne: { lastSeenAt: 100, stocks: [{ reads: [[12, 70]], lostAt: 20.5 }, { reads: [[50, 95]], lostAt: 60.5 }, { reads: [[95, 60]] }] },
});

/** The same match with the players swapped. */
export const swapped = (match: MadeUpMatch): MadeUpMatch => ({ ...match, Matt: match.Shayne, Shayne: match.Matt, winner: 'Shayne' });

export const many = (n: number, make: (i: number) => MadeUpMatch): MadeUpMatch[] => Array.from({ length: n }, (_, i) => make(i));

export function statsOf(matches: readonly MadeUpMatch[], unfilmed = 0): TimelineStats {
  const made = matches.map(madeUp);
  const others = Array.from({ length: unfilmed }, (_, i) => madeUp(mattWins(900 + i)).logged);
  return timelineStats(made.map(({ linked }) => linked), [...others, ...made.map(({ logged }) => logged)]);
}
