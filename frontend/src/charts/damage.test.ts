import { describe, expect, it } from 'vitest';
import type { LinkedPercents } from '../types';
import { damageStory, notesFor, percentAt, standingAt, summaryOf } from './damage';
import fixture from './fixtures/timelines.json';

type Timeline = LinkedPercents['timeline'];
// JSON has no tuples, so its types are wider than the real ones.
const { finished, bothOut } = fixture as unknown as Record<'finished' | 'bothOut', Timeline>;

const linked = (timeline: Timeline, fields: Partial<LinkedPercents> = {}): LinkedPercents => ({
  matchId: 'm',
  mattSide: 'right',
  sidesSure: true,
  timeline,
  ...fields,
});
/** The same match as the reader stores it now: Shayne's 120.4 was read once,
 *  1.4 s before the 0.0. */
const hitReadOnce: Timeline = {
  ...finished,
  sides: [
    {
      ...finished.sides[0],
      points: finished.sides[0].points.flatMap((point) =>
        point[1] === 101.9 ? [point, [1798080750.4, 120.4] as const] : [point],
      ),
      knockouts: [finished.sides[0].knockouts[0], { at: 1798080750.4, percent: 120.4 }],
    },
    finished.sides[1],
  ],
};
const percents = (steps: ReadonlyArray<readonly [number, number]>) => steps.map(([, p]) => p);

describe('damageStory', () => {
  it('gives each player the line of their side', () => {
    const right = damageStory(linked(finished)).lines;
    const left = damageStory(linked(finished, { mattSide: 'left' })).lines;
    expect(percents(right.Matt.lost)).toEqual([73.4, 99.2, 146]);
    expect(percents(right.Shayne.lost)).toEqual([177.6, 101.9]);
    expect(left.Matt.steps).toEqual(right.Shayne.steps);
  });

  it('counts time from the start of the match', () => {
    const { seconds, lines } = damageStory(linked(finished));
    expect(seconds).toBeCloseTo(131.2);
    expect(lines.Matt.steps[0]).toEqual([0, 0]);
    expect(lines.Matt.steps[1][0]).toBeCloseTo(7.6);
  });

  it('drops to zero at the knockout, not when the next stock shows up', () => {
    const { steps } = damageStory(linked(finished)).lines.Matt;
    const drop = steps.findIndex(([, p], i) => i > 0 && p === 0);
    expect(steps[drop - 1][1]).toBe(73.4);
    expect(steps[drop][0]).toBeCloseTo(34.3);
  });

  it('shows a last hit that was read only once until the 0.0 is read', () => {
    const { steps, lost } = damageStory(linked(hitReadOnce)).lines.Shayne;
    const hit = steps.findIndex(([, p]) => p === 120.4);
    expect(percents(steps.slice(hit - 1, hit + 3))).toEqual([101.9, 120.4, 0, 20.4]);
    expect(steps[hit][0]).toBeCloseTo(104.4);
    expect(steps[hit + 1][0]).toBeCloseTo(105.8);
    expect(lost[1]).toEqual(steps[hit]);
  });

  it('leaves the last knockout without a return to zero', () => {
    const { Matt, Shayne } = damageStory(linked(finished)).lines;
    expect(Matt.out).toBe(true);
    expect(Matt.end[1]).toBe(146);
    expect(Matt.end[0]).toBeCloseTo(126.9);
    expect(Matt.steps[Matt.steps.length - 1][1]).toBe(146);
    expect(Shayne.out).toBe(false);
    expect(Shayne.end[1]).toBe(77.1);
  });

  it('counts the last stock of both when they went out together', () => {
    const story = damageStory(linked(bothOut, { mattSide: 'left' }));
    const { lines, winner } = story;
    expect(winner).toBe('Matt');
    expect([standingAt(story, 'Matt', null).stocksLeft, standingAt(story, 'Shayne', null).stocksLeft]).toEqual([2, 0]);
    expect(percents(lines.Matt.lost)).toEqual([143.8]);
    expect(percents(lines.Shayne.lost)).toEqual([92.6, 84.9, 51.4]);
    expect([lines.Matt.out, lines.Shayne.out]).toEqual([true, true]);
  });

  it('claims no winner and no last knockout when the end was not seen', () => {
    const { lines, winner } = damageStory(linked({ ...finished, endSeen: false }));
    expect(winner).toBeNull();
    expect([lines.Matt.out, lines.Shayne.out]).toEqual([false, false]);
    expect(percents(lines.Matt.lost)).toEqual([73.4, 99.2]);
  });

  it.each(['joinedLate', 'interrupted'] as const)('claims no counts when %s, but still who went last', (flag) => {
    const { lines, winner, stocksCounted } = damageStory(linked({ ...finished, [flag]: true }));
    expect([winner, stocksCounted]).toEqual(['Shayne', false]);
    expect(lines.Matt.out).toBe(true);
    expect(percents(lines.Matt.lost)).toEqual([73.4, 99.2, 146]);
  });

  it('claims nothing about the end of a match nobody won', () => {
    const [a, b] = finished.sides;
    const quit = { ...finished, sides: [a, { ...b, knockouts: [] }] as const };
    const { lines, winner } = damageStory(linked(quit));
    expect(winner).toBeNull();
    expect(lines.Matt.out).toBe(false);
  });
});

