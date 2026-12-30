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
  /** Whose number it is: that of the mark beside it, or of the dot to its left. */
  readonly player: Player;
  readonly text: string;
  /** The middle of the text, with its dot if it has one. */
  readonly cx: number;
  readonly cy: number;
  /** Moved off its mark, so it needs a dot to say whose it is. */
  readonly dotted: boolean;
}

/** Where one stock's line stops. */
export interface LineEnd {
  readonly at: Pixel;
  readonly lost: boolean;
}

export interface DamagePlot {
  readonly x: ScaleLinear<number, number>;
  readonly y: ScaleLinear<number, number>;
  readonly percentTicks: readonly number[];
  readonly timeTicks: readonly number[];
  /** One path per stock. */
  readonly paths: Readonly<Record<Player, readonly Path[]>>;
  readonly ends: Readonly<Record<Player, readonly LineEnd[]>>;
  readonly labels: readonly PlacedLabel[];
}

/** The time over the cursor. It has a row of its own above the plot. */
export const CLOCK = { height: 20, gap: 4 } as const;

/** Room around the plot: axis labels, a last percent, and on top the time over
 *  the cursor with a label on the highest read under it. */
export const MARGIN = { left: 42, right: 50, top: 52, bottom: 24 } as const;
/** Half the width of the cross on a lost stock. */
export const CROSS = 4.5;

/** The dot beside a label, and the ring that keeps it clear of a line. */
export const DOT = { radius: 3, ring: 1.5 } as const;

/** A modal takes 90% of the screen (ModalShell). Its header, the panels under
 *  the plot and the gaps between come off that. */
const MODAL_SHARE = 0.9;
const BESIDE_PLOT = 161;
/** One line of a note above the plot, with its gap. */
const NOTE_HEIGHT = 31;
const LOWEST_PLOT = 150;

/** On a short screen, low enough to show whole together with its panels. */
export function plotHeight(width: number, screen = Infinity, notes = 0): number {
  const room = Math.floor(screen * MODAL_SHARE) - BESIDE_PLOT - notes * NOTE_HEIGHT;
  return Math.min(width < 480 ? 250 : 330, Math.max(LOWEST_PLOT, room));
}

/** Space Grotesk, bold at 13 px with even figures, as measured. */
export const FIGURES = { size: 13, digit: 8.06, percent: 9.86, colon: 3.88 } as const;

const figuresWidth = (text: string): number =>
  [...text].reduce((sum, c) => sum + (c === '%' ? FIGURES.percent : c === ':' ? FIGURES.colon : FIGURES.digit), 0);

export const clockWidth = (text: string): number => figuresWidth(text) + 14;

/** The dot with its ring, and a gap before the text. */
const DOT_ROOM = 2 * (DOT.radius + DOT.ring) + 2;
const LABEL_HEIGHT = 13;
const GAP = 10;
const TIME_LABEL_GAP = 44;
const TIME_STEPS = [15, 30, 60, 120, 300, 600];

export const percentTop = (percents: readonly number[]): number => Math.max(100, ...percents);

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

const widthOf = (text: string, dotted: boolean): number => (dotted ? DOT_ROOM : 0) + figuresWidth(text);

/** Where the dot's middle, if it has one, and the text's left edge go. */
export const labelParts = ({ text, cx, dotted }: PlacedLabel): { dot: number | null; text: number } => {
  const left = cx - widthOf(text, dotted) / 2;
  return dotted ? { dot: left + DOT.ring + DOT.radius, text: left + DOT_ROOM } : { dot: null, text: left };
};

