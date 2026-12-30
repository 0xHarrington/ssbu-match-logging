// What the percent timelines of one session add up to: eight stats, the gaps
// between the players and between matchups, and the matches one by one.
//
// A last read is the last percent seen before a stock was lost, which can be a
// hit short. The reads never show what caused any damage. A stat shows only from
// a minimum number of lost stocks or matches. A gap is called clear only when it
// holds with any one match left out: `judge` decides that for a gap between two
// numbers, and `isClearShare` for a count of matches.
import type { LinkedPercents, Match, Player } from '../types';
import { byPlayer, leftOutBecause, PLAYERS, readMatch, type LostStock, type MatchReads } from './matchReads';
import { hasEnough, MIN_GAMES } from './minGames';
import {
  drawValues, inUnits, judge, LARGEST_MISS, lowReadAllowance, lowReadsAmong, median, medianByMatch, quantile, rangeOf, SEED,
  type DrawnValue, type Gap, type RawGap,
} from './resample';
import { sessionFacts, type Filmed, type SessionFacts, type SessionReads } from './sessionFacts';
import { rateOf } from './stats';

type PerPlayer<T> = Readonly<Record<Player, T>>;

/** A stat with too little behind it: what it needs, and what the session has. */
export interface TooFew<Has> {
  readonly enough: false;
  readonly needs: number;
  readonly has: Has;
}

// --- Stats counted in stocks ------------------------------------------------

/** Each player needs this many lost stocks, and so does a matchup row. It says
 *  what is shown, never whether a gap is clear. */
export const MIN_LOST_STOCKS = 20;

/** Percents or seconds, with one decimal. */
export interface StockSpread {
  readonly stocks: number;
  readonly median: number;
  /** The middle half runs from `q1` to `q3`. */
  readonly q1: number;
  readonly q3: number;
}

/** One player's lost stocks in one matchup. */
export interface MatchupRow {
  readonly player: Player;
  readonly fighters: PerPlayer<string>;
  readonly stocks: number;
  readonly matches: number;
  readonly median: number;
  /** The median's 95% range when the matches are redrawn at random. */
  readonly lo: number;
  readonly hi: number;
}

export interface StockStat {
  readonly enough: true;
  readonly matches: number;
  readonly players: PerPlayer<StockSpread>;
  /** Matt's median less Shayne's. */
  readonly gap: Gap;
  /** Matt's rows, then Shayne's, each in the order the matchups were played. */
  readonly rows: readonly MatchupRow[];
  /** Each two rows of one player: `a`'s median less `b`'s. */
  readonly rowGaps: ReadonlyArray<{ readonly a: MatchupRow; readonly b: MatchupRow; readonly gap: Gap }>;
}

/** A number taken from every lost stock, in tenths. */
interface StockMeasure {
  readonly of: (stock: LostStock) => number;
  /** Made of percents, so the reader's misses count against its gaps. */
  readonly fromPercents: boolean;
}

const LAST_READ: StockMeasure = { of: ({ lastRead }) => lastRead, fromPercents: true };
const LENGTH: StockMeasure = { of: ({ length }) => length, fromPercents: false };

type StockLists = ReadonlyArray<readonly number[]>;

const listsOf = (matches: readonly MatchReads[], player: Player, { of }: StockMeasure): StockLists =>
  matches.map(({ lost }) => lost[player].map(of));

const less = (a: number | null, b: number | null): number | null => (a === null || b === null ? null : a - b);

/** The gap between two medians, given the same gap in each random draw. */
function medianGap(a: StockLists, b: StockLists, drawn: ReadonlyArray<number | null>, { fromPercents }: StockMeasure): RawGap | null {
  const value = less(median(a.flat()), median(b.flat()));
  const range = rangeOf(drawn);
  if (value === null || range === null) return null;
  // Low reads in the higher of the two could only make the real gap wider.
  const lower = value >= 0 ? b : a;
  return { value, ...range, allowance: fromPercents ? lowReadAllowance(lower.flat()) : 0 };
}

/** Both players' stocks from a drawn match stay together. */
function gapOfPlayers(matches: readonly MatchReads[], measure: StockMeasure): RawGap | null {
  const lists = byPlayer((player) => listsOf(matches, player, measure));
  const medians = byPlayer((player) => medianByMatch(lists[player]));
  const drawn = drawValues(matches.length, SEED, (times) => less(medians.Matt(times), medians.Shayne(times)));
  return medianGap(lists.Matt, lists.Shayne, drawn, measure);
}

