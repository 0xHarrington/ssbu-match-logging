import type { Match } from '../types';

export interface MatchupRecord {
  games: number;
  shayneWins: number;
  mattWins: number;
}

/** One fighter pairing's record within a list of matches, or null if unplayed. */
export function tallyMatchup(
  matches: Match[],
  shayneChar: string,
  mattChar: string,
): MatchupRecord | null {
  const played = matches.filter(
    (m) => m.shayne_character === shayneChar && m.matt_character === mattChar,
  );
  if (played.length === 0) return null;
  return {
    games: played.length,
    shayneWins: played.filter((m) => m.winner === 'Shayne').length,
    mattWins: played.filter((m) => m.winner === 'Matt').length,
  };
}
