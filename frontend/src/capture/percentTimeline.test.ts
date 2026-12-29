import { describe, expect, it } from 'vitest';
import knockoutReads from './fixtures/knockoutReads.json';
import {
  finish,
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

  it('forgets a meter seen well before the other one', () => {
    const watch = play([[1, 88, null], [3, null, null], [1, 0, 0]]);
    expect(watch.current?.joinedLate).toBe(false);
  });

  it('wants the two agreeing reads to be close together', () => {
    const watch = play([[2, 0, 0], [0.1, 55, 0], [2, null, 0], [0.1, 55, 0]]);
    expect(watch.current?.sides[0].points).toHaveLength(1);
  });

  it('believes a fall only when it holds', () => {
    const percents = (seconds: number) =>
      play([[2, 0, 0], [2, 40, 0], [seconds, 35, 0]]).current?.sides[0].points.map((p) => p[1]);
    expect(percents(0.8)).toEqual([0, 40]);
    expect(percents(1.5)).toEqual([0, 40, 35]);
  });

  it('counts a stock lost at 0.0', () => {
    const match = finished([[3, 0, 0], [2, null, 0], [3, 0, 0]]);
    expect(match.sides[0].knockouts).toEqual([{ at: expect.closeTo(2.9, 5), percent: 0 }]);
  });

  it('does not count one when the meter flickers, or both go together', () => {
    expect(finished([[3, 0, 0], [1, null, 0], [3, 0, 0]]).sides[0].knockouts).toEqual([]);
    expect(finished([[3, 0, 0], [2, null, null], [3, 0, 0]]).sides[0].knockouts).toEqual([]);
  });

  it('takes a stray 0.0 without a blank before it for a misread', () => {
    const match = finished([[2, 0, 0], [2, 40, 20], [0.3, 0, 20], [2, 40, 20]]);
    expect(match.sides[0].knockouts).toEqual([]);
    expect(match.sides[0].points.map((p) => p[1])).toEqual([0, 40]);
  });
});

