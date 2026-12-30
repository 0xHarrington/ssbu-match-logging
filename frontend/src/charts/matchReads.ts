// What one match's percent timeline adds to the session's stats.
//
// `damageStory` decides what the reads may claim; this turns its lines into lost
// stocks, damage and who was ahead. Seconds and percents are whole tenths, and
// seconds count from when reading began.
import { OUTLIVES_SEC, STOCKS_PER_PLAYER } from '../capture/percentTimeline';
import type { LinkedPercents, Match, Player } from '../types';
import { contradiction, damageStory, type DamageLine, type DamageStory } from './damage';
import { opponentOf } from './gameLog';
import { tenths } from './resample';

export const PLAYERS: readonly Player[] = ['Matt', 'Shayne'];

export const byPlayer = <T>(of: (player: Player) => T): Record<Player, T> => ({
  Matt: of('Matt'),
  Shayne: of('Shayne'),
});

/** Two times no further apart than this are the same moment. */
const SAME_MOMENT = tenths(OUTLIVES_SEC);

// --- What a timeline may be used for ----------------------------------------

export type LeftOutWhy = 'joinedLate' | 'interrupted' | 'sidesNotRead';

/** Why a timeline can't count for anything. Empty when it can: a stock may have
 *  gone unseen, or the stocks may be the other player's. */
export function leftOutBecause({ timeline, sidesSure }: LinkedPercents): LeftOutWhy[] {
  return [
    ...(timeline.joinedLate ? (['joinedLate'] as const) : []),
    ...(timeline.interrupted ? (['interrupted'] as const) : []),
    ...(sidesSure ? [] : (['sidesNotRead'] as const)),
  ];
}

export type NotWholeWhy = 'endNotSeen' | 'noWinner' | 'disagreesWithLog';

/** Why a match can't count towards stats about whole matches, or null. */
function notWholeBecause(story: DamageStory, logged: Match): NotWholeWhy | null {
  if (!story.endSeen) return 'endNotSeen';
  if (story.winner === null) return 'noWinner';
  return contradiction(story, logged) ? 'disagreesWithLog' : null;
}

// --- Stocks and damage ------------------------------------------------------

export interface LostStock {
  /** The last percent read before the stock was lost, which can be a hit short. */
  readonly lastRead: number;
  /** From the knockout before, or the start of the reads, to its own end. */
  readonly length: number;
  readonly endedAt: number;
}

// The times come from `lost`. `stocks[i].until` is where the line drops, which
// is about 1.4 s after the knockout when the last hit was read only once.
function lostStocks({ lost }: DamageLine): LostStock[] {
  const ends = lost.map(([at]) => tenths(at));
  return lost.map(([, percent], i) => ({
    lastRead: tenths(percent),
    length: ends[i] - (i === 0 ? 0 : ends[i - 1]),
    endedAt: ends[i],
  }));
}

/** Every rise on a meter, added up, in lost stocks or not. A fall adds nothing. */
function damageOn({ stocks }: DamageLine): number {
  return stocks
    .map(({ steps }) => steps.map(([, percent]) => tenths(percent)))
    .flatMap((percents) => percents.map((percent, i) => Math.max(0, percent - (i === 0 ? 0 : percents[i - 1]))))
    .reduce((sum, rise) => sum + rise, 0);
}

/** Whose meter left 0.0 first. Null when it was at the same moment, or neither. */
function firstDamageOn(lines: DamageStory['lines']): Player | null {
  const at = byPlayer((player) => {
    const first = lines[player].steps.find(([, percent]) => percent > 0);
    return first ? tenths(first[0]) : Infinity;
  });
  if (at.Matt === at.Shayne || Math.abs(at.Matt - at.Shayne) <= SAME_MOMENT) return null;
  return at.Matt < at.Shayne ? 'Matt' : 'Shayne';
}

// --- The lead ---------------------------------------------------------------

/** A stretch of a match, and who had lost fewer stocks. Null for nobody. */
export interface LeadSpan {
  readonly from: number;
  readonly to: number;
  readonly ahead: Player | null;
}

export interface Lead {
  /** Up to the last lost stock. */
  readonly spans: readonly LeadSpan[];
  /** Who went ahead first, and whether the lead passed to the other player
   *  later. The knockout that ends the match counts for neither: it is the
   *  result, and nobody then holds a lead. */
  readonly first: Player | null;
  readonly changed: boolean;
  /** Who was first down to a last stock while the other had two or more. */
  readonly firstDown: Player | null;
  /** When the last stock was lost. */
  readonly clock: number;
}

