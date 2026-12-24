// useMatchup — the record for the fighters currently picked in the log card.
//
// All-time and last-50 come from /api/matchup_stats; this-session is tallied
// from the live match list. Refetches when either pick changes or when the
// match list does (after a log/edit/undo).
import { useEffect, useMemo, useState } from 'react';
import { getMatchupStats } from '../lib/api';
import { tallyMatchup, type MatchupRecord } from './matchupRecord';
import type { Match } from '../types';

export interface Matchup {
  shayneChar: string;
  mattChar: string;
  /** 'ready' covers a background refetch of the same pairing. */
  status: 'loading' | 'ready' | 'error';
  allTime: MatchupRecord | null;
  last50: MatchupRecord | null;
  thisSession: MatchupRecord | null;
}

interface Fetched {
  shayneChar: string;
  mattChar: string;
  status: 'ready' | 'error';
  allTime: MatchupRecord | null;
  last50: MatchupRecord | null;
}

export function useMatchup(shayneChar: string, mattChar: string, matches: Match[]): Matchup {
  const [fetched, setFetched] = useState<Fetched | null>(null);

  useEffect(() => {
    if (!shayneChar || !mattChar) return;
    let active = true;
    getMatchupStats(shayneChar, mattChar, 50)
      .then((mu) => {
        if (!active) return;
        setFetched({
          shayneChar,
          mattChar,
          status: 'ready',
          allTime: { games: mu.total_games, shayneWins: mu.shayne_wins, mattWins: mu.matt_wins },
          last50: mu.recent_n
            ? { games: mu.recent_n.games, shayneWins: mu.recent_n.shayne_wins, mattWins: mu.recent_n.matt_wins }
            : null,
        });
      })
      .catch(() => {
        if (active) setFetched({ shayneChar, mattChar, status: 'error', allTime: null, last50: null });
      });
    return () => {
      active = false;
    };
  }, [shayneChar, mattChar, matches]);

  const thisSession = useMemo(
    () => tallyMatchup(matches, shayneChar, mattChar),
    [matches, shayneChar, mattChar],
  );

  // Never show the previous pairing's numbers under the new pairing's names.
  const current =
    fetched?.shayneChar === shayneChar && fetched.mattChar === mattChar ? fetched : null;

  return {
    shayneChar,
    mattChar,
    status: current?.status ?? 'loading',
    allTime: current?.allTime ?? null,
    last50: current?.last50 ?? null,
    thisSession,
  };
}
