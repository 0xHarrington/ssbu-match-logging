// Where everything on the damage chart goes, in pixels.
import type { ScaleLinear } from 'd3-scale';
import type { Player } from '../types';
import type { DamagePoint, DamageStory } from './damage';
import { linear, pct } from './theme';

type Pixel = readonly [number, number];
type Path = readonly Pixel[];

export interface Box {
  readonly left: number;
  readonly right: number;
  readonly top: number;
  readonly bottom: number;
}

/** Something to label: a knockout, from above, or a line's end, from the right. */
export interface Mark {
  readonly x: number;
  readonly y: number;
  readonly text: string;
  readonly side: 'above' | 'right';
}

export interface PlacedLabel {
  readonly text: string;
  /** The middle of the text. */
  readonly cx: number;
  readonly cy: number;
}

export interface DamagePlot {
  readonly x: ScaleLinear<number, number>;
  readonly y: ScaleLinear<number, number>;
  readonly percentTicks: readonly number[];
  readonly timeTicks: readonly number[];
  readonly paths: Readonly<Record<Player, Path>>;
  readonly labels: readonly PlacedLabel[];
}

/** Room around the plot: axis labels, a last percent, a label on the top line. */
export const MARGIN = { left: 42, right: 42, top: 22, bottom: 24 } as const;
/** Half the width of the cross on a last knockout. */
export const CROSS = 5;

export const plotHeight = (width: number): number => (width < 480 ? 240 : 330);

/** IBM Plex Mono at 12 px. */
const CHAR_WIDTH = 7.2;
const LABEL_HEIGHT = 13;
const GAP = 8;
const TIME_LABEL_GAP = 44;
const TIME_STEPS = [15, 30, 60, 120, 300, 600];

export const percentTop = (percents: readonly number[]): number =>
  Math.max(100, Math.ceil(Math.max(...percents) / 50) * 50);

const upTo = (end: number, step: number): number[] =>
  Array.from({ length: Math.floor(end / step) + 1 }, (_, i) => i * step);

export const percentTicks = (top: number): number[] => upTo(top, top > 250 ? 100 : 50);

export function timeTicks(seconds: number, width: number): number[] {
  const fits = (step: number) => (step / Math.max(1, seconds)) * width >= TIME_LABEL_GAP;
  return upTo(seconds, TIME_STEPS.find(fits) ?? TIME_STEPS[TIME_STEPS.length - 1]);
}

/** The corners of a stepped line: each percent holds until the next. */
export function polyline(
  steps: readonly DamagePoint[],
  until: number,
  x: (sec: number) => number,
  y: (percent: number) => number,
): Path {
  const corners = steps.flatMap(([sec, percent], i): Pixel[] => {
    const here: Pixel = [x(sec), y(percent)];
    return i === 0 ? [here] : [[x(sec), y(steps[i - 1][1])], here];
  });
  return [...corners, [x(until), y(steps[steps.length - 1][1])]];
}

export const boxOf = ({ text, cx, cy }: PlacedLabel): Box => {
  const half = (text.length * CHAR_WIDTH) / 2;
  return { left: cx - half, right: cx + half, top: cy - LABEL_HEIGHT / 2, bottom: cy + LABEL_HEIGHT / 2 };
};

export const touches = (a: Box, b: Box): boolean =>
  a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;

const boxAround = ([x0, y0]: Pixel, [x1, y1]: Pixel): Box => ({
  left: Math.min(x0, x1) - 1,
  right: Math.max(x0, x1) + 1,
  top: Math.min(y0, y1) - 1,
  bottom: Math.max(y0, y1) + 1,
});

/** Places to try, best first, as steps from the mark to the label's middle. */
function places({ side, text }: Mark): Pixel[] {
  const beside = (text.length * CHAR_WIDTH) / 2 + GAP;
  const above = -(LABEL_HEIGHT / 2 + GAP);
  const nudge = beside - GAP;
  return side === 'right'
    ? [[beside, 0], [beside, -9], [beside, 9], [beside, -LABEL_HEIGHT - 2], [beside, LABEL_HEIGHT + 2], [0, above], [0, -above]]
    : [[0, above], [nudge, above], [-nudge, above], [beside, 0], [0, above - 8], [nudge, above - 8], [-nudge, above - 8], [beside, LABEL_HEIGHT], [0, above - LABEL_HEIGHT - 1], [-beside, above]];
}