/** The matches of two matchups are drawn separately. */
function gapOfLists(a: StockLists, b: StockLists, measure: StockMeasure): RawGap | null {
  const drawnA = drawValues(a.length, SEED, medianByMatch(a));
  const drawnB = drawValues(b.length, SEED + 1, medianByMatch(b));
  return medianGap(a, b, drawnA.map((value, i) => less(value, drawnB[i])), measure);
}

const matchupKey = ({ Matt, Shayne }: PerPlayer<string>): string => `${Matt}|${Shayne}`;

const inMatchup = (matches: readonly MatchReads[], key: string): MatchReads[] =>
  matches.filter(({ fighters }) => matchupKey(fighters) === key);

function matchupRows(matches: readonly MatchReads[], player: Player, measure: StockMeasure): MatchupRow[] {
  return [...new Set(matches.map(({ fighters }) => matchupKey(fighters)))].flatMap((key) => {
    const group = inMatchup(matches, key);
    const lists = listsOf(group, player, measure);
    const stocks = lists.flat();
    const middle = median(stocks);
    const range = rangeOf(drawValues(group.length, SEED, medianByMatch(lists)));
    if (stocks.length < MIN_LOST_STOCKS || middle === null || range === null) return [];
    return [{
      player,
      fighters: group[0].fighters,
      stocks: stocks.length,
      matches: group.length,
      median: inUnits(middle),
      lo: inUnits(range.lo),
      hi: inUnits(range.hi),
    }];
  });
}

function gapsBetween(rows: readonly MatchupRow[], matches: readonly MatchReads[], measure: StockMeasure): StockStat['rowGaps'] {
  return rows.flatMap((a, i) =>
    rows.slice(i + 1).map((b) => {
      const [keyA, keyB] = [matchupKey(a.fighters), matchupKey(b.fighters)];
      const lists = (kept: readonly MatchReads[], key: string) => listsOf(inMatchup(kept, key), a.player, measure);
      const both = [...inMatchup(matches, keyA), ...inMatchup(matches, keyB)];
      return { a, b, gap: judge(both, (kept) => gapOfLists(lists(kept, keyA), lists(kept, keyB), measure)) };
    }),
  );
}

function spreadOf(values: readonly number[]): StockSpread {
  const at = (q: number) => inUnits(quantile(values, q) ?? 0);
  return { stocks: values.length, median: at(0.5), q1: at(0.25), q3: at(0.75) };
}

function stockStat(used: readonly MatchReads[], measure: StockMeasure): StockStat | TooFew<PerPlayer<number>> {
  const values = byPlayer((player) => listsOf(used, player, measure).flat());
  const has = byPlayer((player) => values[player].length);
  if (PLAYERS.some((player) => has[player] < MIN_LOST_STOCKS)) return { enough: false, needs: MIN_LOST_STOCKS, has };
  const rows = byPlayer((player) => matchupRows(used, player, measure));
  return {
    enough: true,
    matches: used.length,
    players: byPlayer((player) => spreadOf(values[player])),
    gap: judge(used, (kept) => gapOfPlayers(kept, measure)),
    rows: PLAYERS.flatMap((player) => rows[player]),
    rowGaps: PLAYERS.flatMap((player) => gapsBetween(rows[player], used, measure)),
  };
}

// --- Stats counted in matches -----------------------------------------------

/** A number of matches, against what chance alone would give. */
export interface Count {
  readonly count: number;
  readonly of: number;
  /** The share's 95% range, in percent. */
  readonly lo: number;
  readonly hi: number;
  /** The share chance alone would give, and that many matches of `of`. */
  readonly chancePercent: number;
  readonly chanceCount: number;
  /** By `isClearShare`. */
  readonly clear: boolean;
}

/** What a match of three stocks each does when every stock is a coin flip. Being
 *  a stock up helps, so the first two are not even chances. */
const FIRST_LEADER_WINS = 11 / 16;
const LEAD_CHANGES = 1 / 4;
const COMEBACK = 3 / 16;
const EVEN = 1 / 2;

function missesChance(count: number, of: number, chancePercent: number): boolean {
  const { lo, hi } = rateOf(count, of);
  return lo > chancePercent || hi < chancePercent;
}