interface LossEvent {
  readonly at: number;
  readonly losers: readonly Player[];
}

/** Lost stocks in time order. One from each player at the same moment are one
 *  event, so that the lead never passes through the state in between. */
function lossEvents(lost: Readonly<Record<Player, readonly LostStock[]>>): LossEvent[] {
  return PLAYERS.flatMap((player) => lost[player].map(({ endedAt }) => ({ at: endedAt, losers: [player] })))
    .sort((a, b) => a.at - b.at)
    .reduce<LossEvent[]>((events, { at, losers: [player] }) => {
      const last = events[events.length - 1];
      const joins = last && last.losers.length === 1 && last.losers[0] !== player && at - last.at <= SAME_MOMENT;
      return joins
        ? [...events.slice(0, -1), { at: last.at, losers: [...last.losers, player] }]
        : [...events, { at, losers: [player] }];
    }, []);
}

type StocksLost = Readonly<Record<Player, number>>;

function aheadWith({ Matt, Shayne }: StocksLost): Player | null {
  if (Matt === Shayne) return null;
  return Matt < Shayne ? 'Matt' : 'Shayne';
}

const isDownToLast = (lost: StocksLost, player: Player): boolean =>
  lost[player] === STOCKS_PER_PLAYER - 1 && lost[opponentOf(player)] < STOCKS_PER_PLAYER - 1;

function spansOf(events: readonly LossEvent[], after: ReadonlyArray<Player | null>): LeadSpan[] {
  return events.reduce<LeadSpan[]>((spans, { at }, i) => {
    const ahead = i === 0 ? null : after[i - 1];
    const last = spans[spans.length - 1];
    return last && last.ahead === ahead
      ? [...spans.slice(0, -1), { ...last, to: at }]
      : [...spans, { from: last ? last.to : 0, to: at, ahead }];
  }, []);
}

/** For a whole match only: its last event is taken as the end. */
function leadOf(lost: Readonly<Record<Player, readonly LostStock[]>>): Lead {
  const events = lossEvents(lost);
  const counts = events.map((_, i) =>
    byPlayer((player) => events.slice(0, i + 1).filter(({ losers }) => losers.includes(player)).length),
  );
  const after = counts.map(aheadWith);
  const leaders = after.slice(0, -1).filter((player) => player !== null);
  const down = counts.map((count) => PLAYERS.find((player) => isDownToLast(count, player)));
  return {
    spans: spansOf(events, after),
    first: leaders[0] ?? null,
    changed: leaders.some((player) => player !== leaders[0]),
    firstDown: down.find((player) => player !== undefined) ?? null,
    clock: events[events.length - 1].at,
  };
}

// --- One match --------------------------------------------------------------

export interface MatchReads {
  readonly matchId: string;
  readonly logged: Match;
  readonly fighters: Readonly<Record<Player, string>>;
  readonly seconds: number;
  readonly endSeen: boolean;
  /** Seen to its end, with a winner that agrees with the log. */
  readonly whole: boolean;
  readonly notWhole: NotWholeWhy | null;
  /** By the percents. Null when they don't settle it. */
  readonly winner: Player | null;
  readonly lost: Readonly<Record<Player, readonly LostStock[]>>;
  /** On each player's own meter, whatever caused it. */
  readonly damage: Readonly<Record<Player, number>>;
  readonly firstDamage: Player | null;
  /** Null unless the match is whole. */
  readonly lead: Lead | null;
}

export const fightersIn = (logged: Match): Record<Player, string> => ({
  Matt: logged.matt_character,
  Shayne: logged.shayne_character,
});

/** Only for a timeline that `leftOutBecause` has nothing against. */
export function readMatch(linked: LinkedPercents, logged: Match): MatchReads {
  const story = damageStory(linked);
  const notWhole = notWholeBecause(story, logged);
  const lost = byPlayer((player) => lostStocks(story.lines[player]));
  return {
    matchId: linked.matchId,
    logged,
    fighters: fightersIn(logged),
    seconds: tenths(story.seconds),
    endSeen: story.endSeen,
    whole: notWhole === null,
    notWhole,
    winner: story.winner,
    lost,
    damage: byPlayer((player) => damageOn(story.lines[player])),
    firstDamage: firstDamageOn(story.lines),
    lead: notWhole === null ? leadOf(lost) : null,
  };
}
