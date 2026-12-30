// Every sentence on the page of damage stats, built from what `timelineStats`
// found. Which ones show depends on the session. Components print these and add
// only labels and numbers.
import type { Player } from '../types';
import { opponentOf } from './gameLog';
import { PLAYERS, type NotWholeWhy } from './matchReads';
import {
  MIN_LOST_STOCKS,
  type MatchupRow, type PlayerGap, type StatName, type StatsByName, type StockStat, type TimelineStats, type TooFew,
} from './timelineStats';
import { MIN_GAMES } from './minGames';

type Order = readonly [Player, Player];

/** Which session the page is about. */
export interface Night {
  readonly sessionId: string;
  /** "2026-12-23 20:53:37", as the log has it. */
  readonly startedOn: string;
}

export interface StatWords {
  readonly enough: true;
  readonly name: string;
  /** What the numbers rest on. Null where the big number says it. */
  readonly count: string | null;
  readonly notes: readonly string[];
  /** Under the matchup rows. Empty when there are none. */
  readonly underRows: readonly string[];
}

export interface NeedsWords {
  readonly enough: false;
  readonly name: string;
  /** In place of the numbers. */
  readonly needs: string;
}

export type PageWords =
  | { readonly kind: 'none' | 'tooFew'; readonly said: readonly string[] }
  | {
      readonly kind: 'stats';
      /** Said once, above the stats. */
      readonly said: readonly string[];
      readonly stats: Readonly<Record<StatName, StatWords | NeedsWords>>;
    };

export const one = (value: number): string => value.toFixed(1);

const NUMBERS = ['one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine'];
const inWords = (n: number): string => NUMBERS[n - 1] ?? String(n);
/** Counts given side by side: all in digits when any of them has to be. */
const alike = (counts: readonly number[]): string[] =>
  counts.map(counts.some((n) => n > NUMBERS.length) ? String : inWords);
const matchesOf = (n: number, count = String(n)): string => `${count} match${n === 1 ? '' : 'es'}`;
/** "1 filmed match", "15 filmed matches" */
export const filmedMatches = (n: number): string => `${n} filmed match${n === 1 ? '' : 'es'}`;
const capital = (text: string): string => text.replace(/^./, (first) => first.toUpperCase());

/** "a", "a and b", "a, b and c" */
const listed = (parts: readonly string[]): string =>
  parts.length < 2 ? parts.join('') : `${parts.slice(0, -1).join(', ')} and ${parts[parts.length - 1]}`;

/** Captain Falcon goes by his last name. Nobody else is shortened in a sentence. */
export const calledName = (fighter: string): string => (fighter === 'Captain Falcon' ? 'Falcon' : fighter);

// --- Said once, above the stats ---------------------------------------------

function leftOut({ facts }: TimelineStats): string[] {
  const n = facts.leftOut.length;
  if (n === 0) return [];
  return [`${n} filmed match${n === 1 ? ' is' : 'es are'} left out because reading was interrupted, began late, or the name tags weren't read.`];
}

function dayInWords(startedOn: string): string {
  const [, year, month, day] = /^(\d{4})-(\d{2})-(\d{2})/.exec(startedOn) ?? [];
  if (!year) throw new Error(`Not a date: ${startedOn}`);
  const date = new Date(Date.UTC(Number(year), Number(month) - 1, Number(day)));
  return date.toLocaleDateString('en-US', { month: 'long', day: 'numeric', timeZone: 'UTC' });
}

/** Where the numbers come from, and whose fighter they are mostly about. */
function source(stats: TimelineStats, night: Night): string {
  const { logged, filmed, mainFighter } = stats.facts;
  const mostly = PLAYERS.flatMap((player) => {
    const main = mainFighter[player];
    return main?.mostly
      ? [`${player} played ${main.fighter} in ${main.matches} of the ${main.of}, so ${player}'s numbers are mostly ${calledName(main.fighter)}'s.`]
      : [];
  });
  return [
    `These numbers come from ${filmed} of the ${logged} games logged on ${dayInWords(night.startedOn)}, the ones that were filmed.`,
    ...leftOut(stats),
    ...mostly,
  ].join(' ');
}

const NOT_WHOLE: Readonly<Record<NotWholeWhy, (count: string) => string>> = {
  endNotSeen: (count) => `the end of ${count} wasn't seen`,
  noWinner: (count) => `the percents don't show who won ${count}`,
  disagreesWithLog: (count) => `the percents of ${count} don't match the log`,
};

