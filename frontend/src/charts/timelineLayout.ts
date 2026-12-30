// Where everything on the page of damage stats goes, in pixels. The charts draw
// all their words from the `texts` given here.
import type { ScaleLinear } from 'd3-scale';
import { formatClock } from '../capture/replay';
import { clockTime } from '../session/format';
import type { Player } from '../types';
import { timeTicks, touches, type Box } from './damageLayout';
import { one } from './timelineWords';
import type { MatchSummary, MatchupRow, StockSpread } from './timelineStats';
import { linear, shortName } from './theme';

type Order = readonly Player[];
export type Ahead = Player | 'level';
export type Unit = '%' | 's';

// --- Words ------------------------------------------------------------------

export interface PlacedText {
  readonly text: string;
  readonly x: number;
  /** The line the letters stand on. */
  readonly y: number;
  readonly size: number;
  readonly anchor: 'start' | 'middle' | 'end';
  readonly tone?: 'text' | 'strong';
  /** Large, bold and slanted. */
  readonly slanted?: boolean;
}

/** Widths of Space Grotesk in ems, as measured, rounded up by kind. */
const LETTERS: ReadonlyArray<readonly [string, number]> = [
  [' .,:\'’iIjl', 0.3], ['1ftr-', 0.46], ['mMwW', 0.9], ['%', 0.77],
];
const OTHER_LETTERS = 0.66;

export const textWidth = (text: string, size: number): number =>
  size * [...text].reduce((sum, letter) => sum + (LETTERS.find(([letters]) => letters.includes(letter))?.[1] ?? OTHER_LETTERS), 0);

/** How far the top of a slanted figure leans over its end. */
const LEAN = 0.13;

export function textBox({ text, x, y, size, anchor, slanted = false }: PlacedText): Box {
  const width = textWidth(text, size) + (slanted ? LEAN * size : 0);
  const left = anchor === 'start' ? x : anchor === 'end' ? x - width : x - width / 2;
  return { left, right: left + width, top: y - 0.76 * size, bottom: y + 0.24 * size };
}

const AXIS_SIZE = 12;

/** Moves a centred label in from the edges. */
function within(text: PlacedText, width: number): PlacedText {
  const { left, right } = textBox(text);
  return { ...text, x: text.x + Math.max(0, -left) - Math.max(0, right - width) };
}

/** The labels that don't touch one before them. */
const clearOnes = (texts: readonly PlacedText[]): PlacedText[] =>
  texts.reduce<PlacedText[]>(
    (kept, text) => (kept.some((other) => touches(textBox(text), textBox(other))) ? kept : [...kept, text]),
    [],
  );

const axisText = (text: string, x: number, y: number, anchor: PlacedText['anchor']): PlacedText => ({ text, x, y, size: AXIS_SIZE, anchor });

/** When the first and the last match were logged. */
function clockTexts(matches: readonly MatchSummary[], x0: number, x1: number, y: number): PlacedText[] {
  if (matches.length === 0) return [];
  const [first, last] = [matches[0], matches[matches.length - 1]].map(({ datetime }) => clockTime(datetime));
  return clearOnes([axisText(first, x0, y, 'start'), axisText(last, x1, y, 'end')]);
}

// --- One column for each match ----------------------------------------------

/** Matches in a row on one fighter, first to last. */
export interface Run {
  readonly name: string;
  readonly from: number;
  readonly to: number;
}

export function runsOf(matches: readonly MatchSummary[], player: Player): Run[] {
  return matches.reduce<Run[]>((runs, { fighters: { [player]: name } }, i) => {
    const last = runs[runs.length - 1];
    return last?.name === name ? [...runs.slice(0, -1), { ...last, to: i }] : [...runs, { name, from: i, to: i }];
  }, []);
}

/** A picture, by its top left corner. */
interface Icon {
  readonly x: number;
  readonly y: number;
  readonly size: number;
}

interface PlacedRun extends Run {
  readonly x: number;
  readonly width: number;
  /** Over the strip when the run is too narrow to hold it. Null when there is
   *  no room there either. */
  readonly icon: Icon | null;
}

