// The match log as the charts read it: every game, oldest first.
import type { Player } from '../types';

/** GET /api/game_log: column arrays with names replaced by list indexes. */
export interface GameLogPayload {
  fighters: string[];
  stages: string[];
  sessions: string[];
  games: {
    t: number[];
    matt: number[];
    shayne: number[];
    matt_won: number[];
    stocks: Array<number | null>;
    stage: number[];
    session: number[];
  };
}

export interface Game {
  /** 1 for the first game ever logged. */
  n: number;
  /** Minutes from 1970 on the logged wall clock. Read it back as UTC. */
  t: number;
  matt: string;
  shayne: string;
  winner: Player;
  /** Stocks the winner had left. */
  stocks: number | null;
  stage: string;
  session: string;
}

export function decodeGameLog({ fighters, stages, sessions, games }: GameLogPayload): Game[] {
  return games.t.map((t, i) => ({
    n: i + 1,
    t,
    matt: fighters[games.matt[i]],
    shayne: fighters[games.shayne[i]],
    winner: games.matt_won[i] ? 'Matt' : 'Shayne',
    stocks: games.stocks[i],
    stage: stages[games.stage[i]],
    session: sessions[games.session[i]],
  }));
}

export const fighterOf = (game: Game, player: Player): string =>
  player === 'Matt' ? game.matt : game.shayne;

export const opponentOf = (player: Player): Player => (player === 'Matt' ? 'Shayne' : 'Matt');

export const wonBy = (game: Game, player: Player): boolean => game.winner === player;

/** The logged wall-clock time, to be read with the UTC getters. */
export const clock = (t: number): Date => new Date(t * 60000);
