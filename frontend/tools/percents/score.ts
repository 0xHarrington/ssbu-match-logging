// Lines timelines up with a recording's truth table and scores them.
import {
  summarise,
  type MatchPercents,
  type StockSummary,
} from '../../src/capture/percentTimeline';
import type { PercentTimelinePayload } from '../../src/lib/api';
import type { Span } from './pieces';

/** One row of the truth table. The logged fields are null for a match that was
 *  never logged. */
export interface TruthMatch extends Span {
  readonly n: number;
  readonly winner: string | null;
  readonly matchId: string | null;
  readonly loggedWinner: string | null;
  readonly loggedStocks: number | null;
}

/** Name tags read off one saved frame, `second` seconds into the recording. */
export interface TagRead {
  readonly second: number;
  readonly left_tag: string | null;
  readonly right_tag: string | null;
}

export type ScreenSide = 'left' | 'right';
export type Verdict = 'right' | 'open' | 'wrong' | 'not logged';

export interface Pair {
  readonly truth: TruthMatch;
  readonly timeline: MatchPercents | null;
}

export interface Scored extends Pair {
  readonly payload: PercentTimelinePayload | null;
  readonly mattSide: ScreenSide | null;
  readonly winnerName: string | null;
  readonly verdict: Verdict;
}

const SIDES: readonly [ScreenSide, ScreenSide] = ['left', 'right'];
/** Names as the game shows them; the same table as backend/match_card.py. */
const PLAYER_TAGS = new Map([
  ['wimwam', 'Matt'],
  ['matt', 'Matt'],
  ['shayne', 'Shayne'],
]);

/** Pairs each truth row with the timeline that covers most of it. */
export function joinToTruth(
  timelines: readonly MatchPercents[],
  rows: readonly TruthMatch[],
  startedAt: number,
): { pairs: Pair[]; extra: MatchPercents[] } {
  const overlap = (m: MatchPercents, row: Span) =>
    Math.min(m.endedAt - startedAt, row.endS) - Math.max(m.startedAt - startedAt, row.startS);
  const pairs = rows.map((truth) => {
    const [best] = timelines
      .filter((m) => overlap(m, truth) > 0)
      .sort((a, b) => overlap(b, truth) - overlap(a, truth));
    return { truth, timeline: best ?? null };
  });
  const used = new Set(pairs.map((pair) => pair.timeline));
  return { pairs, extra: timelines.filter((m) => !used.has(m)) };
}

const playerOf = (tag: string | null) =>
  PLAYER_TAGS.get((tag ?? '').toLowerCase().replace(/[^a-z0-9]/g, ''));

function mattSideIn({ left_tag, right_tag }: TagRead): ScreenSide | null {
  const [left, right] = [playerOf(left_tag), playerOf(right_tag)];
  if (left === right) return null;
  return left === 'Matt' || right === 'Shayne' ? 'left' : 'right';
}

/** Matt's side by majority of the name tags seen during the match. */
export function mattSideOf(reads: readonly TagRead[], match: Span): ScreenSide | null {
  const votes = reads
    .filter(({ second }) => second >= match.startS && second <= match.endS)
    .map(mattSideIn);
  const [left, right] = SIDES.map((side) => votes.filter((v) => v === side).length);
  if (left === right) return null;
  return left > right ? 'left' : 'right';
}

const nameOf = (winner: 0 | 1 | null, mattSide: ScreenSide | null) => {
  if (winner === null || mattSide === null) return null;
  return SIDES[winner] === mattSide ? 'Matt' : 'Shayne';
};

export function verdictOf(
  summary: StockSummary | null,
  mattSide: ScreenSide | null,
  truth: TruthMatch,
): Verdict {
  if (truth.matchId === null) return 'not logged';
  const winner = nameOf(summary?.winner ?? null, mattSide);
  const stocks = summary?.stocksLeft ?? null;
  if (winner !== null && winner !== truth.loggedWinner) return 'wrong';
  if (stocks !== null && stocks !== truth.loggedStocks) return 'wrong';
  return winner === null || stocks === null ? 'open' : 'right';
}

/** Adds the request the browser would have sent for the match, and the score. */
export function score(pair: Pair, tags: readonly TagRead[], captureSessionId: string): Scored {
  const { truth, timeline } = pair;
  const summary = timeline && summarise(timeline);
  const mattSide = mattSideOf(tags, truth);
  return {
    ...pair,
    // Same order as TimelineOutbox.offer.
    payload:
      timeline && summary
        ? { ...timeline, ...summary, captureSessionId, matchNumber: truth.n }
        : null,
    mattSide,
    winnerName: nameOf(summary?.winner ?? null, mattSide),
    verdict: verdictOf(summary, mattSide, truth),
  };
}

/** "IMG_8721.MOV", filmed on 2026-12-23, becomes "img8721-20261223". */
export function sessionIdOf(video: string, startedAt: string): string {
  const name = video.replace(/\.[^.]*$/, '').toLowerCase().replace(/[^a-z0-9]/g, '');
  return `${name}-${startedAt.slice(0, 10).replace(/-/g, '')}`;
}