interface Column {
  readonly x: number;
  readonly width: number;
  /** From the bottom up. Empty for a match that wasn't seen whole. */
  readonly parts: ReadonlyArray<{ readonly y: number; readonly height: number; readonly ahead: Ahead }>;
  readonly outline: { readonly y: number; readonly height: number } | null;
}

export interface ColumnsLayout {
  readonly height: number;
  readonly x0: number;
  readonly x1: number;
  readonly lines: readonly number[];
  readonly columns: readonly Column[];
  readonly strips: ReadonlyArray<{ readonly player: Player; readonly y: number; readonly runs: readonly PlacedRun[] }>;
  readonly texts: readonly PlacedText[];
}

/** A few matches make slim columns on the left, not a few wide ones. */
const WIDEST_STEP = 56;
const COLUMNS = { left: 38, top: 10, strip: 26, firstStrip: 30, nextStrip: 48, times: 16, foot: 4 } as const;
export const STRIP_HEIGHT = COLUMNS.strip;
const ICON = { most: 20, least: 13, over: 16 } as const;

/** How long the match is drawn: to its last lost stock when that was seen. */
const lengthOf = ({ lead, seconds }: MatchSummary): number => lead?.spans[lead.spans.length - 1].to ?? seconds;

function columnOf(match: MatchSummary, x: number, width: number, y: (sec: number) => number): Column {
  if (!match.lead) {
    const top = y(match.seconds);
    return { x, width, parts: [], outline: { y: top, height: y(0) - top } };
  }
  const parts = match.lead.spans.map(({ from, to, ahead }) => ({
    // A gap between two parts, but never so much that a short one disappears.
    y: y(to) + 0.75,
    height: Math.max(1, y(from) - y(to) - 1.5),
    ahead: ahead ?? ('level' as const),
  }));
  return { x, width, parts, outline: null };
}

/** The name goes beside the icon where the strip has room for both. */
function placeRun(run: Run, x: number, width: number, y: number): { icon: Icon | null; text: PlacedText | null } {
  const size = Math.min(ICON.most, width - 1);
  if (size < ICON.least) return { icon: null, text: null };
  const name = { text: shortName(run.name), size: 13, anchor: 'start', tone: 'strong' } as const;
  const both = size + 6 + textWidth(name.text, name.size);
  const named = both + 8 <= width;
  const left = x + (width - (named ? both : size)) / 2;
  return {
    icon: { x: left, y: y + (COLUMNS.strip - size) / 2, size },
    text: named ? { ...name, x: left + size + 6, y: y + COLUMNS.strip / 2 + 4.5 } : null,
  };
}

const iconBox = ({ x, y, size }: Icon): Box => ({ left: x, right: x + size, top: y, bottom: y + size });

/** One player's fighters under the columns, with the player's name on top. */
function stripOf(player: Player, runs: readonly Run[], x0: number, x1: number, step: number, y: number) {
  const label: PlacedText = { text: `${player}’s fighter`, x: x0, y: y - 6, size: 12, anchor: 'start', tone: 'strong' };
  const placed = runs.map((run) => {
    const x = x0 + run.from * step + 0.75;
    const width = Math.max(1, (run.to - run.from + 1) * step - 1.5);
    return { ...run, x, width, ...placeRun(run, x, width, y) };
  });
  const withIcons = placed.reduce<typeof placed>((done, run) => {
    if (run.icon) return [...done, run];
    const middle = run.x + run.width / 2 - ICON.over / 2;
    const icon = { x: Math.min(Math.max(middle, x0), x1 - ICON.over), y: y - ICON.over - 1, size: ICON.over };
    const taken = [textBox(label), ...done.flatMap((other) => (other.icon ? [iconBox(other.icon)] : []))];
    return [...done, { ...run, icon: taken.some((box) => touches(box, iconBox(icon))) ? null : icon }];
  }, []);
  return {
    strip: { player, y, runs: withIcons.map(({ text: _text, ...run }) => run) },
    texts: [label, ...placed.flatMap(({ text }) => (text ? [text] : []))],
  };
}