/** Drops closer than this can be taken for each other. */
const NEAR = 45;

/** Whether a label for `mark` lies past another drop, and so reads as its label. */
const strays = (cx: number, mark: Mark, marks: readonly Mark[]): boolean =>
  marks.some(({ x, side }) => {
    const away = x - mark.x;
    return side === 'above' && away !== 0 && Math.abs(away) < NEAR && (cx - x) * away >= 0;
  });

const clamp = (v: number, lo: number, hi: number) => Math.min(Math.max(v, lo), hi);

/** Puts each label by its mark and clear of the labels before it. Next in weight
 *  comes not reading as another drop's label, then staying off the lines. */
export function placeLabels(marks: readonly Mark[], paths: readonly Path[], area: Box): PlacedLabel[] {
  const lines = paths.flatMap((path) => path.slice(1).map((corner, i) => boxAround(path[i], corner)));
  return marks.reduce<PlacedLabel[]>((placed, mark) => {
    const half = (mark.text.length * CHAR_WIDTH) / 2;
    const options = places(mark).map(([dx, dy], rank) => {
      const label: PlacedLabel = {
        text: mark.text,
        cx: clamp(mark.x + dx, area.left + half, area.right - half),
        cy: clamp(mark.y + dy, area.top + LABEL_HEIGHT / 2, area.bottom - LABEL_HEIGHT / 2),
      };
      const box = boxOf(label);
      const hitLabels = placed.filter((other) => touches(box, boxOf(other))).length;
      const hitsLine = lines.some((line) => touches(box, line));
      const cost = hitLabels * 1000 + (strays(label.cx, mark, marks) ? 300 : 0) + (hitsLine ? 100 : 0) + rank;
      return { label, cost };
    });
    const best = options.reduce((a, b) => (b.cost < a.cost ? b : a));
    return [...placed, best.label];
  }, []);
}

const PLAYERS: readonly Player[] = ['Matt', 'Shayne'];

export function damagePlot(story: DamageStory, width: number): DamagePlot {
  const height = plotHeight(width);
  const [x0, x1] = [MARGIN.left, width - MARGIN.right];
  const lines = PLAYERS.map((player) => story.lines[player]);
  const top = percentTop(lines.flatMap(({ steps }) => steps.map(([, percent]) => percent)));
  const x = linear([0, Math.max(1, story.seconds)], [x0, x1]);
  const y = linear([0, top], [height - MARGIN.bottom, MARGIN.top]);

  const [matt, shayne] = lines.map(({ steps, end }) => polyline(steps, end[0], x, y));
  const markAt = ([sec, percent]: DamagePoint, side: Mark['side']): Mark => ({
    x: x(sec), y: y(percent), text: pct(percent), side,
  });
  const crosses = lines
    .filter(({ out }) => out)
    .map(({ end }): Path => [
      [x(end[0]) - CROSS, y(end[1]) - CROSS],
      [x(end[0]) + CROSS, y(end[1]) + CROSS],
    ]);
  // Line ends first, as the right edge leaves them the fewest places.
  const marks = [
    ...lines.filter(({ out }) => !out).map(({ end }) => markAt(end, 'right')),
    ...lines.flatMap(({ lost }) => lost.map((point) => markAt(point, 'above'))),
  ];
  const area = { left: x0, right: width, top: 0, bottom: height - MARGIN.bottom };
  return {
    x,
    y,
    percentTicks: percentTicks(top),
    timeTicks: timeTicks(story.seconds, x1 - x0),
    paths: { Matt: matt, Shayne: shayne },
    labels: placeLabels(marks, [matt, shayne, ...crosses], area),
  };
}
