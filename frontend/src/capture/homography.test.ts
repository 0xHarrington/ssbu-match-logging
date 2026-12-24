import { describe, expect, it } from 'vitest';
import {
  DEFAULT_QUAD,
  isUsableQuad,
  parseQuad,
  project,
  quadWidthPx,
  squareToQuad,
  type Quad,
} from './homography';

// The TV as it appeared in V0's one saved frame (720x1280, phone in portrait).
const JULY_TV: Quad = [
  { x: 158 / 720, y: 425 / 1280 },
  { x: 612 / 720, y: 478 / 1280 },
  { x: 606 / 720, y: 722 / 1280 },
  { x: 152 / 720, y: 722 / 1280 },
];

const UNIT = [
  { x: 0, y: 0 },
  { x: 1, y: 0 },
  { x: 1, y: 1 },
  { x: 0, y: 1 },
];

describe('squareToQuad', () => {
  it.each([
    ['a plain rectangle', DEFAULT_QUAD],
    ['a skewed TV', JULY_TV],
  ])('sends the unit corners to the corners of %s', (_name, quad) => {
    const m = squareToQuad(quad);
    UNIT.forEach((corner, i) => {
      const p = project(m, corner);
      expect(p.x).toBeCloseTo(quad[i].x, 10);
      expect(p.y).toBeCloseTo(quad[i].y, 10);
    });
  });

  it('sends the centre to where the diagonals cross', () => {
    const [a, b, c, d] = JULY_TV;
    const p = project(squareToQuad(JULY_TV), { x: 0.5, y: 0.5 });
    const cross = (u: typeof a, v: typeof a) =>
      (v.x - u.x) * (p.y - u.y) - (v.y - u.y) * (p.x - u.x);
    expect(cross(a, c)).toBeCloseTo(0, 10);
    expect(cross(b, d)).toBeCloseTo(0, 10);
  });
});

describe('isUsableQuad', () => {
  it('accepts real TV shapes', () => {
    expect(isUsableQuad(DEFAULT_QUAD)).toBe(true);
    expect(isUsableQuad(JULY_TV)).toBe(true);
  });

  it('rejects crossed, mirrored and tiny shapes', () => {
    const [a, b, c, d] = DEFAULT_QUAD;
    expect(isUsableQuad([b, a, c, d])).toBe(false);
    expect(isUsableQuad([b, a, d, c])).toBe(false);
    const dot = { x: 0.5, y: 0.5 };
    expect(isUsableQuad([dot, dot, dot, dot])).toBe(false);
  });
});

describe('quadWidthPx', () => {
  it("measures July's TV at about 455 px", () => {
    expect(quadWidthPx(JULY_TV, 720, 1280)).toBeGreaterThan(450);
    expect(quadWidthPx(JULY_TV, 720, 1280)).toBeLessThan(460);
  });
});

describe('parseQuad', () => {
  it('round-trips a saved quad', () => {
    expect(parseQuad(JSON.stringify(JULY_TV))).toEqual(JULY_TV);
  });

  it.each([null, '', 'nope', '[]', '[1,2,3,4]', '[null,null,null,null]', '{"x":1}'])(
    'returns null for %s',
    (raw) => {
      expect(parseQuad(raw)).toBeNull();
    },
  );
});
