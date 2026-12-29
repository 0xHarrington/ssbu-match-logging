import { describe, expect, it } from 'vitest';
import { PATCHES } from '../../src/capture/fixtures/meterPatches';
import { wideBox, WIDE_HEIGHT, WIDE_WIDTH } from '../../src/capture/meterLock';
import { PieceReader } from './reader';
import { cutRed, redLevel, stripFor, type Strip } from './strip';

const VIDEO = { width: 1280, height: 720 };
/** The TV fills the video, so picture and video pixels are the same. */
const QUAD = [[0, 0], [1280, 0], [1280, 720], [0, 720]] as const;

/** Grey HDR signal that comes out as each red level. */
const SIGNALS = Array.from({ length: 256 }, () => 0);
for (let s = 65535; s >= 0; s -= 16) SIGNALS[Math.round(redLevel(s, s, s))] = s;

/** A strip with the same meter patch on both sides, or an empty one. */
function stripWith(patch: (typeof PATCHES)[number] | null): Strip {
  const layout = stripFor(QUAD, VIDEO);
  const data = new Uint16Array(layout.width * layout.height * 3);
  for (const side of patch ? ([0, 1] as const) : []) {
    const { x, y } = wideBox(side);
    patch!.image.data.forEach((level, p) => {
      const column = x + (p % WIDE_WIDTH);
      const row = y - layout.top + Math.floor(p / WIDE_WIDTH);
      data.fill(SIGNALS[level], (row * layout.width + column) * 3, (row * layout.width + column) * 3 + 3);
    });
  }
  return { ...layout, data };
}

describe('redLevel', () => {
  it('goes from black to white and stops there', () => {
    expect(redLevel(0, 0, 0)).toBe(0);
    const white = 0.9 * 65535;
    expect(redLevel(white, white, white)).toBeCloseTo(255, 0);
    expect(redLevel(65535, 65535, 65535)).toBe(255);
  });

  it('turns red as bright as white, and blue dark', () => {
    expect(redLevel(0.9 * 65535, 0.3 * 65535, 0.2 * 65535)).toBeGreaterThan(200);
    expect(redLevel(0, 0, 0.9 * 65535)).toBe(0);
  });
});

describe('cutRed', () => {
  it('cuts the box it is asked for', () => {
    const patch = PATCHES[0];
    const cut = cutRed(stripWith(patch), QUAD, wideBox(1), WIDE_WIDTH, WIDE_HEIGHT);
    const worst = Math.max(...cut.data.map((v, p) => Math.abs(v - patch.image.data[p])));
    expect(worst).toBeLessThanOrEqual(3);
  });
});

describe('PieceReader', () => {
  const patch = PATCHES[0];

  it('reads the meters with the shipped monitor and keeps every read', () => {
    const reader = new PieceReader(QUAD, 1000, { ownFromS: 1, ownToS: 3 });
    const strip = stripWith(patch);
    for (let i = 0; i < 40; i++) reader.take(strip, i / 10);
    const { reads } = reader.finish();
    expect(reads).toHaveLength(20);
    expect(reads[0].t).toBe(1);
    expect(reads[19]).toMatchObject({
      t: 2.9,
      percents: [patch.percent, patch.percent],
      shows: [true, true],
    });
  });

  it('hands over only matches that began in its own stretch', () => {
    const strip = stripWith(patch);
    const run = (ownFromS: number) => {
      const reader = new PieceReader(QUAD, 1000, { ownFromS, ownToS: 9 });
      for (let i = 0; i < 40; i++) reader.take(strip, i / 10);
      return reader.finish().matches;
    };
    expect(run(0)).toHaveLength(1);
    expect(run(0)[0].startedAt).toBeGreaterThan(1000);
    expect(run(3.5)).toHaveLength(0);
  });

  it('records blank meters as not showing', () => {
    const reader = new PieceReader(QUAD, 1000, { ownFromS: 0, ownToS: 1 });
    reader.take(stripWith(null), 0);
    expect(reader.finish().reads).toEqual([
      { t: 0, percents: [null, null], shows: [false, false], sharpness: [null, null], trusted: [null, null] },
    ]);
  });
});