/** `plot` is the height of the columns alone. */
export function columnsLayout(
  matches: readonly MatchSummary[], order: Order, width: number, { plot, axis }: { plot: number; axis: boolean },
): ColumnsLayout {
  const bottom = COLUMNS.top + plot;
  const x0 = axis ? COLUMNS.left : 0;
  const step = Math.min(WIDEST_STEP, (width - x0) / Math.max(1, matches.length));
  const x1 = x0 + matches.length * step;
  const longest = Math.max(1, ...matches.map(lengthOf));
  const y = linear([0, longest], [bottom, COLUMNS.top]);
  const wide = Math.max(2, Math.min(step - 2, step * 0.8));
  const columns = matches.map((match, i) => columnOf(match, x0 + i * step + (step - wide) / 2, wide, y));
  if (!axis) return { height: bottom + 2, x0, x1, lines: [], columns, strips: [], texts: [] };

  const ticks = timeTicks(longest, plot);
  // Whoever reads first is nearest the times, under the other.
  const strips = [...order].reverse().map((player, row) =>
    stripOf(player, runsOf(matches, player), x0, x1, step, bottom + COLUMNS.firstStrip + row * COLUMNS.nextStrip),
  );
  const height = bottom + COLUMNS.firstStrip + COLUMNS.nextStrip + COLUMNS.strip + COLUMNS.times + COLUMNS.foot + 2;
  return {
    height,
    x0,
    x1: width,
    lines: ticks.map((sec) => y(sec)),
    columns,
    strips: strips.map(({ strip }) => strip),
    texts: [
      ...ticks.map((sec) => axisText(formatClock(sec), x0 - 6, y(sec) + 4, 'end')),
      ...strips.flatMap(({ texts }) => texts),
      ...clockTexts(matches, x0, x1, height - COLUMNS.foot),
    ],
  };
}

// --- Matchup rows -----------------------------------------------------------

/** One matchup, with the row of each player who has one. */
export interface MatchupGroup {
  readonly fighters: Readonly<Record<Player, string>>;
  readonly rows: Readonly<Partial<Record<Player, MatchupRow>>>;
}

const sameFighters = (a: Readonly<Record<Player, string>>, b: Readonly<Record<Player, string>>): boolean =>
  a.Matt === b.Matt && a.Shayne === b.Shayne;

/** In the order the matchups were first played. */
export function matchupGroups(rows: readonly MatchupRow[], matches: readonly MatchSummary[]): MatchupGroup[] {
  return matches
    .map(({ fighters }) => fighters)
    .filter((fighters, i, all) => all.findIndex((other) => sameFighters(fighters, other)) === i)
    .map((fighters) => ({
      fighters,
      rows: Object.fromEntries(rows.filter((row) => sameFighters(row.fighters, fighters)).map((row) => [row.player, row])),
    }))
    .filter((group) => Object.keys(group.rows).length > 0);
}

export interface PairsScale {
  readonly domain: [number, number];
  readonly ticks: readonly number[];
}

/** One scale for every row of a stat, so rows on separate lines compare. */
export function pairsScale(rows: readonly MatchupRow[]): PairsScale {
  const [low, high] = [Math.min(...rows.map(({ lo }) => lo)), Math.max(...rows.map(({ hi }) => hi))];
  const room = Math.max(1, (high - low) * 0.1);
  const domain: [number, number] = [Math.max(0, low - room), high + room];
  return { domain, ticks: linear(domain, [0, 1]).ticks(3) };
}

export interface PairsLayout {
  readonly height: number;
  readonly x0: number;
  readonly lines: readonly number[];
  readonly dividers: readonly number[];
  readonly marks: ReadonlyArray<{ readonly player: Player; readonly x: number; readonly y: number; readonly y0: number; readonly y1: number }>;
  readonly texts: readonly PlacedText[];
}

