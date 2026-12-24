import { describe, expect, it } from 'vitest';
import { blur, PATCHES } from './fixtures/meterPatches';
import { cut, settle, sight, wideBox, type Sighting } from './meterLock';
import { CROP_HEIGHT, CROP_WIDTH, readMeter, type GreyImage } from './percentReader';

const readable = PATCHES.filter((p) => p.percent !== null);
const unreadable = PATCHES.filter((p) => p.percent === null);
const sightings = readable
  .map((p) => sight(p.image))
  .filter((s): s is Sighting => s !== null);
const box = settle(sightings, 0);

/** The meter crop once the box has been found. */
function crop(image: GreyImage): GreyImage {
  const { x, y } = wideBox(0);
  return cut(image, { ...box!, x: box!.x - x, y: box!.y - y }, CROP_WIDTH, CROP_HEIGHT);
}

describe('finding the meter', () => {
  it('sees it in every readable frame and settles on one place', () => {
    expect(sightings).toHaveLength(readable.length);
    expect(box).not.toBeNull();
    expect(Math.abs(box!.scale - 1)).toBeLessThan(0.05);
  });

  it('needs several sightings', () => {
    expect(settle(sightings.slice(0, 5), 0)).toBeNull();
  });

  it('does not settle when sightings disagree', () => {
    const scattered = sightings.map((s, i) => ({ ...s, box: { ...s.box, x: i * 6 } }));
    expect(settle(scattered, 0)).toBeNull();
  });

  it('sees nothing in a flat picture', () => {
    expect(sight({ ...PATCHES[0].image, data: new Uint8Array(198 * 132).fill(90) })).toBeNull();
  });
});

describe('readMeter', () => {
  it.each(readable)('reads $percent', ({ image, percent }) => {
    expect(readMeter(crop(image)).percent).toBe(percent);
  });

  it.each(unreadable)('reads nothing from a blank or covered meter', ({ image }) => {
    expect(readMeter(crop(image)).percent).toBeNull();
  });

  it.each([
    [0, 1],
    [2, 3],
    [4, 5],
  ])('gives no number while one percent fades into the next (%i, %i)', (a, b) => {
    const [from, to] = [crop(readable[a].image), crop(readable[b].image)];
    const reads = Array.from({ length: 101 }, (_, i) => {
      const data = from.data.map((v, p) => v + ((to.data[p] - v) * i) / 100);
      return readMeter({ ...from, data }).percent;
    });
    const known = [readable[a].percent, readable[b].percent, null];
    expect(reads.filter((percent) => !known.includes(percent))).toEqual([]);
    expect(reads.filter((percent) => percent === null).length).toBeGreaterThan(5);
  });

  it('does not depend on brightness or contrast', () => {
    const { image, percent } = readable[0];
    const dull = { ...image, data: image.data.map((v) => 60 + v * 0.4) };
    expect(readMeter(crop(dull)).percent).toBe(percent);
  });

  it('scores a soft picture lower, and an empty one zero', () => {
    const sharp = readMeter(crop(readable[0].image)).sharpness;
    const soft = readMeter(crop(blur(readable[0].image, 1))).sharpness;
    expect(sharp).toBeGreaterThan(0.9);
    expect(soft).toBeLessThan(sharp - 0.02);
    const empty = new Uint8Array(CROP_WIDTH * CROP_HEIGHT);
    expect(readMeter({ data: empty, width: CROP_WIDTH, height: CROP_HEIGHT }).sharpness).toBe(0);
  });
});
