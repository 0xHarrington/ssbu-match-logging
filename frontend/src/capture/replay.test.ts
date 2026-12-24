import { describe, expect, it } from 'vitest';
import type { VisionMatchState } from '../types';
import { recordMatch, type SeenMatch } from './matchHistory';
import { formatClock, replayTimes } from './replay';

describe('replayTimes', () => {
  it('covers the recording from zero at a fixed step', () => {
    expect(replayTimes(12, 5)).toEqual([0, 5, 10]);
    expect(replayTimes(10, 5)).toEqual([0, 5]);
  });

  it('is empty when the length is unknown', () => {
    expect(replayTimes(NaN, 5)).toEqual([]);
    expect(replayTimes(Infinity, 5)).toEqual([]);
    expect(replayTimes(0, 5)).toEqual([]);
  });
});

describe('formatClock', () => {
  it.each([
    [0, '0:00'],
    [65.9, '1:05'],
    [3725, '1:02:05'],
  ])('%d s reads %s', (sec, text) => {
    expect(formatClock(sec)).toBe(text);
  });
});

describe('recordMatch', () => {
  const match = (over: Partial<VisionMatchState> = {}): VisionMatchState => ({
    number: 1,
    inMatch: true,
    stage: null,
    stageConfirmed: false,
    stageVotes: {},
    skipped: false,
    ...over,
  });
  const fold = (...steps: [VisionMatchState, number][]) =>
    steps.reduce<readonly SeenMatch[]>((seen, [m, at]) => recordMatch(seen, m, at), []);

  it('ignores readings before the first match', () => {
    expect(fold([match({ number: 0, inMatch: false }), 0])).toEqual([]);
  });

  it('updates one entry per match and stops the clock when play stops', () => {
    const seen = fold(
      [match(), 5],
      [match({ stage: 'Smashville' }), 10],
      [match({ stage: 'Smashville', inMatch: false }), 20],
      [match({ number: 2 }), 60],
    );
    expect(seen.map((m) => [m.number, m.stage, m.firstSeen, m.lastSeen])).toEqual([
      [1, 'Smashville', 5, 10],
      [2, null, 60, 60],
    ]);
  });
});