export const boxOf = ({ text, cx, cy, dotted }: PlacedLabel): Box => {
  const half = widthOf(text, dotted) / 2;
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

interface Place {
  /** Steps from the mark to the label's middle. */
  readonly by: Pixel;
  readonly dotted: boolean;
}

/** Right by the mark, where nobody needs telling whose the number is. */
function closePlaces({ side, text }: Mark): Place[] {
  const beside = widthOf(text, false) / 2 + GAP;
  const above = -(LABEL_HEIGHT / 2 + GAP);
  const by: Pixel[] = side === 'right'
    ? [[beside, 0], [beside, -9], [beside, 9]]
    : [[0, above], [beside - GAP, above], [GAP - beside, above]];
  return by.map((step) => ({ by: step, dotted: false }));
}

/** A little further, best first. */
function nearPlaces({ side, text }: Mark): Place[] {
  const beside = widthOf(text, true) / 2 + GAP;
  const above = -(LABEL_HEIGHT / 2 + GAP);
  const nudge = beside - GAP;
  const by: Pixel[] = side === 'right'
    ? [[beside, -LABEL_HEIGHT - 2], [beside, LABEL_HEIGHT + 2], [0, above], [0, -above]]
    : [[beside, 0], [0, above - 8], [nudge, above - 8], [-nudge, above - 8], [beside, LABEL_HEIGHT], [0, above - LABEL_HEIGHT - 1], [-beside, above]];
  return by.map((step) => ({ by: step, dotted: true }));
}

/** Further off: only for a label with no other place clear of the rest. */
function farPlaces({ text }: Mark): Place[] {
  const beside = widthOf(text, true) / 2 + GAP;
  const row = LABEL_HEIGHT + 1;
  const by: Pixel[] = [[beside, -1.5 * row], [-beside, -1.5 * row], [-beside, 0], [0, -2.5 * row], [beside, 1.5 * row], [-beside, 1.5 * row], [beside, -2.5 * row], [-beside, -2.5 * row], [0, -3.5 * row]];
  return by.map((step) => ({ by: step, dotted: true }));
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
 *  off the crosses, then off the lines. */
export function placeLabels(marks: readonly Mark[], paths: readonly Path[], area: Box, crosses: readonly Box[] = []): PlacedLabel[] {
  const lines = paths.flatMap((path) => path.slice(1).map((corner, i) => boxAround(path[i], corner)));
  return marks.reduce<PlacedLabel[]>((placed, mark) => {
    const near = [...closePlaces(mark), ...nearPlaces(mark)];
    const options = [...near, ...farPlaces(mark)].map(({ by: [dx, dy], dotted }, rank) => {
      const half = widthOf(mark.text, dotted) / 2;
      const label: PlacedLabel = {
        player: mark.player,
        text: mark.text,
        dotted,
        cx: clamp(mark.x + dx, area.left + half, area.right - half),
        cy: clamp(mark.y + dy, area.top + LABEL_HEIGHT / 2, area.bottom - LABEL_HEIGHT / 2),
      };
      const box = boxOf(label);
      const hitLabels = placed.filter((other) => touches(box, boxOf(other))).length;
      const hitsLine = lines.some((line) => touches(box, line));
      const hitsCross = crosses.some((cross) => touches(box, cross));
      const cost = hitLabels * 1000 + (strays(label.cx, mark, marks) ? 300 : 0) + (rank < near.length ? 0 : 500) + (hitsCross ? 200 : 0) + (hitsLine ? 100 : 0) + rank;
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

  const pathsOf = (player: Player): Path[] =>
    story.lines[player].stocks.map(({ steps, until }) => polyline(steps, until, x, y));
  const paths = { Matt: pathsOf('Matt'), Shayne: pathsOf('Shayne') };
  const endsOf = (player: Player): LineEnd[] =>
    story.lines[player].stocks.map(({ lost }, i) => {
      const path = paths[player][i];
      return { at: path[path.length - 1], lost };
    });
  const ends = { Matt: endsOf('Matt'), Shayne: endsOf('Shayne') };

  const crosses = PLAYERS.flatMap((player) => ends[player]).filter(({ lost }) => lost)
    .map(({ at: [cx, cy] }): Box => ({ left: cx - CROSS, right: cx + CROSS, top: cy - CROSS, bottom: cy + CROSS }));
  const drops = PLAYERS.flatMap((player) => ends[player].slice(0, -1))
    .map(({ at }): Path => [at, [at[0], y(0)]]);
  const markOf = (player: Player, i: number): Mark => {
    const { steps, lost } = story.lines[player].stocks[i];
    const [px, py] = ends[player][i].at;
    return { player, x: px, y: py, text: pct(steps[steps.length - 1][1]), side: lost ? 'above' : 'right' };
  };
  const marks = PLAYERS.flatMap((player) => story.lines[player].stocks.map((_, i) => markOf(player, i)));
  // Line ends first, as the right edge leaves them the fewest places.
  const inOrder = [...marks.filter(({ side }) => side === 'right'), ...marks.filter(({ side }) => side === 'above')];
  const area = { left: x0, right: width, top: CLOCK.height + CLOCK.gap, bottom: height - MARGIN.bottom };
  return {
    x,
    y,
    percentTicks: percentTicks(top),
    timeTicks: timeTicks(story.seconds, x1 - x0),
    paths,
    ends,
    labels: placeLabels(inOrder, [...paths.Matt, ...paths.Shayne, ...drops], area, crosses),
  };
}
