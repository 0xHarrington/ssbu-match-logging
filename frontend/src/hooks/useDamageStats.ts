// Loads one session's timelines and log and works out its damage stats, once.
import { useEffect, useState } from 'react';
import { timelineStats, type TimelineStats } from '../charts/timelineStats';
import { getMatches, getSession, getSessionPercents } from '../lib/api';

/** The most the server gives at once, and more than any session has. */
const EVERY_MATCH = 200;

export interface DamageStats {
  readonly stats: TimelineStats;
  /** "2026-12-23 20:53:37" */
  readonly startedOn: string;
}

type Loaded =
  | { readonly state: 'loading' }
  | { readonly state: 'failed'; readonly message: string }
  | ({ readonly state: 'ready' } & DamageStats);

async function load(sessionId: string): Promise<DamageStats> {
  const [session, percents, { matches }] = await Promise.all([
    getSession(sessionId),
    getSessionPercents(sessionId),
    getMatches({ sessionId, limit: EVERY_MATCH }),
  ]);
  if (!session.start_time) {
    // An unknown session is answered as a success over HTTP.
    const { message } = session as { message?: string };
    throw new Error(message ?? 'Session not found');
  }
  return { stats: timelineStats(percents, matches), startedOn: session.start_time };
}

export function useDamageStats(sessionId: string): { loaded: Loaded; retry: () => void } {
  const [loaded, setLoaded] = useState<Loaded>({ state: 'loading' });
  const [tries, setTries] = useState(0);

  useEffect(() => {
    let active = true;
    setLoaded({ state: 'loading' });
    load(sessionId)
      .then((found) => active && setLoaded({ state: 'ready', ...found }))
      .catch((err) => active && setLoaded({ state: 'failed', message: err instanceof Error ? err.message : 'Failed to load the damage stats' }));
    return () => {
      active = false;
    };
  }, [sessionId, tries]);

  return { loaded, retry: () => setTries((n) => n + 1) };
}
