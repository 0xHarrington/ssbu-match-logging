import { describe, expect, it } from 'vitest';
import type { LinkedPercents } from '../types';
import { damageStory } from './damage';
import {
  CLOCK,
  MARGIN,
  boxOf,
  clockWidth,
  damagePlot,
  labelParts,
  percentTicks,
  percentTop,
  placeLabels,
  plotHeight,
  polyline,
  timeTicks,
  touches,
  type Mark,
} from './damageLayout';
import fixture from './fixtures/timelines.json';

const { finished, bothOut } = fixture as unknown as Record<'finished' | 'bothOut', LinkedPercents['timeline']>;
const storyOf = (timeline: LinkedPercents['timeline']) =>
  damageStory({ matchId: 'm', mattSide: 'right', sidesSure: true, timeline });

const AREA = { left: 40, right: 300, top: 0, bottom: 200 };
const mark = (x: number, y: number, side: Mark['side'] = 'above', text = '100%'): Mark => ({ player: 'Matt', x, y, side, text });

describe('axes', () => {
  it('ends the percent axis on the highest read, and no lower than 100', () => {
    expect(percentTop([12.5])).toBe(100);
    expect(percentTop([100])).toBe(100);
    expect(percentTop([146, 177.6])).toBe(177.6);
  });

  it('spreads percent ticks out once there are too many', () => {
    expect(percentTicks(150)).toEqual([0, 50, 100, 150]);
    expect(percentTicks(177.6)).toEqual([0, 50, 100, 150]);
    expect(percentTicks(400)).toEqual([0, 100, 200, 300, 400]);
    expect(percentTicks(450)).toEqual([0, 100, 200, 300, 400]);
  });

  it('puts time ticks on round times that fit the width', () => {
    expect(timeTicks(131, 640)).toEqual([0, 15, 30, 45, 60, 75, 90, 105, 120]);
    expect(timeTicks(131, 250)).toEqual([0, 30, 60, 90, 120]);
    expect(timeTicks(230, 190)).toEqual([0, 60, 120, 180]);
    expect(timeTicks(230, 150)).toEqual([0, 120]);
    expect(timeTicks(0, 250)).toEqual([0]);
  });
});

describe('plotHeight', () => {
  it('goes by the width when the screen is tall enough', () => {
    expect(plotHeight(296, 844)).toBe(250);
    expect(plotHeight(226, 700)).toBe(250);
    expect(plotHeight(776, 900)).toBe(330);
  });

  it('fits the plot and the panels under it in the modal of a phone on its side', () => {
    // Measured in Chrome at 844 by 390: the modal, less its borders, and what is
    // in it besides the plot. A note above the plot takes a line of its own.
    const [modal, header, padding, panels, note] = [349, 83, 8, 12 + 52, 31];
    const used = (notes: number) => header + padding + notes * note + plotHeight(752, 390, notes) + panels;
    expect(used(0)).toBeLessThanOrEqual(modal);
    expect(used(1)).toBeLessThanOrEqual(modal);
    expect(plotHeight(752, 390)).toBeGreaterThan(180);
  });

  it('stops shrinking while there is still a plot to read', () => {
    expect(plotHeight(476, 200)).toBe(150);
    expect(plotHeight(476, 0)).toBe(150);
  });
});

describe('polyline', () => {
  const x = (sec: number) => sec * 10;
  const y = (percent: number) => 100 - percent;

  it('holds each percent until the next one', () => {
    expect(polyline([[0, 0], [2, 10]], 5, x, y)).toEqual([[0, 100], [20, 100], [20, 90], [50, 90]]);
  });

  it('starts where reading began', () => {
    expect(polyline([[1, 48]], 3, x, y)).toEqual([[10, 52], [30, 52]]);
  });
});