/** Whether the share's whole range misses what chance would give, with every
 *  match in and with any one left out, whether it counted or not. */
const isClearShare = (count: number, of: number, chancePercent: number): boolean =>
  missesChance(count, of, chancePercent) &&
  (count === 0 || missesChance(count - 1, of - 1, chancePercent)) &&
  (count === of || missesChance(count, of - 1, chancePercent));

function countOf(count: number, of: number, chance: number): Count {
  const { lo, hi } = rateOf(count, of);
  const chancePercent = 100 * chance;
  return {
    count,
    of,
    lo: inUnits(10 * lo),
    hi: inUnits(10 * hi),
    chancePercent,
    chanceCount: Math.round(of * chance),
    clear: isClearShare(count, of, chancePercent),
  };
}

interface MatchStat {
  readonly enough: true;
  readonly matches: number;
}

export interface DamagePerMatch extends MatchStat {
  /** All the damage read on each player's own meter, whatever caused it. */
  readonly onMeter: PerPlayer<number>;
  /** Matt's less Shayne's. */
  readonly gap: Gap;
}

export interface FirstLead extends MatchStat {
  /** The matches in which each player went ahead on stocks first. */
  readonly players: PerPlayer<number>;
  /** The matches in which nobody was ahead before the last lost stock. */
  readonly nobody: number;
  /** Matt's share of the matches somebody led. */
  readonly mattShare: Count;
  /** Of the matches somebody led, those won by the player who led first. */
  readonly leaderWon: Count;
}

export interface TimeAhead extends MatchStat {
  /** From the start of each match to its last lost stock, added up. */
  readonly clockSec: number;
  readonly percent: Readonly<Record<Player | 'level', number>>;
  /** Matt's share less Shayne's, in percentage points. */
  readonly gap: Gap;
}

export interface LeadChanges extends MatchStat {
  readonly changed: Count;
}

export interface Comebacks extends MatchStat {
  /** The matches won by the player who was first down to a last stock while the
   *  other had two or more, whichever it was. */
  readonly won: Count;
}

export interface FirstDamage extends MatchStat {
  /** The matches in which each player's meter moved first. */
  readonly on: PerPlayer<number>;
  /** Within a second of each other, or neither meter moved. */
  readonly tooClose: number;
  /** Matt's share of the matches that weren't too close. */
  readonly mattShare: Count;
}

const sum = (values: readonly number[]): number => values.reduce((total, value) => total + value, 0);

/** Two numbers a match, and the gap between them over any set of matches. */
function gapOverMatches(matches: number, gap: DrawnValue, allowance: number): RawGap | null {
  const value = gap(new Uint16Array(matches).fill(1));
  const range = rangeOf(drawValues(matches, SEED, gap));
  return value === null || range === null ? null : { value, ...range, allowance };
}

const drawnSum = (values: readonly number[], drawn: Uint16Array): number =>
  values.reduce((total, value, i) => total + value * drawn[i], 0);

const damagePerMatchOf = (matches: readonly MatchReads[], player: Player): number =>
  sum(matches.map(({ damage }) => damage[player])) / matches.length;

/** A missed last hit is missing from the total too, so the same one read in six
 *  may be short by the largest miss, spread over the matches. */
function damageGap(matches: readonly MatchReads[]): RawGap | null {
  if (matches.length === 0) return null;
  const damage = byPlayer((player) => matches.map((match) => match.damage[player]));
  const lower = damagePerMatchOf(matches, 'Shayne') < damagePerMatchOf(matches, 'Matt') ? 'Shayne' : 'Matt';
  const reads = sum(matches.map(({ lost }) => lost[lower].length));
  const allowance = (lowReadsAmong(reads) * LARGEST_MISS) / matches.length;
  const gap: DrawnValue = (drawn) =>
    drawnSum(damage.Matt, drawn) / matches.length - drawnSum(damage.Shayne, drawn) / matches.length;
  return gapOverMatches(matches.length, gap, allowance);
}

/** Tenths of a second each player was ahead in a match. */
const timeAheadIn = ({ lead }: MatchReads, player: Player): number =>
  sum((lead?.spans ?? []).filter(({ ahead }) => ahead === player).map(({ from, to }) => to - from));

const clockOf = ({ lead }: MatchReads): number => lead?.clock ?? 0;

