// Chart colours and wording. Raw hex, not CSS variables: the player tearsheet
// is exported with html2canvas, which draws an SVG without the page's CSS.
import { scaleLinear } from 'd3-scale';
import type { Player } from '../types';

/** Fills. Shayne's is the deep orange, because the bright one is too close to
 *  Matt's green for red-green colour blindness. */
export const PLAYER_FILL: Record<Player, string> = { Matt: '#b8bb26', Shayne: '#d65d0e' };

/** Neither player ahead. */
export const LEVEL_FILL = '#665c54';

export const INK = {
  strong: '#ebdbb2',
  text: '#a89984',
  note: '#83a598',
  onFill: '#161312',
  axis: '#7c6f64',
  grid: '#35302d',
  neutral: '#a89984',
  /** The middle of a two-colour scale. */
  even: '#46403c',
  /** An empty slot in a calendar or grid. */
  empty: '#2f2a28',
  outline: '#504945',
  line: '#3c3836',
  /** The card behind every chart, used to ring overlapping marks. */
  surface: '#1b1817',
  tied: '#fbf1c7',
} as const;

export const MONO = "'IBM Plex Mono', ui-monospace, Menlo, monospace";
export const SANS = "'Space Grotesk', system-ui, sans-serif";

export const linear = (domain: [number, number], range: [number, number]) =>
  scaleLinear().domain(domain).range(range);

export function mix(from: string, to: string, t: number): string {
  const channels = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
  const end = channels(to);
  return `#${channels(from)
    .map((v, i) => Math.round(v + (end[i] - v) * t).toString(16).padStart(2, '0'))
    .join('')}`;
}

/** Colour for a rate against `middle`: `player`'s above it, the other's below. */
export function diverging(difference: number, reach: number, above: string, below: string): string {
  return mix(INK.even, difference >= 0 ? above : below, Math.min(1, Math.abs(difference) / reach));
}

/** The game's own damage colours, from unhurt to about to go. Each is at least
 *  3:1 on a card, enough for large figures only. */
const HEAT: ReadonlyArray<readonly [number, string]> = [
  [0, '#fbf1c7'], [35, '#fadb7a'], [70, '#fe9a2e'], [110, '#fb4934'], [170, '#dc322f'],
];

export function heat(percent: number): string {
  const above = HEAT.findIndex(([from]) => percent < from);
  if (above === -1) return HEAT[HEAT.length - 1][1];
  if (above === 0) return HEAT[0][1];
  const [[lo, cool], [hi, hot]] = [HEAT[above - 1], HEAT[above]];
  return mix(cool, hot, (percent - lo) / (hi - lo));
}

export const pct = (v: number): string => `${Math.round(v)}%`;

export const signed = (v: number, digits = 0): string => {
  const size = Math.abs(v).toFixed(digits);
  return Number(size) === 0 ? size : `${v > 0 ? '+' : '−'}${size}`;
};

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** "2025-02" -> "Feb", or "Feb ’25" with the year. */
export function monthName(key: string, withYear = false): string {
  const name = MONTHS[Number(key.slice(5, 7)) - 1];
  return withYear ? `${name} ’${key.slice(2, 4)}` : name;
}

/** "2025-02-23" -> "Feb 23, 2025" */
export const dayName = (date: string): string =>
  `${monthName(date)} ${Number(date.slice(8, 10))}, ${date.slice(0, 4)}`;

export const hourName = (hour: number): string => `${hour % 12 || 12}${hour < 12 ? 'am' : 'pm'}`;

const SHORT: Record<string, string> = {
  'Captain Falcon': 'Falcon',
  'Zero Suit Samus': 'ZSS',
  'Donkey Kong': 'DK',
  Ganondorf: 'Ganon',
  Jigglypuff: 'Jiggs',
  'Diddy Kong': 'Diddy',
  'King K. Rool': 'K. Rool',
  'Mii Brawler': 'Brawler',
  'Mii Swordfighter': 'Swordfighter',
  'Mii Gunner': 'Gunner',
  Incineroar: 'Incin.',
  'Rosalina & Luma': 'Rosalina',
  'Mr. Game & Watch': 'G&W',
  'Banjo & Kazooie': 'Banjo',
  'Pokemon Trainer': 'Trainer',
  'Kalos Pokemon League': 'Kalos',
  'Pokemon Stadium 2': 'PS2',
  'Small Battlefield': 'Small BF',
  'Final Destination': 'Final D',
};

export const shortName = (name: string): string => SHORT[name] ?? name;