describe('placeLabels', () => {
  it('centres a number on its mark, with no dot while it sits right by it', () => {
    const [label] = placeLabels([mark(150, 100)], [], AREA);
    const { left, right } = boxOf(label);
    expect([label.player, label.dotted]).toEqual(['Matt', false]);
    expect((left + right) / 2).toBe(150);
    expect(labelParts(label)).toEqual({ dot: null, text: left });
  });

  it('gives a number that had to move off its mark a dot, and room for it', () => {
    // Nothing free above, so it goes beside.
    const above: Array<[number, number]> = [[40, 82], [300, 82]];
    const [label] = placeLabels([mark(150, 100)], [above], AREA);
    const { left, right } = boxOf(label);
    const { dot, text } = labelParts(label);
    expect(label.dotted).toBe(true);
    // A 6 px dot and its ring, a gap, then the figures.
    expect(dot !== null && dot - 3).toBeGreaterThan(left);
    expect(dot !== null && text - dot).toBeGreaterThan(3);
    const [plain] = placeLabels([mark(150, 100)], [], AREA);
    const wide = boxOf(plain).right - boxOf(plain).left;
    expect(right - text).toBeCloseTo(wide, 5);
  });

  it('puts a lone label above its knockout, or right of a line end', () => {
    const [above, right] = placeLabels([mark(150, 100), mark(250, 150, 'right')], [], AREA);
    expect(above.cx).toBe(150);
    expect(above.cy).toBeLessThan(100);
    expect(right.cx).toBeGreaterThan(250);
    expect(right.cy).toBe(150);
  });

  it('keeps labels of near-equal knockouts apart', () => {
    const [a, b] = placeLabels([mark(150, 100), mark(152, 98)], [], AREA);
    expect(touches(boxOf(a), boxOf(b))).toBe(false);
  });

  it('never puts a label on the far side of the next drop, where it reads as that one’s', () => {
    // Drops 5 px apart, as in match 27 on a phone, labelled in either order.
    const [left, right] = [mark(150, 100), mark(155, 103)];
    const [first, second] = placeLabels([right, left], [], AREA);
    expect(second.cx).toBeLessThan(155);
    expect(first.cx).toBeGreaterThan(150);
    const [a, b] = placeLabels([left, right], [], AREA);
    expect(a.cx).toBeLessThan(155);
    expect(b.cx).toBeGreaterThan(150);
    expect(touches(boxOf(first), boxOf(second)) || touches(boxOf(a), boxOf(b))).toBe(false);
  });

  it('keeps the labels of two lines that end together on the axis apart', () => {
    const [a, b] = placeLabels([mark(200, 200, 'right', '0%'), mark(200, 200, 'right', '0%')], [], AREA);
    expect(touches(boxOf(a), boxOf(b))).toBe(false);
  });

  it('stays inside the picture', () => {
    for (const m of [mark(40, 0), mark(299, 5), mark(299, 199, 'right')]) {
      const box = boxOf(placeLabels([m], [], AREA)[0]);
      expect(box.left).toBeGreaterThanOrEqual(AREA.left);
      expect(box.right).toBeLessThanOrEqual(AREA.right);
      expect(box.top).toBeGreaterThanOrEqual(AREA.top);
      expect(box.bottom).toBeLessThanOrEqual(AREA.bottom);
    }
  });

  it('moves off a line when there is a free place', () => {
    const line: Array<[number, number]> = [[40, 90], [150, 90], [150, 10]];
    const [placed] = placeLabels([mark(152, 100)], [line], AREA);
    const box = boxOf(placed);
    const onLine =
      (box.top <= 90 && box.bottom >= 90 && box.left <= 150) || (box.left <= 150 && box.right >= 150 && box.top <= 90);
    expect(onLine).toBe(false);
  });
});

describe('placeLabels among crosses', () => {
  const crossAt = (x: number, y: number) => ({ left: x - 4.5, right: x + 4.5, top: y - 4.5, bottom: y + 4.5 });

  it('would sooner lie on a line than on another stock’s cross', () => {
    // Lines everywhere, so no place is free, and a cross above and right of the mark.
    const cross = crossAt(162, 84);
    const lines = Array.from({ length: 20 }, (_, i): Array<[number, number]> => [[0, i * 10], [300, i * 10]]);
    const [without] = placeLabels([mark(150, 100)], lines, AREA);
    expect(touches(boxOf(without), cross)).toBe(true);
    const [label] = placeLabels([mark(150, 100)], lines, AREA, [cross]);
    expect(touches(boxOf(label), cross)).toBe(false);
  });
});

describe('damagePlot', () => {
  it.each([[226, 250], [296, 250], [476, 150], [640, 330], [776, 330], [752, 190]])('keeps every label of real matches apart at %d by %d px', (width, height) => {
    for (const timeline of [finished, bothOut]) {
      const { labels } = damagePlot(storyOf(timeline), width, height);
      const boxes = labels.map(boxOf);
      boxes.forEach((box, i) => {
        expect(boxes.slice(i + 1).filter((other) => touches(box, other))).toEqual([]);
        expect(box.right).toBeLessThanOrEqual(width);
        // The time over the cursor has the top to itself.
        expect(box.top).toBeGreaterThanOrEqual(CLOCK.height);
      });
    }
  });

  it('labels every lost stock and the last percent of a player still in', () => {
    const { labels } = damagePlot(storyOf(finished), 640);
    expect(labels.map((l) => l.text).sort()).toEqual(['102%', '146%', '178%', '73%', '77%', '99%']);
  });

  it('has room for the time over the cursor at both ends of the plot', () => {
    expect(MARGIN.left).toBeGreaterThanOrEqual(clockWidth('0:00') / 2);
    expect(MARGIN.right).toBeGreaterThanOrEqual(clockWidth('10:00') / 2);
  });

  it('marks every lost stock where its line drops, and the end of a line still in', () => {
    const { ends } = damagePlot(storyOf(finished), 640);
    expect(ends.Matt.map(({ lost }) => lost)).toEqual([true, true, true]);
    expect(ends.Shayne.map(({ lost }) => lost)).toEqual([true, true, false]);
    const { paths } = damagePlot(storyOf(finished), 640);
    ends.Shayne.forEach(({ at }, i) => {
      const path = paths.Shayne[i];
      expect(path[path.length - 1]).toEqual(at);
    });
  });

  it('says whose each label is', () => {
    const { labels } = damagePlot(storyOf(finished), 640);
    const of = (player: string) => labels.filter((l) => l.player === player).map((l) => l.text).sort();
    expect(of('Matt')).toEqual(['146%', '73%', '99%']);
    expect(of('Shayne')).toEqual(['102%', '178%', '77%']);
  });

  it('leaves a last percent its place right of the line', () => {
    const story = storyOf({ ...finished, endSeen: false });
    const { labels, paths } = damagePlot(story, 226);
    const last = paths.Shayne[paths.Shayne.length - 1];
    const [endX, endY] = last[last.length - 1];
    const label = labels.find((l) => l.text === '77%');
    expect(label?.cy).toBe(endY);
    expect(label && boxOf(label).left).toBeGreaterThanOrEqual(endX + 5);
  });
});
