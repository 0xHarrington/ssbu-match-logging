import { describe, expect, it } from 'vitest';
import { blur, PATCHES } from './fixtures/meterPatches';
import { cut, wideBox } from './meterLock';
import { PercentMonitor, type FrameSource } from './percentMonitor';
import type { GreyImage } from './percentReader';

const BLANK = PATCHES[8].image;
const STEP = 0.1;

/** Shows the same patch where each player's meter should be. */
function screen(image: GreyImage): FrameSource {
  return {
    redBoxes: (boxes, width, height) =>
      boxes.map((box, i) => {
        const origin = wideBox(i as 0 | 1);
        const place = { ...box, x: box.x - origin.x, y: box.y - origin.y };
        return cut(image, place, width, height);
      }),
  };
}

function show(monitor: PercentMonitor, image: GreyImage, from: number, seconds: number): number {
  const source = screen(image);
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

  it('closes an open match when monitoring stops', () => {
    const monitor = new PercentMonitor();
    show(monitor, PATCHES[0].image, 0, 4);
    expect(monitor.stop().finished).toHaveLength(1);
    expect(monitor.stop().finished).toHaveLength(1);
  });
});
