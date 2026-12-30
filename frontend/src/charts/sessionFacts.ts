// What a page of session stats says about the session itself: which matches the
// numbers come from, and what else could explain them. Facts, not sentences.
import type { LinkedPercents, Match, Player } from '../types';
import { byPlayer, leftOutBecause, type LeftOutWhy, type MatchReads, type NotWholeWhy } from './matchReads';

/** A match with a timeline, and its row in the log. */
export interface Filmed {
  readonly linked: LinkedPercents;
  readonly logged: Match;
}

export interface MainFighter {
  readonly fighter: string;
  /** Of the matches that count, those played with this fighter. */
  readonly matches: number;
  readonly of: number;
  /** In three quarters of them or more. */
  readonly mostly: boolean;
}

export interface SessionFacts {
  /** Games in the log, those with a timeline, and those whose timeline counts. */
  readonly logged: number;
  readonly filmed: number;
  readonly used: number;
  /** Timelines whose match isn't among the logged games given. They are in no
   *  other count. */
  readonly unmatched: number;
  /** The filmed matches that count for nothing. */
  readonly leftOut: ReadonlyArray<{ readonly matchId: string; readonly why: readonly LeftOutWhy[] }>;
  /** The matches that stats about whole matches rest on, and who won them. */
  readonly whole: { readonly matches: number; readonly wins: Readonly<Record<Player, number>> };
  /** The other matches that count, with the winner in the log. */
  readonly notWhole: ReadonlyArray<{ readonly matchId: string; readonly why: NotWholeWhy; readonly winner: string }>;
  /** Null when no match counts. */
  readonly mainFighter: Readonly<Record<Player, MainFighter | null>>;
  /** A player's fighters in the matches that count, in the order they were
   *  played, when there were several and none came back: then a gap between two
   *  fighters is also a gap between earlier and later in the night. Null
   *  otherwise. */
  readonly fighterBlocks: Readonly<Record<Player, readonly string[] | null>>;
}

const MOSTLY = 0.75;

function mainFighterOf(used: readonly MatchReads[], player: Player): MainFighter | null {
  const names = used.map(({ fighters }) => fighters[player]);
  const counts = [...new Set(names)].map((fighter) => ({
    fighter,
    matches: names.filter((name) => name === fighter).length,
  }));
  if (counts.length === 0) return null;
  const main = counts.reduce((most, next) => (next.matches > most.matches ? next : most));
  return { ...main, of: used.length, mostly: main.matches >= MOSTLY * used.length };
}

function blocksOf(used: readonly MatchReads[], player: Player): string[] | null {
  const names = used.map(({ fighters }) => fighters[player]);
  const runs = names.filter((name, i) => i === 0 || name !== names[i - 1]);
  return runs.length > 1 && new Set(runs).size === runs.length ? runs : null;
}

/** The matches of a session with a timeline, and what was read in those that count. */
export interface SessionReads {
  readonly logged: number;
  readonly unmatched: number;
  /** These two are in the order the matches were played. */
  readonly filmed: readonly Filmed[];
  readonly used: readonly MatchReads[];
}

export function sessionFacts({ logged, unmatched, filmed, used }: SessionReads): SessionFacts {
  const whole = used.filter((match) => match.whole);
  return {
    logged,
    filmed: filmed.length,
    used: used.length,
    unmatched,
    leftOut: filmed
      .map(({ linked }) => ({ matchId: linked.matchId, why: leftOutBecause(linked) }))
      .filter(({ why }) => why.length > 0),
    whole: {
      matches: whole.length,
      wins: byPlayer((player) => whole.filter(({ winner }) => winner === player).length),
    },
    notWhole: used.flatMap(({ matchId, notWhole, logged: { winner } }) =>
      notWhole ? [{ matchId, why: notWhole, winner }] : [],
    ),
    mainFighter: byPlayer((player) => mainFighterOf(used, player)),
    fighterBlocks: byPlayer((player) => blocksOf(used, player)),
  };
}
