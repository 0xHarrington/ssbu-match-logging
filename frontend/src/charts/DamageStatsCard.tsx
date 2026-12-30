// The way in to a session's damage stats: its first chart in small. Shows
// nothing until it knows of a match to draw.
import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useStatsWidth } from '../hooks/useStatsWidth';
import { getSessionPercents } from '../lib/api';
import type { LinkedPercents, Match } from '../types';
import { useViewer } from '../viewer';
import { MatchColumns } from './MatchColumns';
import { INK, SANS } from './theme';
import { StatName } from './timelineParts';
import { filmedCount, sessionMatches } from './timelineStats';
import { filmedMatches } from './timelineWords';

/** `matches` is the session's log, complete. */
export function DamageStatsCard({ sessionId, matches: log }: { sessionId: string; matches: readonly Match[] }) {
  const { home, away } = useViewer();
  const { phone } = useStatsWidth();
  const [percents, setPercents] = useState<readonly LinkedPercents[]>([]);

  useEffect(() => {
    let active = true;
    setPercents([]);
    getSessionPercents(sessionId)
      .then((found) => active && setPercents(found))
      // The page does without the card.
      .catch((err) => console.error('Error fetching the session’s percents:', err));
    return () => {
      active = false;
    };
  }, [sessionId]);

  const matches = useMemo(() => sessionMatches(percents, log), [percents, log]);
  const filmed = useMemo(() => filmedCount(percents, log), [percents, log]);
  if (matches.length === 0) return null;
  return (
    <Link
      to={`/sessions/${encodeURIComponent(sessionId)}/damage`}
      style={{ display: 'block', textDecoration: 'none', background: 'var(--panel)', border: '1px solid var(--line)', borderRadius: 18, padding: phone ? 16 : 22, fontFamily: SANS }}
    >
      <span style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, marginBottom: 14 }}>
        <span>
          <StatName size={14}>Damage stats</StatName>
          <span style={{ fontSize: 13, color: INK.text }}>{filmedMatches(filmed)}</span>
        </span>
        <svg width={18} height={18} viewBox="0 0 18 18" aria-hidden style={{ flex: '0 0 auto' }}>
          <path d="M6 3l6 6-6 6" fill="none" stroke={INK.strong} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </span>
      {/* Hidden, or its description would be read out as part of the link's name. */}
      <div aria-hidden>
        <MatchColumns matches={matches} filmed={filmed} order={[home, away]} plot={phone ? 64 : 84} axis={false} />
      </div>
    </Link>
  );
}