describe('percentAt', () => {
  const { Matt, Shayne } = damageStory(linked(finished)).lines;

  it('holds a percent until the next change', () => {
    expect(percentAt(Matt, 0)).toBe(0);
    expect(percentAt(Matt, 7.5)).toBe(0);
    expect(percentAt(Matt, 7.7)).toBe(13.8);
    expect(percentAt(Matt, 34)).toBe(73.4);
    expect(percentAt(Matt, 34.4)).toBe(0);
  });

  it('gives a last hit that was read only once at the knockout', () => {
    const once = damageStory(linked(hitReadOnce)).lines.Shayne;
    expect(percentAt(once, 104)).toBe(101.9);
    expect(percentAt(once, once.lost[1][0])).toBe(120.4);
    // The arrow keys move by whole seconds.
    expect(percentAt(once, 105)).toBe(120.4);
    expect(percentAt(once, 106)).toBe(0);
  });

  it('has none after the last read, or before the first', () => {
    expect(percentAt(Matt, 128)).toBeNull();
    expect(percentAt(Shayne, 128)).toBe(77.1);
    expect(percentAt({ ...Matt, steps: [[5, 10]] }, 4)).toBeNull();
  });
});

describe('stocks', () => {
  const of = (timeline: Timeline, player: 'Matt' | 'Shayne') => damageStory(linked(timeline)).lines[player].stocks;

  it('splits a line into stocks, each up to its drop', () => {
    const stocks = of(finished, 'Shayne');
    expect(stocks.map(({ steps }) => steps[0][1])).toEqual([0, 0, 0]);
    expect(stocks.map(({ steps }) => Math.round(steps[steps.length - 1][1]))).toEqual([178, 102, 77]);
    expect(stocks.map(({ lost }) => lost)).toEqual([true, true, false]);
    // Each starts where the one before it dropped.
    expect(stocks.slice(1).map(({ steps }) => steps[0][0])).toEqual(stocks.slice(0, 2).map(({ until }) => until));
    expect(of(finished, 'Matt').map(({ lost }) => lost)).toEqual([true, true, true]);
  });

  it('keeps a last hit read only once in the stock it took', () => {
    const [, second, third] = of(hitReadOnce, 'Shayne');
    expect(second.steps[second.steps.length - 1][1]).toBe(120.4);
    expect(second.until).toBeCloseTo(105.8);
    expect(percents(third.steps).slice(0, 2)).toEqual([0, 20.4]);
  });

  it('counts a stock lost at 0%', () => {
    const at = finished.startedAt;
    const fell = { points: [[at, 0], [at + 20, 12]], knockouts: [{ at: at + 10, percent: 0 }], lastSeenAt: at + 30 } as const;
    const [first, second] = of({ ...finished, endSeen: false, sides: [fell, finished.sides[1]] }, 'Shayne');
    expect([first.until, first.lost]).toEqual([10, true]);
    expect(percents(second.steps)).toEqual([0, 12]);
  });
});