/** In tenths of a percentage point. */
function timeAheadGap(matches: readonly MatchReads[]): RawGap | null {
  const ahead = byPlayer((player) => matches.map((match) => timeAheadIn(match, player)));
  const clocks = matches.map(clockOf);
  const gap: DrawnValue = (drawn) => {
    const clock = drawnSum(clocks, drawn);
    if (clock === 0) return null;
    return (1000 * drawnSum(ahead.Matt, drawn)) / clock - (1000 * drawnSum(ahead.Shayne, drawn)) / clock;
  };
  return gapOverMatches(matches.length, gap, 0);
}

function damagePerMatch(whole: readonly MatchReads[]): DamagePerMatch {
  return {
    enough: true,
    matches: whole.length,
    onMeter: byPlayer((player) => inUnits(damagePerMatchOf(whole, player))),
    gap: judge(whole, damageGap),
  };
}

function firstLead(whole: readonly MatchReads[]): FirstLead {
  const players = byPlayer((player) => whole.filter(({ lead }) => lead?.first === player).length);
  const led = players.Matt + players.Shayne;
  const won = whole.filter(({ lead, winner }) => lead !== null && lead.first === winner).length;
  return {
    enough: true,
    matches: whole.length,
    players,
    nobody: whole.length - led,
    mattShare: countOf(players.Matt, led, EVEN),
    leaderWon: countOf(won, led, FIRST_LEADER_WINS),
  };
}

function timeAhead(whole: readonly MatchReads[]): TimeAhead {
  const clock = sum(whole.map(clockOf));
  const ahead = byPlayer((player) => sum(whole.map((match) => timeAheadIn(match, player))));
  const percent = (time: number) => inUnits((1000 * time) / clock);
  return {
    enough: true,
    matches: whole.length,
    clockSec: inUnits(clock),
    percent: { Matt: percent(ahead.Matt), Shayne: percent(ahead.Shayne), level: percent(clock - ahead.Matt - ahead.Shayne) },
    gap: judge(whole, timeAheadGap),
  };
}

function leadChanges(whole: readonly MatchReads[]): LeadChanges {
  const changed = whole.filter(({ lead }) => lead?.changed).length;
  return { enough: true, matches: whole.length, changed: countOf(changed, whole.length, LEAD_CHANGES) };
}

function comebacks(whole: readonly MatchReads[]): Comebacks {
  const won = whole.filter(({ lead, winner }) => lead !== null && lead.firstDown === winner).length;
  return { enough: true, matches: whole.length, won: countOf(won, whole.length, COMEBACK) };
}

function firstDamage(used: readonly MatchReads[]): FirstDamage {
  const on = byPlayer((player) => used.filter((match) => match.firstDamage === player).length);
  const decided = on.Matt + on.Shayne;
  return {
    enough: true,
    matches: used.length,
    on,
    tooClose: used.length - decided,
    mattShare: countOf(on.Matt, decided, EVEN),
  };
}

const ifEnough = <T>(matches: readonly MatchReads[], stat: (matches: readonly MatchReads[]) => T): T | TooFew<number> =>
  hasEnough(matches.length) ? stat(matches) : { enough: false, needs: MIN_GAMES, has: matches.length };

// --- The session ------------------------------------------------------------

/** One match as the page draws it. Times are seconds since reading began. */
export interface MatchSummary {
  readonly matchId: string;
  /** As the log has it. */
  readonly datetime: string;
  readonly stage: string;
  readonly fighters: PerPlayer<string>;
  readonly seconds: number;
  readonly endSeen: boolean;
  /** Counts towards the stats about whole matches. */
  readonly whole: boolean;
  /** Read on each player's own meter. Up to the last read when not whole. */
  readonly damage: PerPlayer<number>;
  /** Whose meter moved first. Null when it was too close to call. */
  readonly firstDamage: Player | null;
  /** Null when the match isn't whole. The spans end at the last lost stock. */
  readonly lead: {
    readonly spans: ReadonlyArray<{ readonly from: number; readonly to: number; readonly ahead: Player | null }>;
    readonly first: Player | null;
    readonly changed: boolean;
  } | null;
}

