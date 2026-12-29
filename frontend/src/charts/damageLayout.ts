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
  readonly player: Player;
  readonly x: number;
  readonly y: number;
  readonly text: string;
  readonly side: 'above' | 'right';
}

export interface PlacedLabel {
  /** Whose number it is, shown by a dot to its left. */
  readonly player: Player;
  readonly text: string;
  /** The middle of the dot and text together. */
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
export const MARGIN = { left: 42, right: 48, top: 22, bottom: 24 } as const;
/** Half the width of the cross on a last knockout. */
export const CROSS = 5;

/** The dot beside a label, and the ring that keeps it clear of a line. */
export const DOT = { radius: 3, ring: 1.5 } as const;

/** A modal takes 90% of the screen (ModalShell). Its header and the readout
 *  above the plot come off that. */
const MODAL_SHARE = 0.9;
const ABOVE_PLOT = 132;
const LOWEST_PLOT = 150;

/** On a short screen, low enough to show whole together with its readout. */
export function plotHeight(width: number, screen = Infinity): number {
  const room = Math.floor(screen * MODAL_SHARE) - ABOVE_PLOT;
  return Math.min(width < 480 ? 240 : 330, Math.max(LOWEST_PLOT, room));
}

/** IBM Plex Mono at 12 px. */
const CHAR_WIDTH = 7.2;
/** The dot with its ring, and a gap before the text. */
const DOT_ROOM = 2 * (DOT.radius + DOT.ring) + 2;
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

const widthOf = (text: string): number => DOT_ROOM + text.length * CHAR_WIDTH;

/** Where the dot's middle and the text's left edge go. */
export const labelParts = ({ text, cx }: PlacedLabel): { dot: number; text: number } => {
  const left = cx - widthOf(text) / 2;
  return { dot: left + DOT.ring + DOT.radius, text: left + DOT_ROOM };
};

export const boxOf = ({ text, cx, cy }: PlacedLabel): Box => {
  const half = widthOf(text) / 2;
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
  const beside = widthOf(text) / 2 + GAP;
  const above = -(LABEL_HEIGHT / 2 + GAP);
  const nudge = beside - GAP;
  return side === 'right'
    ? [[beside, 0], [beside, -9], [beside, 9], [beside, -LABEL_HEIGHT - 2], [beside, LABEL_HEIGHT + 2], [0, above], [0, -above]]
    : [[0, above], [nudge, above], [-nudge, above], [beside, 0], [0, above - 8], [nudge, above - 8], [-nudge, above - 8], [beside, LABEL_HEIGHT], [0, above - LABEL_HEIGHT - 1], [-beside, above]];
}

/** Further off: only for a label with no other place clear of the rest. */
function farPlaces({ text }: Mark): Pixel[] {
  const beside = widthOf(text) / 2 + GAP;
  const row = LABEL_HEIGHT + 1;
  return [[beside, -1.5 * row], [-beside, -1.5 * row], [-beside, 0], [0, -2.5 * row], [beside, 1.5 * row], [-beside, 1.5 * row], [beside, -2.5 * row], [-beside, -2.5 * row], [0, -3.5 * row]];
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
 *  comes staying close, then not reading as another drop's label, then staying
 *  off the lines. */
export function placeLabels(marks: readonly Mark[], paths: readonly Path[], area: Box): PlacedLabel[] {
  const lines = paths.flatMap((path) => path.slice(1).map((corner, i) => boxAround(path[i], corner)));
  return marks.reduce<PlacedLabel[]>((placed, mark) => {
    const half = widthOf(mark.text) / 2;
    const near = places(mark);
    const options = [...near, ...farPlaces(mark)].map(([dx, dy], rank) => {
      const label: PlacedLabel = {
        player: mark.player,
        text: mark.text,
        cx: clamp(mark.x + dx, area.left + half, area.right - half),
        cy: clamp(mark.y + dy, area.top + LABEL_HEIGHT / 2, area.bottom - LABEL_HEIGHT / 2),
      };
      const box = boxOf(label);
      const hitLabels = placed.filter((other) => touches(box, boxOf(other))).length;
      const hitsLine = lines.some((line) => touches(box, line));
      const cost = hitLabels * 1000 + (strays(label.cx, mark, marks) ? 300 : 0) + (rank < near.length ? 0 : 500) + (hitsLine ? 100 : 0) + rank;
      return { label, cost };
    });
    const best = options.reduce((a, b) => (b.cost < a.cost ? b : a));
    return [...placed, best.label];
  }, []);
}

const PLAYERS: readonly Player[] = ['Matt', 'Shayne'];

export function damagePlot(story: DamageStory, width: number, height = plotHeight(width)): DamagePlot {
  const [x0, x1] = [MARGIN.left, width - MARGIN.right];
  const lines = PLAYERS.map((player) => story.lines[player]);
  const top = percentTop(lines.flatMap(({ steps }) => steps.map(([, percent]) => percent)));
  const x = linear([0, Math.max(1, story.seconds)], [x0, x1]);
  const y = linear([0, top], [height - MARGIN.bottom, MARGIN.top]);

  const [matt, shayne] = lines.map(({ steps, end }) => polyline(steps, end[0], x, y));
  const markAt = (player: Player, [sec, percent]: DamagePoint, side: Mark['side']): Mark => ({
    player, x: x(sec), y: y(percent), text: pct(percent), side,
  });
  const crosses = lines
    .filter(({ out }) => out)
    .map(({ end }): Path => [
      [x(end[0]) - CROSS, y(end[1]) - CROSS],
      [x(end[0]) + CROSS, y(end[1]) + CROSS],
    ]);
  // Line ends first, as the right edge leaves them the fewest places.
  const marks = [
    ...PLAYERS.filter((player) => !story.lines[player].out).map((player) => markAt(player, story.lines[player].end, 'right')),
    ...PLAYERS.flatMap((player) => story.lines[player].lost.map((point) => markAt(player, point, 'above'))),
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
