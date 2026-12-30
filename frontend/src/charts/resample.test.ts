import { describe, expect, it } from 'vitest';
import { drawValues, inUnits, judge, lowReadAllowance, median, medianByMatch, mulberry32, quantile, rangeOf, tenths, type RawGap } from './resample';

describe('whole tenths', () => {
  it('go in and out with one decimal, halves away from zero', () => {
    expect(tenths(1798080653.6 - 1798080646)).toBe(76);
    expect([1256, 1256.5, -54.5, 0].map(inUnits)).toEqual([125.6, 125.7, -5.5, 0]);
    expect(Object.is(inUnits(-0.2), 0)).toBe(true);
  });
});

describe('median and quantile', () => {
  it('take the middle, or halfway between the middle two', () => {
    expect([median([3, 1, 2]), median([4, 1, 3, 2]), median([])]).toEqual([2, 2.5, null]);
  });

  it('interpolate at (n - 1) * q', () => {
    expect([quantile([10, 20, 30, 40], 0.25), quantile([10, 20, 30, 40], 0.75)]).toEqual([17.5, 32.5]);
    expect([quantile([7], 0.75), quantile([], 0.5)]).toEqual([7, null]);
  });

  it('leave their input in its order', () => {
    const values = Object.freeze([3, 1, 2]);
    expect(median(values)).toBe(2);
    expect(quantile(values, 0)).toBe(1);
  });
});

describe('the draws', () => {
  it('come from a fixed stream', () => {
    const rand = mulberry32(20261223);
    expect([rand(), rand(), rand()]).toEqual([0.07066785753704607, 0.9381234010215849, 0.030232601333409548]);
  });

  it('draw as many matches as there are, with replacement', () => {
    const sizes = drawValues(5, 1, (drawn) => drawn.reduce((sum, times) => sum + times, 0));
    expect(sizes).toHaveLength(10_000);
    expect(new Set(sizes)).toEqual(new Set([5]));
    const same = drawValues(5, 1, (drawn) => drawn[0]);
    expect(Math.max(...same.map(Number))).toBeGreaterThan(1);
    expect(drawValues(5, 1, (drawn) => drawn[0])).toEqual(same);
  });

  it('give the same median as writing the drawn stocks out', () => {
    const stocks = [[5, 900, 31], [], [700, 2], [44]];
    const middle = medianByMatch(stocks);
    const wide = (drawn: Uint16Array) => stocks.flatMap((list, i) => Array.from({ length: drawn[i] }, () => list).flat());
    const pairs = drawValues(4, 9, (drawn) => {
      expect(middle(drawn)).toBe(median(wide(drawn)));
      return 0;
    });
    expect(pairs).toHaveLength(10_000);
    expect(middle(Uint16Array.of(0, 4, 0, 0))).toBeNull();
  });
});

describe('rangeOf', () => {
  it('runs from element ⌊0.025 N⌋ to element ⌈0.975 N⌉ - 1', () => {
    const values = Array.from({ length: 10_000 }, (_, i) => 9_999 - i);
    expect(rangeOf(values)).toEqual({ lo: 250, hi: 9_749 });
  });

  it('counts only the draws that gave a value', () => {
    expect(rangeOf([null, 3, null, 1, 2])).toEqual({ lo: 1, hi: 3 });
    expect(rangeOf([null, null])).toBeNull();
  });
});

describe('lowReadAllowance', () => {
  it('raises one read in six by 19.6 where it moves the median the most', () => {
    // 4 of 20: enough to lift both middle reads of an even row by the full miss.
    expect(lowReadAllowance(Array.from({ length: 20 }, () => 1000))).toBe(0);
    expect(lowReadAllowance([...Array(9).fill(0), 500, 500, ...Array(9).fill(5000)])).toBe(196);
  });

  it('is nothing for no reads', () => {
    expect(lowReadAllowance([])).toBe(0);
  });
});

describe('judge', () => {
  const gap = (lo: number, hi: number, allowance = 0): RawGap => ({ value: (lo + hi) / 2, lo, hi, allowance });

  it('calls a gap clear when its range stays past zero by more than the allowance', () => {
    expect(judge([1, 2], () => gap(10, 30)).clear).toBe(true);
    expect(judge([1, 2], () => gap(-30, -10)).clear).toBe(true);
    expect(judge([1, 2], () => gap(-1, 30)).clear).toBe(false);
    expect(judge([1, 2], () => gap(10, 30, 10)).clear).toBe(false);
    expect(judge([1, 2], () => gap(-30, -10, 10)).clear).toBe(false);
    expect(judge([1, 2], () => gap(10, 30, 9)).clear).toBe(true);
  });

  it('does not call it clear when it rests on one match', () => {
    const restsOn = (match: number) => (kept: readonly number[]) => (kept.includes(match) ? gap(10, 30) : gap(-5, 30));
    expect(judge([1, 2, 3], restsOn(3)).clear).toBe(false);
    expect(judge([1, 2, 3], (kept) => (kept.length === 3 ? gap(10, 30) : null)).clear).toBe(false);
  });

  it('gives the gap in units', () => {
    expect(judge([1], () => gap(105, 301, 196))).toEqual({ value: 20.3, lo: 10.5, hi: 30.1, allowance: 19.6, clear: false });
  });
});
