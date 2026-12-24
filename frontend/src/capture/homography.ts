// Perspective maths for straightening the TV out of a camera frame.

export interface Point {
  readonly x: number;
  readonly y: number;
}

/** TV corners as fractions of the camera frame, in the order top-left,
 *  top-right, bottom-right, bottom-left. */
export type Quad = readonly [Point, Point, Point, Point];

/** 3x3 matrix, row-major. */
export type Mat3 = readonly [
  number, number, number,
  number, number, number,
  number, number, number,
];

export const DEFAULT_QUAD: Quad = [
  { x: 0.1, y: 0.1 },
  { x: 0.9, y: 0.1 },
  { x: 0.9, y: 0.9 },
  { x: 0.1, y: 0.9 },
];

/** Smallest share of the frame the marked TV may cover. */
const MIN_AREA = 0.02;

/** Matrix taking the unit square (straightened output) to `q` (camera frame).
 *  Closed form from Heckbert, "Fundamentals of Texture Mapping", 1989. */
export function squareToQuad(q: Quad): Mat3 {
  const [p0, p1, p2, p3] = q;
  const dx1 = p1.x - p2.x;
  const dy1 = p1.y - p2.y;
  const dx2 = p3.x - p2.x;
  const dy2 = p3.y - p2.y;
  const sx = p0.x - p1.x + p2.x - p3.x;
  const sy = p0.y - p1.y + p2.y - p3.y;
  const den = dx1 * dy2 - dx2 * dy1;
  const g = (sx * dy2 - dx2 * sy) / den;
  const h = (dx1 * sy - sx * dy1) / den;
  return [
    p1.x - p0.x + g * p1.x, p3.x - p0.x + h * p3.x, p0.x,
    p1.y - p0.y + g * p1.y, p3.y - p0.y + h * p3.y, p0.y,
    g, h, 1,
  ];
}

/** Matrix taking the unit square to a box inside `q`. The box is given as
 *  fractions of the straightened picture. */
export function boxInQuad(
  q: Quad,
  box: { readonly x: number; readonly y: number; readonly w: number; readonly h: number },
): Mat3 {
  const m = squareToQuad(q);
  const { x, y, w, h } = box;
  return [
    m[0] * w, m[1] * h, m[0] * x + m[1] * y + m[2],
    m[3] * w, m[4] * h, m[3] * x + m[4] * y + m[5],
    m[6] * w, m[7] * h, m[6] * x + m[7] * y + m[8],
  ];
}

export function project(m: Mat3, p: Point): Point {
  const w = m[6] * p.x + m[7] * p.y + m[8];
  return {
    x: (m[0] * p.x + m[1] * p.y + m[2]) / w,
    y: (m[3] * p.x + m[4] * p.y + m[5]) / w,
  };
}

/** True when the corners form a convex shape in the expected order and cover
 *  enough of the frame to be a TV. Crossed corners would mirror the picture. */
export function isUsableQuad(q: Quad): boolean {
  let doubleArea = 0;
  for (let i = 0; i < 4; i++) {
    const a = q[i];
    const b = q[(i + 1) % 4];
    const c = q[(i + 2) % 4];
    const turn = (b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x);
    if (turn <= 0) return false;
    doubleArea += a.x * b.y - b.x * a.y;
  }
  return doubleArea / 2 >= MIN_AREA;
}

/** Average length of the TV's top and bottom edges, in camera pixels. */
export function quadWidthPx(q: Quad, frameW: number, frameH: number): number {
  const edge = (a: Point, b: Point) =>
    Math.hypot((b.x - a.x) * frameW, (b.y - a.y) * frameH);
  return (edge(q[0], q[1]) + edge(q[3], q[2])) / 2;
}

/** Reads a saved quad, or null when it is missing or malformed. */
export function parseQuad(raw: string | null): Quad | null {
  if (!raw) return null;
  try {
    const value: unknown = JSON.parse(raw);
    if (!Array.isArray(value) || value.length !== 4) return null;
    const points = value.map((p: unknown): Point | null => {
      if (typeof p !== 'object' || p === null) return null;
      const { x, y } = p as Partial<Point>;
      return typeof x === 'number' && typeof y === 'number' ? { x, y } : null;
    });
    if (points.some((p) => p === null)) return null;
    const quad = points as unknown as Quad;
    return isUsableQuad(quad) ? quad : null;
  } catch {
    return null;
  }
}