describe('a single read just before a lost stock', () => {
  /** Left at 90, one read of `single`, and 0.0 again `blank` seconds later. */
  const lostAfter = (single: number, blank = 1.4, believed = 90) =>
    finished([
      [2, 0, 0],
      [2, believed, 0],
      [0.3, null, 0],
      [0.1, single, 0],
      [blank - 0.1, null, 0],
      [2, 0, 0],
    ]).sides[0];

  it('is the percent the stock was lost at', () => {
    const { points, knockouts } = lostAfter(105.3);
    expect(knockouts).toEqual([{ at: expect.closeTo(4.3, 5), percent: 105.3 }]);
    expect(points.map((p) => p[1])).toEqual([0, 90, 105.3, 0]);
    expect(points[2][0]).toBeCloseTo(4.3, 5);
  });

  it('counts for a stock that was still at 0.0', () => {
    const match = finished([[3, 0, 0], [0.1, 12.5, 0], [1.3, null, 0], [2, 0, 0]]);
    expect(match.sides[0].knockouts).toEqual([{ at: expect.closeTo(3, 5), percent: 12.5 }]);
    expect(match.sides[0].points.map((p) => p[1])).toEqual([0, 12.5, 0]);
  });

  it('may come two samples before the blank, and no sooner', () => {
    expect(lostAfter(105.3, 1.5).knockouts[0].percent).toBe(105.3);
    // The digits stood for another 0.3 s, so there may have been one more hit.
    expect(lostAfter(105.3, 1.6).knockouts[0].percent).toBe(90);
  });

  it('may come 1.3 s before the 0.0, but not 1.2 s', () => {
    expect(lostAfter(105.3, 1.3).knockouts[0].percent).toBe(105.3);
    // By then the meter was blank already, so there were no digits to read.
    expect(lostAfter(105.3, 1.2).knockouts[0].percent).toBe(90);
  });

  it('is ignored when it came as the new stock appeared', () => {
    const match = finished([
      [2, 0, 0],
      [2, 90, 0],
      [1.4, null, 0],
      [0.1, 105.3, 0],
      [2, 0, 0],
    ]);
    expect(match.sides[0].knockouts[0].percent).toBe(90);
  });

  it('is ignored when it is lower, or higher than hits can explain', () => {
    expect(lostAfter(9.3).knockouts[0].percent).toBe(90);
    expect(lostAfter(130).knockouts[0].percent).toBe(130);
    expect(lostAfter(130.1).knockouts[0].percent).toBe(90);
  });

  it('is ignored when it is less than a hit above, as a misread tenths digit is', () => {
    expect(lostAfter(90.4).knockouts[0].percent).toBe(90);
    expect(lostAfter(91.2).knockouts[0].percent).toBe(91.2);
  });

  it('is ignored when its tenths digit is an 8, which is often a misread', () => {
    expect(lostAfter(105.8).knockouts[0].percent).toBe(90);
  });

  it('is the later one when two differ', () => {
    const after = (first: number, second: number) =>
      finished([
        [2, 0, 0],
        [2, 90, 0],
        [0.1, first, 0],
        [0.1, second, 0],
        [1.3, null, 0],
        [2, 0, 0],
      ]).sides[0].knockouts[0].percent;
    expect(after(96.6, 105.3)).toBe(105.3);
    expect(after(105.3, 96.6)).toBe(96.6);
  });

  it('is forgotten once the old percent is back', () => {
    const match = finished([
      [2, 0, 0],
      [2, 90, 0],
      [0.1, 105.3, 0],
      [0.1, 90, 0],
      [1.3, null, 0],
      [2, 0, 0],
    ]);
    expect(match.sides[0].knockouts[0].percent).toBe(90);
    expect(match.sides[0].points.map((p) => p[1])).toEqual([0, 90, 0]);
  });

  it('is forgotten once another percent is believed', () => {
    const match = finished([
      [2, 0, 0],
      [2, 90, 0],
      [0.1, 105.3, 0],
      // Ends in an 8, so its own first read cannot stand in for the 105.3.
      [0.2, 96.8, 0],
      [1.2, null, 0],
      [2, 0, 0],
    ]);
    expect(match.sides[0].knockouts).toEqual([{ at: expect.closeTo(4.2, 5), percent: 96.8 }]);
    expect(match.sides[0].points.map((p) => p[1])).toEqual([0, 90, 96.8, 0]);
  });

  it('is dropped when the meter comes back without a lost stock', () => {
    const backAt = (percent: number, blank: number) =>
      finished([[2, 0, 0], [2, 90, 0], [0.1, 105.3, 0], [blank, null, 0], [2, percent, 0]]).sides[0];
    // Back too soon for a lost stock, at 0.0.
    expect(backAt(0, 0.9).knockouts).toEqual([]);
    expect(backAt(0, 0.9).points.map((p) => p[1])).toEqual([0, 90, 0]);
    // Gone for as long as a lost stock takes, but back at a higher percent. It
    // ends in an 8, so it does not take the 105.3's place as the single read.
    expect(backAt(110.8, 1.3).knockouts).toEqual([]);
    expect(backAt(110.8, 1.3).points.map((p) => p[1])).toEqual([0, 90, 110.8]);
  });

  it('changes nothing without a lost stock, or on the last one', () => {
    const covered = finished([[2, 90, 0], [0.1, 105.3, 0], [1.4, null, 0], [2, 90, 0]]);
    expect(covered.sides[0].points.map((p) => p[1])).toEqual([90]);
    const last = finished([[2, 0, 0], [2, 90, 0], [0.1, 105.3, 0], [4, null, 0]]);
    expect(last.sides[0].points.map((p) => p[1])).toEqual([0, 90]);
    expect(last.sides[0].lastSeenAt).toBeCloseTo(3.9, 5);
  });

  it.each(knockoutReads.knockouts)('on film: $name (match $match)', (film) => {
    const watch = film.reads.reduce((before, [at, left, right, leftShows, rightShows]) => {
      const shows = [leftShows === 1, rightShows === 1] as const;
      return observe(before, at ?? 0, [left, right], shows);
    }, NEW_WATCH);
    const side = watch.current?.sides[film.side];
    expect(side?.points[0][1]).toBe(film.believed);
    expect(side?.knockouts.map((k) => k.percent)).toEqual([film.expected]);
  });
});

