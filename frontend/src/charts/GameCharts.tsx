// Loads the match log once for a page and hands it to that page's charts.
import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { ErrorState } from '../components/Feedback';
import { getGameLog } from '../lib/api';
import { ChartEmpty } from './frame';
import type { Game } from './gameLog';

export interface GameLog {
  games: Game[] | null;
  error: string | null;
  retry: () => void;
}

export function useGameLog(): GameLog {
  const [games, setGames] = useState<Game[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let active = true;
    setError(null);
    getGameLog()
      .then((loaded) => active && setGames(loaded))
      .catch((e) => active && setError(e instanceof Error ? e.message : 'Could not load the games'));
    return () => {
      active = false;
    };
  }, [attempt]);

  return { games, error, retry: useCallback(() => setAttempt((n) => n + 1), []) };
}

export function WithGames({ log, children }: { log: GameLog; children: (games: Game[]) => ReactNode }) {
  if (log.error) return <ErrorState message={log.error} onRetry={log.retry} />;
  if (!log.games) return <ChartEmpty>Loading games…</ChartEmpty>;
  if (log.games.length === 0) return <ChartEmpty>No games logged yet.</ChartEmpty>;
  return <>{children(log.games)}</>;
}