function winsLeftOut(notWhole: TimelineStats['facts']['notWhole']): string[] {
  const all = PLAYERS.map((player) => ({ player, won: notWhole.filter(({ winner }) => winner === player).length }));
  const wins = all.filter(({ won }) => won > 0).sort((a, b) => b.won - a.won);
  if (wins.length === 0) return [];
  const [first, ...rest] = wins;
  if (first.won === notWhole.length) return [`${first.player} won the ${inWords(first.won)} left out.`];
  const [most, ...others] = alike(wins.map(({ won }) => won));
  return [`${listed([`${first.player} won ${most} of those left out`, ...rest.map(({ player }, i) => `${player} ${others[i]}`)])}.`];
}

/** Why some matches aren't whole: "the end of two matches wasn't seen". */
function whyNotWhole(notWhole: TimelineStats['facts']['notWhole']): string {
  const reasons = (Object.keys(NOT_WHOLE) as NotWholeWhy[])
    .map((why) => ({ why, n: notWhole.filter((match) => match.why === why).length }))
    .filter(({ n }) => n > 0);
  const counts = alike(reasons.map(({ n }) => n));
  return capital(listed(reasons.map(({ why, n }, i) => NOT_WHOLE[why](matchesOf(n, counts[i])))));
}

/** Who won the matches that numbers about whole matches rest on, and the rest.
 *  Only why there are none when no match is whole. */
function wholeMatches({ facts: { whole, notWhole } }: TimelineStats): string[] {
  if (notWhole.length === 0) return [];
  const why = whyNotWhole(notWhole);
  if (whole.matches === 0) return [`${why}.`];
  const [more, fewer] = [...PLAYERS].sort((a, b) => whole.wins[b] - whole.wins[a]);
  return [[
    `${why}, so numbers that need a whole match use the other ${whole.matches}.`,
    `${more} won ${whole.wins[more]} of those and ${fewer} ${whole.wins[fewer]}.`,
    ...winsLeftOut(notWhole),
  ].join(' ')];
}

/** Whether a player has two matchup rows to compare. */
const comparesRows = ({ rowGaps }: StockStat): boolean => rowGaps.length > 0;

/** Only where rows let two matchups be compared. */
function orderPlayed({ facts: { fighterBlocks }, lastRead, stockLength }: TimelineStats): string[] {
  const compared = [lastRead, stockLength].some((stat) => stat.enough && comparesRows(stat));
  const played = PLAYERS.flatMap((player) => {
    const blocks = fighterBlocks[player];
    return blocks ? [`${player} played ${blocks[0]} first, ${blocks.slice(1).map((fighter) => `then ${fighter}`).join(', ')}`] : [];
  });
  if (!compared || played.length === 0) return [];
  return [
    `In the filmed games ${played.join(', and ')}. A gap between two matchups is also a gap between earlier and later in the night.`,
  ];
}

const clearGaps = ({ facts: { clearPlayerGaps } }: TimelineStats): string =>
  `${clearPlayerGaps.length === 0 ? 'No gap between Matt and Shayne on this page is clear.' : 'Only the gaps named below are clear.'} ` +
  "A gap is called clear only if it holds with any one match left out and with the reader's misses counted against it.";

/** The session whose lost stocks were checked against the video by eye. */
const CHECKED_SESSION = '2026-12-23-20';

const readersError = ({ sessionId }: Night): string =>
  sessionId === CHECKED_SESSION
    ? 'The percents were read off the video. Checked by eye, 6 of 48 last reads before a lost stock were low, usually by 15 to 18 points, and none was high. The reader was tuned on those 48; across the whole night, probably about one in six are low. A misread can also put one high.'
    : "The percents were read off the video. This session wasn't checked by eye. On December 23, 6 of 48 last reads before a lost stock were low, usually by 15 to 18 points, and none was high; across that whole night, probably about one in six were low. A misread can also put one high.";

// --- Under the matchup rows -------------------------------------------------

const RANGE = `The range is how far a median moves when the night's matches are redrawn at random. Matchups with fewer than ${MIN_LOST_STOCKS} lost stocks aren't shown.`;

const PLACES = ['first', 'second', 'third', 'fourth', 'fifth', 'sixth', 'seventh', 'eighth', 'ninth'];

