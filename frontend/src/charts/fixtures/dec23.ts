// The night of 2026-12-23 as the page gets it: 69 games in the log, 38 of them filmed.
import type { LinkedPercents, Match } from '../../types';
import session from './session-2026-12-23.json';

// JSON has no tuples, so its types are wider than the real ones.
const read = session as unknown as { matches: Match[]; percents: LinkedPercents[] };

export const percents = read.percents;
export const filmedMatches = read.matches;
/** The 31 games nobody filmed count only towards how many were logged. */
export const matches: Match[] = [
  ...Array.from({ length: 31 }, (_, i): Match => ({ ...read.matches[0], match_id: `unfilmed${i}` })),
  ...read.matches,
];
export const DEC_23 = { sessionId: '2026-12-23-20', startedOn: '2026-12-23 20:53:37' };