function summaryOf({ lead, logged, seconds, damage, ...match }: MatchReads): MatchSummary {
  return {
    matchId: match.matchId,
    datetime: logged.datetime,
    stage: logged.stage,
    fighters: match.fighters,
    seconds: inUnits(seconds),
    endSeen: match.endSeen,
    whole: match.whole,
    damage: byPlayer((player) => inUnits(damage[player])),
    firstDamage: match.firstDamage,
    lead: lead && {
      spans: lead.spans.map(({ from, to, ahead }) => ({ from: inUnits(from), to: inUnits(to), ahead })),
      first: lead.first,
      changed: lead.changed,
    },
  };
}

export interface StatsByName {
  readonly lastRead: StockStat | TooFew<PerPlayer<number>>;
  readonly stockLength: StockStat | TooFew<PerPlayer<number>>;
  readonly damagePerMatch: DamagePerMatch | TooFew<number>;
  readonly firstLead: FirstLead | TooFew<number>;
  readonly timeAhead: TimeAhead | TooFew<number>;
  readonly leadChanges: LeadChanges | TooFew<number>;
  readonly comebacks: Comebacks | TooFew<number>;
  readonly firstDamage: FirstDamage | TooFew<number>;
}

export type StatName = keyof StatsByName;

/** The stats that set the two players against each other, in the page's order. */
const PLAYER_GAPS = ['lastRead', 'stockLength', 'damagePerMatch', 'firstLead', 'timeAhead', 'firstDamage'] as const;
export type PlayerGap = (typeof PLAYER_GAPS)[number];

export interface TimelineStats extends StatsByName {
  readonly facts: SessionFacts & {
    /** Where the gap between Matt and Shayne is clear. */
    readonly clearPlayerGaps: readonly PlayerGap[];
  };
  /** Every match that counts, in the order they were played. */
  readonly matches: readonly MatchSummary[];
}

function clearPlayerGapsIn(stats: StatsByName): PlayerGap[] {
  return PLAYER_GAPS.filter((name) => {
    const stat = stats[name];
    if (!stat.enough) return false;
    return 'gap' in stat ? stat.gap.clear : stat.mattShare.clear;
  });
}

/** The matches with a timeline and a row in the log, in any order. */
function filmedIn(percents: readonly LinkedPercents[], matches: readonly Match[]): Filmed[] {
  const rows = new Map(matches.map((match) => [match.match_id, match]));
  return percents.flatMap((linked) => {
    const logged = rows.get(linked.matchId);
    return logged ? [{ linked, logged }] : [];
  });
}

/** The filmed matches in the order they were played, and what was read in
 *  those that count. */
function readSession(percents: readonly LinkedPercents[], matches: readonly Match[]): SessionReads {
  const filmed = filmedIn(percents, matches)
    .sort((a, b) => a.linked.timeline.startedAt - b.linked.timeline.startedAt);
  const used = filmed
    .filter(({ linked }) => leftOutBecause(linked).length === 0)
    .map(({ linked, logged }) => readMatch(linked, logged));
  return { logged: matches.length, unmatched: percents.length - filmed.length, filmed, used };
}

/** `timelineStats(…).matches` on its own, which is quick. */
export const sessionMatches = (percents: readonly LinkedPercents[], matches: readonly Match[]): MatchSummary[] =>
  readSession(percents, matches).used.map(summaryOf);

/** `timelineStats(…).facts.filmed` on its own, which is quick. */
export const filmedCount = (percents: readonly LinkedPercents[], matches: readonly Match[]): number =>
  filmedIn(percents, matches).length;

/** Everything a page of damage stats shows for one session, from its timelines
 *  and its rows in the log, in any order. The random draws take a moment, so
 *  call it once for each session loaded and not on every render. */
export function timelineStats(percents: readonly LinkedPercents[], matches: readonly Match[]): TimelineStats {
  const session = readSession(percents, matches);
  const { used } = session;
  const whole = used.filter((match) => match.whole);
  const stats: StatsByName = {
    lastRead: stockStat(used, LAST_READ),
    stockLength: stockStat(used, LENGTH),
    damagePerMatch: ifEnough(whole, damagePerMatch),
    firstLead: ifEnough(whole, firstLead),
    timeAhead: ifEnough(whole, timeAhead),
    leadChanges: ifEnough(whole, leadChanges),
    comebacks: ifEnough(whole, comebacks),
    firstDamage: ifEnough(used, firstDamage),
  };
  return {
    ...stats,
    facts: { ...sessionFacts(session), clearPlayerGaps: clearPlayerGapsIn(stats) },
    matches: used.map(summaryOf),
  };
}