function filmedWhen(fighter: string, blocks: readonly string[] | null): string {
  const at = blocks?.indexOf(fighter) ?? -1;
  if (!blocks || at === -1) return '';
  const place = at === blocks.length - 1 ? 'last' : PLACES[at];
  return place ? `, filmed ${place}` : '';
}

/** One row of a pair, told apart from the other by the fighter that changed. */
function sideOfPair(row: MatchupRow, other: MatchupRow, blocks: TimelineStats['facts']['fighterBlocks']): string {
  const opponent = opponentOf(row.player);
  const changed = [row.player, opponent].filter((player) => row.fighters[player] !== other.fighters[player]);
  const names = changed.map((player) => `${player === opponent ? 'against' : 'with'} ${calledName(row.fighters[player])}`);
  const when = changed.length === 1 ? filmedWhen(row.fighters[changed[0]], blocks[changed[0]]) : '';
  return `${names.join(' ')} (${row.stocks} stocks${when})`;
}

const HIGHER = {
  lastRead: (player: Player, size: number) => `${player}'s last reads were about ${size} points higher`,
  stockLength: (player: Player, size: number) => `${player}'s stocks lasted about ${size} seconds longer`,
} as const;

function underRows(name: keyof typeof HIGHER, stat: StockStat, { facts }: TimelineStats): string[] {
  const { rows, rowGaps } = stat;
  if (rows.length === 0) return [];
  if (!comparesRows(stat)) return [RANGE];
  const clear = rowGaps.filter(({ gap }) => gap.clear).map(({ a, b, gap }) => {
    const [high, low] = gap.value >= 0 ? [a, b] : [b, a];
    const side = (row: MatchupRow, other: MatchupRow) => sideOfPair(row, other, facts.fighterBlocks);
    return `${HIGHER[name](a.player, Math.round(Math.abs(gap.value)))} ${side(high, low)} than ${side(low, high)}.`;
  });
  if (clear.length === 0) return [RANGE, 'No gap here is clear.'];
  const count = clear.length === 1 ? 'One gap here is' : `${capital(inWords(clear.length))} gaps here are`;
  return [RANGE, [`${count} clear.`, ...clear].join(' ')];
}

// --- The stats --------------------------------------------------------------

export const STAT_NAMES: Readonly<Record<StatName, string>> = {
  lastRead: 'Last read before a lost stock',
  stockLength: 'Stock length',
  damagePerMatch: 'Damage read per match',
  firstLead: 'First lead',
  timeAhead: 'Time ahead on stocks',
  leadChanges: 'Lead changes',
  comebacks: 'Comebacks',
  firstDamage: 'First damage',
};

type Enough<Name extends StatName> = Extract<StatsByName[Name], { enough: true }>;

const minutes = (seconds: number): string =>
  `${Math.round(seconds).toLocaleString('en-US')} seconds (${Math.round(seconds / 60)} minutes)`;

const COUNTS: { readonly [Name in StatName]: (stat: Enough<Name>) => string | null } = {
  lastRead: ({ matches }) => matchesOf(matches),
  stockLength: ({ matches }) => matchesOf(matches),
  damagePerMatch: ({ matches }) => matchesOf(matches),
  firstLead: ({ matches }) => matchesOf(matches),
  timeAhead: ({ matches, clockSec }) => `${matchesOf(matches)}, ${minutes(clockSec)}`,
  leadChanges: () => null,
  comebacks: () => null,
  firstDamage: ({ matches }) => matchesOf(matches),
};

const NOTES: { readonly [Name in StatName]: (stat: Enough<Name>) => string } = {
  lastRead: () => 'The last percent read before each lost stock, which can be a hit short. The middle half leaves out the lowest and highest quarter.',
  stockLength: () => 'How long each lost stock lasted, with the countdown or the return before it included. It uses when a stock was lost, not the percent shown.',
  damagePerMatch: () => "All the damage read on each player's own meter, per match, whatever caused it. A last hit the reader missed isn't in it.",
  firstLead: ({ leaderWon: { count, of, chanceCount } }) =>
    `Who went ahead on stocks first. That player won ${count} of the ${of}; if every stock were a coin flip, it would be about ${chanceCount}.`,
  timeAhead: () => 'How much of the time each player was ahead on stocks, up to the last lost stock of each match.',
  leadChanges: ({ changed }) =>
    `Matches where the lead on stocks passed from one player to the other during play. The knockout that ends a match doesn't count. Coin-flip stocks would give about ${changed.chanceCount}.`,
  comebacks: ({ won }) =>
    `Matches won by the player who was first down to a last stock, while the other still had two or more. Coin-flip stocks would give about ${won.chanceCount}.`,
  firstDamage: () => 'Whose meter moved first, whatever moved it. Within a second of each other is too close to call.',
};