describe('when nobody was watching', () => {
  const during = play([[3, 0, 0], [5, 30, 40]]);

  it('carries on after a gap in the samples', () => {
    const watch = play([[3, 55, 62]], during, 8 + 6);
    expect(watch.finished).toHaveLength(0);
    expect(watch.current).toMatchObject({ startedAt: 0, interrupted: true });
  });

  it('gives up on the match after a long gap', () => {
    const watch = play([[3, 55, 62]], during, 8 + 25);
    expect(watch.finished).toHaveLength(1);
    expect(watch.finished[0].endSeen).toBe(false);
    expect(watch.current?.joinedLate).toBe(true);
  });

  it('does not claim to have seen an end that fell in a gap', () => {
    const [match] = play([[8, null, null]], during, 8 + 3).finished;
    expect(match.endSeen).toBe(false);
    expect(summarise(match)).toEqual({ stocksLost: null, winner: null, stocksLeft: null });
  });

  it('picks the match up again after the TV was blocked', () => {
    const blocked = play([[7, null, null]], during, 8);
    expect(blocked.finished).toHaveLength(1);
    const watch = play([[3, 0, 45]], blocked, 15);
    expect(watch.finished).toHaveLength(0);
    expect(watch.current).toMatchObject({ startedAt: 0, interrupted: true });
    expect(watch.current?.sides[0].knockouts).toHaveLength(1);
    expect(watch.current?.sides[1].points.map((p) => p[1])).toEqual([0, 40, 45]);
  });

  it('knows a stock went by when a percent comes back lower', () => {
    const watch = play([[2, null, 40], [3, 12, 40]], during, 8);
    expect(watch.current?.interrupted).toBe(true);
  });

  it('rules out a lost stock while digits show, even unreadable ones', () => {
    let watch = during;
    for (let i = 0; i < 80; i++) watch = observe(watch, 8 + i * STEP, [null, null], [true, true]);
    watch = play([[3, 55, 62]], watch, 16);
    expect(watch.finished).toHaveLength(0);
    expect(watch.current?.interrupted).toBe(false);
  });

  it('leaves the count open when a stock may have gone by unread', () => {
    const unread = (watch: PercentWatch, from: number, seconds: number) => {
      let next = watch;
      for (let i = 0; i < Math.round(seconds / STEP); i++) {
        next = observe(next, from + i * STEP, [30, null], [true, true]);
      }
      return next;
    };
    // The right meter goes blank, returns unreadable, and is past 40 when read.
    const blank = play([[2, 30, null]], during, 8);
    const long = play([[2, 30, 47]], unread(blank, 10, 3), 13);
    expect(long.current?.interrupted).toBe(true);
    // A hit can hide a meter for as long, but then it is read at once.
    const short = play([[2, 30, 47]], unread(blank, 10, 1.2), 11.2);
    expect(short.current?.interrupted).toBe(false);
  });

  it('makes no claim when a meter was still showing after its last percent', () => {
    let watch = during;
    for (let i = 0; i < 40; i++) watch = observe(watch, 8 + i * STEP, [null, null], [false, true]);
    expect(play([[6, null, null]], watch, 12).finished[0].endSeen).toBe(false);
  });

  it('still names the winner when digits linger without changing the order', () => {
    const show = (watch: PercentWatch, from: number, seconds: number, right: number | null) => {
      let next = watch;
      for (let i = 0; i < Math.round(seconds / STEP); i++) {
        next = observe(next, from + i * STEP, [null, right], [false, true]);
      }
      return next;
    };
    const watch = show(show(during, 8, 2, 40), 10, 2, null);
    expect(play([[6, null, null]], watch, 12).finished[0].endSeen).toBe(true);
  });

  it('does not take digits that flash up on the results screen for a meter', () => {
    const blank = play([[4, null, 40], [2, null, null]], during, 8);
    const flash = observe(blank, 14, [null, null], [true, false]);
    expect(play([[6, null, null]], flash, 14.1).finished[0].endSeen).toBe(true);
  });

  it('does not count a stock for a player still at 0.0 after a blocked TV', () => {
    const watch = play([[2, 0, 0], [3, 0, 40], [8, null, null], [3, 0, 55]]);
    expect(watch.finished).toHaveLength(0);
    expect(watch.current?.sides[0].knockouts).toEqual([]);
  });

  it('does not trust an end that came long after the last percent', () => {
    let watch = during;
    for (let i = 0; i < 80; i++) watch = observe(watch, 8 + i * STEP, [null, null], [true, true]);
    expect(play([[8, null, null]], watch, 16).finished[0].endSeen).toBe(false);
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

  it('claims nothing for a match stopped partway', () => {
    const watch = play([[2, 0, 0], ...stock(90), ...stock(110), [3, 40, 10]]);
    expect(summarise(finish(watch).finished[0])).toEqual({
      stocksLost: null,
      winner: null,
      stocksLeft: null,
    });
  });

  it('names no winner while the loser still had stocks', () => {
    const match = finished([[2, 0, 0], ...stock(90), [2, 70, 10], [4, null, 10]]);
    expect(summarise(match)).toEqual({ stocksLost: [2, 0], winner: null, stocksLeft: null });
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
