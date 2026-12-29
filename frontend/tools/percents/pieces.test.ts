import { describe, expect, it } from 'vitest';
import { planPieces, WARM_UP_SEC, type Span } from './pieces';

/** Matches of `length` seconds, 40 s apart. */
const night = (count: number, length = 120): Span[] =>
  Array.from({ length: count }, (_, i) => {
    const startS = i * (length + 40);
    return { startS, endS: startS + length };
  });

describe('planPieces', () => {
  it('gives every moment to exactly one piece', () => {
    const matches = night(12);
    const pieces = planPieces(matches, 1920, 4);
    expect(pieces).toHaveLength(4);
    expect(pieces[0].ownFromS).toBe(0);
    expect(pieces[3].ownToS).toBe(1920);
    pieces.slice(1).forEach((p, i) => expect(p.ownFromS).toBe(pieces[i].ownToS));
  });

  it('cuts only in gaps, never inside a match', () => {
    const matches = night(12);
    for (const { ownFromS } of planPieces(matches, 1920, 5).slice(1)) {
      expect(matches.some((m) => ownFromS >= m.startS && ownFromS <= m.endS)).toBe(false);
    }
  });

  it('warms up on the end of the match before the cut', () => {
    const matches = night(4);
    const [first, second] = planPieces(matches, 640, 2);
    expect(first.fromS).toBe(0);
    expect(second.fromS).toBe(matches[1].endS - WARM_UP_SEC);
    expect(second.ownFromS).toBe(matches[1].endS + 20);
  });

  it('reads on to the next match, so a late flash still joins the last one', () => {
    const matches = night(4);
    const [first, second] = planPieces(matches, 640, 2);
    expect(first.toS).toBe(matches[2].startS);
    expect(second.toS).toBe(640);
  });

  it('does not cut after a match too short to warm up on', () => {
    const matches = [
      { startS: 0, endS: 200 },
      { startS: 240, endS: 254 },
      { startS: 300, endS: 500 },
    ];
    expect(planPieces(matches, 500, 3).map((p) => p.ownFromS)).toEqual([0, 220]);
  });

  it('makes no more pieces than there are matches', () => {
    expect(planPieces(night(2), 320, 8)).toHaveLength(2);
    expect(planPieces([], 100, 8)).toEqual([{ fromS: 0, toS: 100, ownFromS: 0, ownToS: 100 }]);
  });
});
