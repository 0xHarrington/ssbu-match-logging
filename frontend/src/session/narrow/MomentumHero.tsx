// MomentumHero — the narrow-window session panel: win split + run pips, the
// session-lead sparkline, and the recent match feed.
import { SessionLead } from '../../charts/Leads';
import type { MatchCharts } from '../components/ChartButton';
import MatchRow from '../components/MatchRow';
import { RunPips, SplitBar } from '../components/bars';
import { sessionLead } from '../palette';
import { useViewer } from '../../viewer';
import type { LiveSession } from '../../hooks/useLiveSession';
import type { Match } from '../../types';

interface MomentumHeroProps {
  live: LiveSession;
  onSeeAll: () => void;
  onEditMatch: (m: Match) => void;
  charts: MatchCharts;
}

export default function MomentumHero({ live, onSeeAll, onEditMatch, charts }: MomentumHeroProps) {
  const { home } = useViewer();
  const { label: leadLabel, color: leadColor } = sessionLead(live.shayneWins, live.mattWins, home);

  return (
    <div style={{ animation: 'popIn 0.3s ease' }}>
      <div style={{ background: 'var(--card)', border: '1px solid var(--line)', borderRadius: 18, padding: 16, marginBottom: 14 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', marginBottom: 4 }}>
          <span style={{ fontSize: 13, color: 'var(--gray)' }}>Session lead</span>
          <span style={{ fontFamily: 'var(--font-mono)', fontSize: 13, color: leadColor, fontWeight: 600 }}>{leadLabel}</span>
        </div>
        <div style={{ margin: '8px 0 12px', display: 'flex', flexDirection: 'column', gap: 8 }}>
          <SplitBar shayne={live.shayneWins} matt={live.mattWins} height={8} radius={5} />
          <RunPips pips={live.runPips} />
        </div>
        <SessionLead leads={live.momentum} />
      </div>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 10 }}>
        <span style={{ fontSize: 11, color: 'var(--gray)', fontFamily: 'var(--font-mono)', letterSpacing: '0.5px' }}>
          THIS SESSION · NEWEST FIRST
        </span>
        <button
          onClick={onSeeAll}
          style={{ background: 'var(--card)', border: '1px solid var(--line)', borderRadius: 8, padding: '7px 11px', color: 'var(--blue)', fontFamily: 'var(--font-mono)', fontSize: 11, cursor: 'pointer' }}
        >
          See all {live.totalGames} →
        </button>
      </div>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
        {live.matches.slice(0, 6).map((m) => (
          <MatchRow key={m.match_id} match={m} onEdit={onEditMatch} charts={charts} compact />
        ))}
      </div>
      <style>{`@keyframes popIn { from { opacity:0; transform:translateY(10px) scale(.97);} to {opacity:1; transform:none;} }`}</style>
    </div>
  );
}