/** A clear gap between the players, with both numbers and what each rests on. */
const PLAYER_GAPS: { readonly [Name in PlayerGap]: (stat: Enough<Name>) => string } = {
  lastRead: ({ players: { Matt, Shayne } }) =>
    `Matt's median is ${one(Matt.median)}% (${Matt.stocks} stocks) and Shayne's is ${one(Shayne.median)}% (${Shayne.stocks} stocks)`,
  stockLength: ({ players: { Matt, Shayne } }) =>
    `Matt's median is ${one(Matt.median)} s (${Matt.stocks} stocks) and Shayne's is ${one(Shayne.median)} s (${Shayne.stocks} stocks)`,
  damagePerMatch: ({ onMeter, matches }) =>
    `${one(onMeter.Matt)} on Matt's meter (${matchesOf(matches)}) and ${one(onMeter.Shayne)} on Shayne's (${matchesOf(matches)})`,
  firstLead: ({ players }) => `Matt in ${players.Matt} of the matches and Shayne in ${players.Shayne}`,
  timeAhead: ({ percent, matches }) =>
    `Matt ${one(percent.Matt)}% and Shayne ${one(percent.Shayne)}%, over the same ${matchesOf(matches)}`,
  firstDamage: ({ on }) => `on Matt in ${on.Matt} of the matches and on Shayne in ${on.Shayne}`,
};

function needs({ needs: least, has }: TooFew<number | Readonly<Record<Player, number>>>, order: Order): string {
  return typeof has === 'number'
    ? `Needs ${matchesOf(least)}; this session has ${has}.`
    : `Needs ${least} lost stocks from each player; this session has ${has[order[0]]} and ${has[order[1]]}.`;
}

function wordsFor<Name extends StatName>(name: Name, stats: TimelineStats, order: Order): StatWords | NeedsWords {
  const stat: StatsByName[Name] = stats[name];
  if (!stat.enough) return { enough: false, name: STAT_NAMES[name], needs: needs(stat, order) };
  const shown = stat as Enough<Name>;
  const isClear = (stats.facts.clearPlayerGaps as readonly StatName[]).includes(name);
  const gap = isClear ? PLAYER_GAPS[name as PlayerGap] as (stat: Enough<Name>) => string : null;
  return {
    enough: true,
    name: STAT_NAMES[name],
    count: COUNTS[name](shown),
    notes: [NOTES[name](shown), ...(gap ? [`This gap is clear: ${gap(shown)}.`] : [])],
    underRows: (name === 'lastRead' || name === 'stockLength') && 'rows' in shown ? underRows(name, shown, stats) : [],
  };
}

const NONE = 'No match in this session has a percent timeline, so there are no damage stats.';
const NONE_LEFT = 'That leaves none for damage stats.';

/** What there is, what is left out of it, and that the rest is too few. */
function tooFew(stats: TimelineStats): string {
  const { filmed, used } = stats.facts;
  const out = leftOut(stats);
  return [
    `${filmed} match${filmed === 1 ? '' : 'es'} in this session ${filmed === 1 ? 'has' : 'have'} a percent timeline.`,
    ...out,
    `${out.length === 0 ? "That's" : `That leaves ${used},`} too few for these stats, which need ${MIN_LOST_STOCKS} lost stocks from each player or ${MIN_GAMES} matches.`,
  ].join(' ');
}

/** `order` is the order the page shows the players in. */
export function pageWords(stats: TimelineStats, night: Night, order: Order): PageWords {
  const names = Object.keys(STAT_NAMES) as StatName[];
  const { filmed, used } = stats.facts;
  if (filmed === 0) return { kind: 'none', said: [NONE] };
  if (used === 0) return { kind: 'none', said: [[...leftOut(stats), NONE_LEFT].join(' ')] };
  if (!names.some((name) => stats[name].enough)) return { kind: 'tooFew', said: [tooFew(stats)] };
  return {
    kind: 'stats',
    said: [source(stats, night), ...wholeMatches(stats), ...orderPlayed(stats), clearGaps(stats), readersError(night)],
    stats: Object.fromEntries(names.map((name) => [name, wordsFor(name, stats, order)])) as Record<StatName, StatWords | NeedsWords>,
  };
}
