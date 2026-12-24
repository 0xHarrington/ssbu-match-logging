import { describe, expect, it } from 'vitest';
import {
  NEW_WATCH,
  observe,
  summarise,
  type MatchPercents,
  type PercentWatch,
} from './percentTimeline';

type Row = [seconds: number, p1: number | null, p2: number | null];

const STEP = 0.1;

/** Plays rows of [how long, P1 percent, P2 percent] at ten reads a second. */
function play(rows: Row[], from: PercentWatch = NEW_WATCH, start = 0): PercentWatch {
  let watch = from;
  let tick = Math.round(start / STEP);
  for (const [seconds, p1, p2] of rows) {
    for (let i = 0; i < Math.round(seconds / STEP); i++, tick++) {
      watch = observe(watch, tick * STEP, [p1, p2]);
    }
  }
  return watch;
}

function finished(rows: Row[]): MatchPercents {
  const watch = play([...rows, [8, null, null]]);
  expect(watch.finished).toHaveLength(1);
  return watch.finished[0];
}

describe('observe', () => {
  it('keeps one point per change and ignores a single odd read', () => {
    const match = finished([
      [2, 0, 0],
      [1, 12.5, 0],
      [0.1, 72.5, 0],
      [1, 12.5, 0],
      [2, 30.1, 0],
    ]);
    expect(match.sides[0].points.map(([, percent]) => percent)).toEqual([0, 12.5, 30.1]);
    expect(match.sides[0].points[1][0]).toBeCloseTo(2, 5);
    expect(match.sides[1].points).toHaveLength(1);
  });

  it('counts a knockout when the percent returns to zero', () => {
    const match = finished([
      [2, 0, 0],
      [2, 95.2, 0],
      [2, null, 0],
      [2, 0, 0],
    ]);
    expect(match.sides[0].knockouts).toEqual([{ at: expect.closeTo(3.9, 5), percent: 95.2 }]);
  });

  it('does not take a covered meter for a knockout', () => {
    const match = finished([
      [2, 40, 0],
      [2, null, 0],
      [2, 40, 0],
    ]);
    expect(match.sides[0].knockouts).toEqual([]);
  });

  it('ends the match once both meters have been gone for a while', () => {
    const during = play([[3, 0, 0], [3, null, null]]);
    expect(during.current).not.toBeNull();
    const after = play([[3, null, null]], during, 6);
    expect(after.current).toBeNull();
    expect(after.finished).toHaveLength(1);
  });

  it('separates two matches and starts the second from scratch', () => {
    const watch = play([
      [2, 0, 0],
      [2, 80, 0],
      [20, null, null],
      [2, 0, 0],
      [2, 0, 9.9],
      [8, null, null],
    ]);
    expect(watch.finished).toHaveLength(2);
    expect(watch.finished[1].sides[0].knockouts).toEqual([]);
    expect(watch.finished[1].startedAt).toBeCloseTo(24, 5);
  });

  it('marks a match that was already under way', () => {
    expect(finished([[3, 50, 0]]).joinedLate).toBe(true);
    expect(finished([[3, 0, 0], [3, 50, 0]]).joinedLate).toBe(false);
  });

  it('never starts a match from one meter alone', () => {
    expect(play([[5, 0, null]]).current).toBeNull();
  });
});

describe('summarise', () => {
  const stock = (percent: number): Row[] => [
    [2, percent, 10],
    [2, null, 10],
    [2, 0, 10],
  ];

  it('names the winner as the side whose meter outlives the other', () => {
    const match = finished([[2, 0, 0], ...stock(90), ...stock(110), [2, 70, 10], [4, null, 10]]);
    expect(summarise(match)).toEqual({ stocksLost: [3, 0], winner: 1, stocksLeft: 3 });
  });

  it('counts a stock the winner loses in the last exchange', () => {
    const match = finished([[2, 0, 0], ...stock(90), ...stock(110), [2, 70, 10]]);
    expect(summarise(match)).toEqual({ stocksLost: [3, 1], winner: 1, stocksLeft: 2 });
  });

  it('leaves the winner open when both sides look equally out', () => {
    const match = finished([[2, 0, 0], [2, 70, 80]]);
    expect(summarise(match)).toEqual({ stocksLost: [1, 1], winner: null, stocksLeft: null });
  });

  it('does not count stocks for a match it joined late', () => {
    const match = finished([[2, 60, 10], [4, null, 10]]);
    expect(summarise(match)).toEqual({ stocksLost: null, winner: 1, stocksLeft: null });
  });
});
