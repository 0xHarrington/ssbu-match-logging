import { describe, expect, it } from 'vitest';
import { leftOut, rateDomain, rateTicks, shownRate, thinLabels } from './scales';
import { rateOf } from './stats';
import { diverging, mix, monthName, signed } from './theme';

describe('rate axes', () => {
  it('holds every range and stays inside 0-100', () => {
    const [lo, hi] = rateDomain([rateOf(1, 30), rateOf(29, 30)]);
    expect(lo).toBe(0);
    expect(hi).toBe(100);
  });

  it('always marks 50 when it is in view', () => {
    expect(rateTicks([34, 71])).toEqual([40, 50, 60, 70]);
    expect(rateTicks([0, 100])).toEqual([0, 25, 50, 75, 100]);
  });
});

describe('shownRate', () => {
  it('stays silent under 25 games', () => {
    expect(shownRate(24, 24)).toBeNull();
    expect(shownRate(10, 25)).toBe('40%');
  });
});

describe('wording', () => {
  it('says what was left out, or nothing', () => {
    expect(leftOut({ count: 0, games: 0 }, 'stage')).toBeNull();
    expect(leftOut({ count: 1, games: 1 }, 'stage')).toBe('Left out: 1 stage with under 25 games (1 game).');
    expect(leftOut({ count: 58, games: 1870 }, 'fighter')).toBe('Left out: 58 fighters with under 25 games (1,870 games).');
  });

  it('uses a true minus and leaves zero unsigned', () => {
    expect([signed(3), signed(-3), signed(0), signed(-0.04, 1)]).toEqual(['+3', '−3', '0', '0.0']);
  });

  it('names months', () => {
    expect([monthName('2025-02'), monthName('2025-02', true)]).toEqual(['Feb', 'Feb ’25']);
  });
});

describe('colour', () => {
  it('mixes and diverges from the middle', () => {
    expect(mix('#000000', '#ffffff', 0.5)).toBe('#808080');
    expect(diverging(100, 10, '#00ff00', '#ff0000')).toBe('#00ff00');
    expect(diverging(-100, 10, '#00ff00', '#ff0000')).toBe('#ff0000');
  });
});

describe('thinLabels', () => {
  it('keeps the first and drops crowded ones', () => {
    expect(thinLabels([{ x: 0 }, { x: 50 }, { x: 60 }, { x: 95 }, { x: 100 }], 40)).toEqual([{ x: 0 }, { x: 60 }, { x: 100 }]);
    expect(thinLabels([{ x: 0 }, { x: 60 }, { x: 110 }], 40, 120)).toEqual([{ x: 0 }, { x: 60 }]);
  });
});