describe('standingAt', () => {
  const at = (timeline: Timeline, player: 'Matt' | 'Shayne', sec: number | null) =>
    standingAt(damageStory(linked(timeline)), player, sec);

  it('gives the percent and the stocks left at a moment', () => {
    const [first] = damageStory(linked(finished)).lines.Shayne.stocks;
    expect(at(finished, 'Shayne', first.until - 0.1)).toEqual({ percent: 177.6, out: false, stocksLeft: 3 });
    expect(at(finished, 'Shayne', first.until)).toEqual({ percent: 0, out: false, stocksLeft: 2 });
  });

  it('takes the last stock only after its last read', () => {
    const { end } = damageStory(linked(finished)).lines.Matt;
    expect(at(finished, 'Matt', end[0])).toEqual({ percent: 146, out: false, stocksLeft: 1 });
    expect(at(finished, 'Matt', end[0] + 0.1)).toEqual({ percent: null, out: true, stocksLeft: 0 });
  });

  it('stands at the end of the match when no moment is given', () => {
    expect(at(finished, 'Matt', null)).toEqual({ percent: null, out: true, stocksLeft: 0 });
    expect(at(finished, 'Shayne', null)).toEqual({ percent: 77.1, out: false, stocksLeft: 1 });
  });

  it('has everyone at their last read when the end was not seen, and leaves the count to the log', () => {
    const unseen = { ...finished, endSeen: false };
    expect(at(unseen, 'Matt', null)).toEqual({ percent: 146, out: false, stocksLeft: null });
    // Up to a moment that was read, the count holds.
    expect(at(unseen, 'Matt', 126)).toEqual({ percent: 124.6, out: false, stocksLeft: 1 });
  });

  it('does not call the winner out for losing a stock on the last hit', () => {
    const story = damageStory(linked(bothOut, { mattSide: 'left' }));
    expect(standingAt(story, 'Matt', null)).toEqual({ percent: null, out: false, stocksLeft: 2 });
    expect(standingAt(story, 'Shayne', null)).toEqual({ percent: null, out: true, stocksLeft: 0 });
  });

  it.each(['joinedLate', 'interrupted'] as const)('counts no stocks when %s, as some may be missing', (flag) => {
    expect(at({ ...finished, [flag]: true }, 'Shayne', 60).stocksLeft).toBeNull();
    expect(at({ ...finished, [flag]: true }, 'Shayne', null).stocksLeft).toBeNull();
  });
});

describe('notesFor', () => {
  const log = { winner: 'Shayne', stocks_remaining: 1 };
  const notes = (timeline: Timeline, match = log as { winner: string; stocks_remaining: number | string | null }, fields = {}) => {
    const data = linked(timeline, fields);
    return notesFor(damageStory(data), data, match);
  };

  it('says nothing when the timeline is whole and agrees with the log', () => {
    expect(notes(finished)).toEqual([]);
    expect(notes(finished, { winner: 'Shayne', stocks_remaining: '1.0' })).toEqual([]);
    expect(notes(finished, { winner: 'Shayne', stocks_remaining: null })).toEqual([]);
  });

  it('says what each flag leaves out', () => {
    expect(notes({ ...finished, joinedLate: true })[0]).toMatch(/began partway/);
    expect(notes({ ...finished, interrupted: true })[0]).toMatch(/lost stock may be missing/);
    expect(notes({ ...finished, endSeen: false })[0]).toMatch(/end of the match wasn’t seen/);
  });

  it('says so when a sure timeline contradicts the log', () => {
    expect(notes(finished, { winner: 'Matt', stocks_remaining: 1 })[0]).toBe(
      'This doesn’t match the log: the percents have Shayne winning with 1 stock left.',
    );
    expect(notes(finished, { winner: 'Shayne', stocks_remaining: 2 })[0]).toBe(
      'This doesn’t match the log: the percents have Shayne winning with 1 stock left.',
    );
    expect(notes({ ...finished, joinedLate: true }, { winner: 'Matt', stocks_remaining: 1 })[1]).toBe(
      'This doesn’t match the log: the percents have Shayne winning.',
    );
  });

  it('never contradicts the log on a guess', () => {
    const wrong = { winner: 'Matt', stocks_remaining: 1 };
    expect(notes({ ...finished, endSeen: false }, wrong)).toHaveLength(1);
    const assumed = notes(finished, wrong, { sidesSure: false });
    expect(assumed).toHaveLength(1);
    expect(assumed[0]).toMatch(/whose is assumed/);
  });
});

describe('summaryOf', () => {
  it('has only a last read for a player who lost no stock', () => {
    const [a, b] = finished.sides;
    const clean = { ...finished, sides: [{ ...a, knockouts: [] }, b] as const };
    expect(summaryOf(damageStory(linked(clean)), ['Shayne'])).toBe('Damage over 2:11. Shayne: still in, last read at 77%.');
  });

  it('says in words what the chart shows', () => {
    expect(summaryOf(damageStory(linked(finished)), ['Matt', 'Shayne'])).toBe(
      'Damage over 2:11. Matt’s last read before each lost stock: 73%, 99% and 146%. Shayne’s last read before each lost stock: 178% and 102%; still in, last read at 77%.',
    );
    expect(summaryOf(damageStory(linked(bothOut, { mattSide: 'left' })), ['Matt', 'Shayne'])).toBe(
      'Damage over 1:14. Matt’s last read before the lost stock: 144%. Shayne’s last read before each lost stock: 93%, 85% and 51%.',
    );
  });

  it('claims no end that was not seen', () => {
    expect(summaryOf(damageStory(linked({ ...finished, endSeen: false })), ['Shayne', 'Matt'])).toBe(
      'Damage over 2:11. Shayne’s last read before each lost stock: 178% and 102%; last read at 77%. Matt’s last read before each lost stock: 73% and 99%; last read at 146%.',
    );
  });
});
