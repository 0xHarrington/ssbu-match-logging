import { describe, expect, it, vi } from 'vitest';
import { blur, PATCHES } from './fixtures/meterPatches';
import { cut, sight, wideBox } from './meterLock';
import { PercentMonitor, type FrameSource } from './percentMonitor';
import type { GreyImage, MeterRead } from './percentReader';

const BLANK = PATCHES[8].image;
const STEP = 0.1;

/** Shows the same patch where each player's meter should be. */
function screen(image: GreyImage, dx = 0, dy = 0): FrameSource {
  return {
    redBoxes: (boxes, width, height) =>
      boxes.map((box, i) => {
        const origin = wideBox(i as 0 | 1);
        const place = { ...box, x: box.x - origin.x - dx, y: box.y - origin.y - dy };
        return cut(image, place, width, height);
      }),
  };
}

function show(
  monitor: PercentMonitor,
  image: GreyImage,
  from: number,
  seconds: number,
  [dx, dy] = [0, 0],
): number {
  const source = screen(image, dx, dy);
  const reads = Math.round(seconds / STEP);
  for (let i = 0; i < reads; i++) monitor.sample(source, from + i * STEP);
  return from + seconds;
}

describe('PercentMonitor', () => {
  it('finds misplaced meters before trusting any read', () => {
    const monitor = new PercentMonitor();
    const first = monitor.sample(screen(PATCHES[0].image), 0);
    expect(first.found).toEqual([false, false]);
    expect(first.percents).toEqual([null, null]);
    show(monitor, PATCHES[0].image, STEP, 3);
    expect(monitor.status.found).toEqual([true, true]);
    expect(monitor.status.percents).toEqual([49.2, 49.2]);
  });

  it('builds a timeline and closes it after the meters go', () => {
    const monitor = new PercentMonitor();
    let t = show(monitor, PATCHES[0].image, 0, 4);
    t = show(monitor, PATCHES[1].image, t, 1);
    expect(monitor.status.current?.sides[0].points.map(([, p]) => p)).toEqual([49.2, 59.5]);
    show(monitor, BLANK, t, 6);
    expect(monitor.status.current).toBeNull();
    expect(monitor.status.finished).toHaveLength(1);
  });

  it('holds reads back while the picture is out of focus', () => {
    const monitor = new PercentMonitor();
    const t = show(monitor, PATCHES[0].image, 0, 3);
    show(monitor, blur(PATCHES[0].image, 2), t, 5);
    expect(monitor.status.blurry).toBe(true);
    expect(monitor.status.percents).toEqual([null, null]);
  });

  it.each([
    [3, 0],
    [-2, 2],
    [8, -4],
  ])('finds the meters again after a nudge of %i, %i pixels', (dx, dy) => {
    const monitor = new PercentMonitor();
    const t = show(monitor, PATCHES[0].image, 0, 6);
    show(monitor, PATCHES[1].image, t, 12, [dx, dy]);
    expect(monitor.status).toMatchObject({ blurry: false, percents: [59.5, 59.5] });
    expect(monitor.status.finished).toHaveLength(0);
    const points = monitor.status.current?.sides[0].points.map(([, p]) => p);
    expect(points).toEqual([49.2, 59.5]);
  });

  it('keeps the match going when the corners are moved', () => {
    const monitor = new PercentMonitor();
    const t = show(monitor, PATCHES[0].image, 0, 4);
    monitor.refind();
    expect(monitor.status.found).toEqual([false, false]);
    show(monitor, PATCHES[1].image, t, 5);
    expect(monitor.status.finished).toHaveLength(0);
    expect(monitor.status.current?.sides[0].points.map(([, p]) => p)).toEqual([49.2, 59.5]);
  });

  it('says the meters are lost once they are gone, and searches at a steady pace', () => {
    const look = vi.fn(sight);
    const monitor = new PercentMonitor(undefined, look);
    let t = show(monitor, PATCHES[0].image, 0, 4);
    const before = look.mock.calls.length;
    t = show(monitor, BLANK, t, 2.5);
    expect(monitor.status.found).toEqual([true, true]);
    expect(look).toHaveBeenCalledTimes(before);
    show(monitor, BLANK, t, 3.5);
    expect(monitor.status.found).toEqual([false, false]);
    const searches = (look.mock.calls.length - before) / 2;
    expect(searches).toBeGreaterThanOrEqual(7);
    expect(searches).toBeLessThanOrEqual(11);
  });

  it('closes an open match when monitoring stops', () => {
    const monitor = new PercentMonitor();
    show(monitor, PATCHES[0].image, 0, 4);
    expect(monitor.stop().finished).toHaveLength(1);
    expect(monitor.stop().finished).toHaveLength(1);
  });
});

describe('soft reads', () => {
  /** A monitor that has found its meters and then reads whatever it is told. */
  function scripted() {
    let script: readonly MeterRead[] | null = null;
    let turn = 0;
    const monitor = new PercentMonitor(() => script?.[turn++ % 2] ?? SHARP);
    const start = show(monitor, PATCHES[0].image, 0, 4);
    const play = (from: number, seconds: number, left: MeterRead, right: MeterRead) => {
      script = [left, right];
      turn = 0;
      const image = left.sharpness > 0 ? PATCHES[0].image : BLANK;
      return show(monitor, image, from, seconds);
    };
    return { monitor, start, play };
  }
  const SHARP: MeterRead = { percent: 0, sharpness: 0.96 };
  const NOTHING: MeterRead = { percent: null, sharpness: 0 };
  const read = (percent: number, sharpness: number): MeterRead => ({ percent, sharpness });
  const lastPercent = (monitor: PercentMonitor, side: 0 | 1) =>
    monitor.status.current?.sides[side].points.slice(-1)[0]?.[1];

  it('trusts a soft meter while the other one is sharp', () => {
    const { monitor, start, play } = scripted();
    play(start, 4, read(30, 0.8), read(20, 0.96));
    expect(monitor.status.blurry).toBe(false);
    expect(lastPercent(monitor, 0)).toBe(30);
  });

  it('holds both back when both turn soft, from the first read on', () => {
    const { monitor, start, play } = scripted();
    play(start, 4, read(30, 0.8), read(20, 0.8));
    expect(monitor.status.blurry).toBe(true);
    expect(monitor.status.current?.sides.map((s) => s.points.length)).toEqual([1, 1]);
  });

  it('does not end a match, or doubt it, while both are soft', () => {
    const { monitor, start, play } = scripted();
    const t = play(start, 9, read(30, 0.8), read(20, 0.8));
    play(t, 3, read(35, 0.96), read(25, 0.96));
    expect(monitor.status.finished).toHaveLength(0);
    expect(monitor.status.current?.interrupted).toBe(false);
    expect(lastPercent(monitor, 0)).toBe(35);
  });

  it('still sees the winner when the picture dims after the last stock', () => {
    const { monitor, start, play } = scripted();
    let t = play(start, 2, NOTHING, NOTHING);
    t = play(t, 3.5, NOTHING, read(8.8, 0.8));
    play(t, 6, NOTHING, NOTHING);
    const [match] = monitor.status.finished;
    expect(match.endSeen).toBe(true);
    expect(match.sides[1].lastSeenAt - match.sides[0].lastSeenAt).toBeGreaterThan(4);
  });
});
