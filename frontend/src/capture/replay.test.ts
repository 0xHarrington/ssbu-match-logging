import { describe, expect, it } from 'vitest';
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
