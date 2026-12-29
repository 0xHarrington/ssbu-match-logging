import { describe, expect, it } from 'vitest';
import type { MatchPercents, StockSummary } from '../../src/capture/percentTimeline';
import { joinToTruth, mattSideOf, sessionIdOf, verdictOf, type TruthMatch } from './score';

const truth = (n: number, startS: number, endS: number, logged = true): TruthMatch => ({
  n,
  startS,
  endS,
  winner: 'Matt',
  matchId: logged ? `id${n}` : null,
  loggedWinner: logged ? 'Matt' : null,
  loggedStocks: logged ? 2 : null,
});

const side = { points: [], knockouts: [], lastSeenAt: 0 };
const found = (startedAt: number, endedAt: number): MatchPercents => ({
  startedAt,
  endedAt,
  joinedLate: false,
  interrupted: false,
  endSeen: true,
  sides: [side, side],
});

describe('joinToTruth', () => {
  const rows = [truth(1, 100, 200), truth(2, 240, 300)];

  it('pairs matches by when they were played', () => {
    const [a, b] = [found(1097, 1203), found(1236, 1301)];
    expect(joinToTruth([a, b], rows, 1000)).toEqual({
      pairs: [
        { truth: rows[0], timeline: a },
        { truth: rows[1], timeline: b },
      ],
      extra: [],
    });
  });

  it('reports a match with no timeline and a timeline with no match', () => {
    const stray = found(1210, 1225);
    const { pairs, extra } = joinToTruth([found(1100, 1200), stray], rows, 1000);
    expect(pairs[1].timeline).toBeNull();
    expect(extra).toEqual([stray]);
  });

  it('keeps the longer part when a match came out in two', () => {
    const [short, long] = [found(1100, 1120), found(1130, 1200)];
    const { pairs, extra } = joinToTruth([short, long], rows, 1000);
    expect(pairs[0].timeline).toBe(long);
    expect(extra).toEqual([short]);
  });
});

describe('mattSideOf', () => {
  const read = (second: number, left_tag: string | null, right_tag: string | null) => ({
    second,
    left_tag,
    right_tag,
  });

  it('goes with most of the name tags seen during the match', () => {
    const reads = [
      read(95, 'wimwam', 'Shayne'), // the match before
      read(100, 'Shayne', 'wimwam'),
      read(105, 'wimwam', 'wimwam'), // misread
      read(110, 'shayne', 'wim'),
      read(115, 'Wayne', 'wimwam'),
    ];
    expect(mattSideOf(reads, truth(1, 100, 200))).toBe('right');
  });

  it('is unknown without tags or when they are split', () => {
    expect(mattSideOf([read(100, null, null)], truth(1, 100, 200))).toBeNull();
    const split = [read(100, 'wimwam', 'Shayne'), read(105, 'Shayne', 'wimwam')];
    expect(mattSideOf(split, truth(1, 100, 200))).toBeNull();
  });
});

describe('verdictOf', () => {
  const sum = (winner: 0 | 1 | null, stocksLeft: number | null): StockSummary => ({
    stocksLost: null,
    winner,
    stocksLeft,
  });
  const row = truth(1, 0, 10);

  it('is right only when the winner and the stocks both agree', () => {
    expect(verdictOf(sum(0, 2), 'left', row)).toBe('right');
    expect(verdictOf(sum(1, 2), 'right', row)).toBe('right');
  });

  it('is wrong when either contradicts the log', () => {
    expect(verdictOf(sum(1, 2), 'left', row)).toBe('wrong');
    expect(verdictOf(sum(1, null), 'left', row)).toBe('wrong');
    expect(verdictOf(sum(0, 1), 'left', row)).toBe('wrong');
  });

  it('is open when the timeline makes no full claim', () => {
    expect(verdictOf(sum(null, null), 'left', row)).toBe('open');
    expect(verdictOf(sum(0, null), 'left', row)).toBe('open');
    expect(verdictOf(sum(0, 2), null, row)).toBe('open');
    expect(verdictOf(null, 'left', row)).toBe('open');
  });

  it('is not scored when the match was never logged', () => {
    expect(verdictOf(sum(0, 2), 'left', truth(1, 0, 10, false))).toBe('not logged');
  });
});

it('names the session after the recording and its date', () => {
  expect(sessionIdOf('IMG_8721.MOV', '2026-12-23T21:48:30-05:00')).toBe('img8721-20261223');
});
