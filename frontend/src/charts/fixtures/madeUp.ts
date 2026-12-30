// Small made-up matches in the reader's own form, for tests.
import type { MatchPercents, SidePercents } from '../../capture/percentTimeline';
import type { LinkedPercents, Match, Player } from '../../types';

/** Seconds since the match began, and the percent from then on. */
type Read = readonly [number, number];

export interface MadeUpStock {
  readonly reads: readonly Read[];
  /** Missing for the last stock, which has no return to 0.0. */
  readonly lostAt?: number;
}

/** A lost stock's 0.0 is read this long after its last digits. */
const RETURN_SEC = 1.4;

export function meter(startedAt: number, lastSeenAt: number, stocks: readonly MadeUpStock[]): SidePercents {
  const at = (sec: number) => startedAt + sec;
  const lastOf = ({ reads }: MadeUpStock) => (reads.length ? reads[reads.length - 1][1] : 0);
  return {
    points: [
      [at(0), 0] as const,
      ...stocks.flatMap((stock) => [
        ...stock.reads.map(([sec, percent]) => [at(sec), percent] as const),
        // A stock lost at 0.0 comes back at 0.0, which is no change.
        ...(stock.lostAt !== undefined && lastOf(stock) > 0 ? [[at(stock.lostAt + RETURN_SEC), 0] as const] : []),
      ]),
    ],
    knockouts: stocks.flatMap((stock) =>
      stock.lostAt === undefined ? [] : [{ at: at(stock.lostAt), percent: lastOf(stock) }],
    ),
    lastSeenAt: at(lastSeenAt),
  };
}

export interface MadeUpMatch {
  readonly id?: string;
  readonly startedAt?: number;
  readonly Matt: { readonly stocks: readonly MadeUpStock[]; readonly lastSeenAt: number };
  readonly Shayne: { readonly stocks: readonly MadeUpStock[]; readonly lastSeenAt: number };
  readonly flags?: Partial<Pick<MatchPercents, 'joinedLate' | 'interrupted' | 'endSeen'>>;
  readonly sidesSure?: boolean;
  readonly winner?: Player;
  readonly stocksLeft?: number | null;
  readonly fighters?: Readonly<Record<Player, string>>;
}

/** The match as its timeline and as its log row. Matt is on the left. */
export function madeUp(match: MadeUpMatch): { linked: LinkedPercents; logged: Match } {
  const { id = 'm', startedAt = 1000, winner = 'Matt', fighters = { Matt: 'Fox', Shayne: 'Snake' } } = match;
  const { Matt, Shayne, flags, sidesSure = true, stocksLeft = null } = match;
  return {
    linked: {
      matchId: id,
      mattSide: 'left',
      sidesSure,
      timeline: {
        startedAt,
        endedAt: startedAt + Math.max(Matt.lastSeenAt, Shayne.lastSeenAt),
        joinedLate: false,
        interrupted: false,
        endSeen: true,
        ...flags,
        sides: [
          meter(startedAt, Matt.lastSeenAt, Matt.stocks),
          meter(startedAt, Shayne.lastSeenAt, Shayne.stocks),
        ],
      },
    },
    logged: {
      match_id: id,
      datetime: 'Wed, 23 Dec 2026 21:53:12 GMT',
      matt_character: fighters.Matt,
      shayne_character: fighters.Shayne,
      winner,
      stage: 'Battlefield',
      stocks_remaining: stocksLeft,
    },
  };
}