/** The words under the plot start here too, so that they line up with it. */
export const PAIRS_LEFT = 42;
const PAIRS = { height: 218, top: 10, bottom: 208 } as const;

/** Matchups on one line. More of them go on lines of their own. */
export const PAIRS_ACROSS = 3;

/** Medians with their ranges: each matchup's two players side by side, with
 *  room for `across` matchups. */
export function pairsLayout(
  groups: readonly MatchupGroup[], order: Order, width: number, { domain, ticks }: PairsScale, unit: Unit, across = Math.max(1, groups.length),
): PairsLayout {
  const y = linear(domain, [PAIRS.bottom, PAIRS.top]);
  const step = (width - PAIRS_LEFT) / across;
  return {
    height: PAIRS.height,
    x0: PAIRS_LEFT,
    lines: ticks.map((tick) => y(tick)),
    dividers: groups.slice(1).map((_, i) => PAIRS_LEFT + (i + 1) * step),
    marks: groups.flatMap(({ rows }, i) => order.flatMap((player, side) => {
      const row = rows[player];
      const x = PAIRS_LEFT + (i + (side === 0 ? 0.25 : 0.75)) * step;
      return row ? [{ player, x, y: y(row.median), y0: y(row.hi), y1: y(row.lo) }] : [];
    })),
    texts: ticks.map((tick) => axisText(`${tick}${unit}`, PAIRS_LEFT - 6, y(tick) + 4, 'end')),
  };
}

// --- The middle halves ------------------------------------------------------

export interface HalvesLayout {
  readonly height: number;
  readonly lines: readonly number[];
  readonly bars: ReadonlyArray<{ readonly player: Player; readonly x: number; readonly width: number; readonly median: number; readonly y: number }>;
  readonly texts: readonly PlacedText[];
}

/** Both players' middle halves on one scale from zero. */
export function halvesLayout(players: Readonly<Record<Player, StockSpread>>, order: Order, width: number, unit: Unit): HalvesLayout {
  const x = linear([0, 1.07 * Math.max(1, ...order.map((player) => players[player].q3))], [8, width - 8]);
  const ticks = x.ticks(3);
  return {
    height: 78,
    lines: ticks.map((tick) => x(tick)),
    bars: order.map((player, i) => {
      const { q1, q3, median } = players[player];
      return { player, x: x(q1), width: x(q3) - x(q1), median: x(median), y: 15 + i * 28 };
    }),
    texts: clearOnes(ticks.map((tick) => within(axisText(`${tick}${unit}`, x(tick), 74, 'middle'), width))),
  };
}

// --- One dot for each match -------------------------------------------------

export interface DotsLayout {
  readonly height: number;
  readonly x: ScaleLinear<number, number>;
  /** Where the lines of the scale stand. Each row has them as tall as the line at
   *  its average, clear of the labels. */
  readonly lines: readonly number[];
  readonly rows: ReadonlyArray<{
    readonly player: Player;
    /** The top of the row. */
    readonly y: number;
    readonly radius: number;
    readonly dots: ReadonlyArray<{ readonly x: number; readonly y: number }>;
    /** At the average. */
    readonly line: { readonly x: number; readonly top: number; readonly bottom: number };
  }>;
  readonly texts: readonly PlacedText[];
}

/** A row from the top: whose meter and the big number, the word on the line,
 *  then the dots and the end of the line. */
const DOTS = { header: 34, label: 18, foot: 9, between: 14, axis: 20, gap: 0.8 } as const;
/** Narrower than this is a phone held upright. */
const NARROW = 480;

/** Each dot at its own value, on the lowest level where it is clear of the rest. */
function stacked(values: readonly number[], x: (value: number) => number, radius: number): Array<{ x: number; level: number }> {
  return [...values].sort((a, b) => a - b).reduce<Array<{ x: number; level: number }>>((placed, value) => {
    const at = x(value);
    const beside = placed.filter((dot) => at - dot.x < 2 * radius + DOTS.gap).map(({ level }) => level);
    const free = Array.from({ length: beside.length + 1 }, (_, level) => level).find((level) => !beside.includes(level));
    return [...placed, { x: at, level: free ?? 0 }];
  }, []);
}

const HUNDRED = 100;

export function dotsLayout(
  matches: readonly MatchSummary[], averages: Readonly<Record<Player, number>>, order: Order, width: number,
): DotsLayout {
  const narrow = width < NARROW;
  const radius = narrow ? 3.6 : 6;
  const values = matches.flatMap(({ damage }) => order.map((player) => damage[player]));
  const domain: [number, number] = [Math.max(0, Math.min(...values) - 15), HUNDRED * Math.ceil(Math.max(1, ...values) / HUNDRED)];
  const x = linear(domain, [radius + 1, width - 14]);
  const stacks = order.map((player) => stacked(matches.map(({ damage }) => damage[player]), x, radius));
  const pitch = 2 * radius + DOTS.gap;
  const levels = 1 + Math.max(0, ...stacks.flatMap((dots) => dots.map(({ level }) => level)));
  // Both rows are as tall as the taller one needs.
  const above = DOTS.header + DOTS.label;
  const rowHeight = above + 4 + levels * pitch + DOTS.foot;
  const topOf = (row: number) => row * (rowHeight + DOTS.between);
  const foot = topOf(order.length - 1) + rowHeight;
  const ticks = x.ticks(5);
  return {
    height: foot + DOTS.axis,
    x,
    lines: ticks.map((tick) => x(tick)),
    rows: order.map((player, i) => {
      const base = topOf(i) + rowHeight - DOTS.foot - radius;
      return {
        player,
        y: topOf(i),
        radius,
        dots: stacks[i].map((dot) => ({ x: dot.x, y: base - dot.level * pitch })),
        line: { x: x(averages[player]), top: topOf(i) + above, bottom: topOf(i) + rowHeight },
      };
    }),
    texts: [
      ...order.flatMap((player, i): PlacedText[] => [
        { text: `On ${player}’s meter`, x: 21, y: topOf(i) + 18, size: narrow ? 14 : 15, anchor: 'start', tone: 'strong' },
        { text: one(averages[player]), x: width, y: topOf(i) + 25, size: narrow ? 28 : 32, anchor: 'end', tone: 'strong', slanted: true },
        within({ text: 'Average', x: x(averages[player]), y: topOf(i) + above - 7, size: 12, anchor: 'middle', tone: 'strong' }, width),
      ]),
      ...clearOnes(ticks.map((tick) => within(axisText(String(tick), x(tick), foot + 16, 'middle'), width))),
    ],
  };
}

// --- One mark for each match, and bars --------------------------------------

export interface MarksLayout {
  readonly height: number;
  readonly marks: ReadonlyArray<{ readonly x: number; readonly width: number }>;
  readonly texts: readonly PlacedText[];
}

export const MARK_HEIGHT = 24;

/** A strip of the night, with the times at its ends. */
export function marksLayout(matches: readonly MatchSummary[], width: number): MarksLayout {
  const step = width / Math.max(1, matches.length);
  const wide = Math.max(2, step - 2);
  const height = MARK_HEIGHT + 22;
  return {
    height,
    marks: matches.map((_, i) => ({ x: i * step + (step - wide) / 2, width: wide })),
    texts: clockTexts(matches, 0, width, height - 4),
  };
}

/** Lengths along one bar, in proportion, with a gap between those that show. */
export function sharesLayout(shares: readonly number[], width: number): Array<{ x: number; width: number }> {
  const GAP = 2;
  const total = shares.reduce((sum, share) => sum + share, 0);
  const shown = shares.filter((share) => share > 0).length;
  const scale = total === 0 ? 0 : (width - GAP * Math.max(0, shown - 1)) / total;
  return shares.reduce<Array<{ x: number; width: number }>>((parts, share) => {
    const last = parts[parts.length - 1];
    const x = last ? last.x + last.width + (last.width > 0 ? GAP : 0) : 0;
    return [...parts, { x, width: share * scale }];
  }, []);
}
