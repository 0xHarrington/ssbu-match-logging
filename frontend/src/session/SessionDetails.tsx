// SessionDetails — everything beside or below the log card. Wide windows get
// the full dashboard; narrower ones get the same session behind four tabs.
import { useState } from 'react';
import TitleStrip from './components/TitleStrip';
import Scoreboard from './components/Scoreboard';
import MatchupHistoryCard from './components/MatchupHistoryCard';
import SessionTiles from './components/SessionTiles';
import SessionMatchesCard from './components/SessionMatchesCard';
import StagesThisSession from './components/StagesThisSession';
import type { MatchCharts } from './components/ChartButton';
import MomentumHero from './narrow/MomentumHero';
import TapeHero from './narrow/TapeHero';
import StatsTab from './narrow/StatsTab';
import HistoryTab from './narrow/HistoryTab';
import { formatDuration } from './format';
import { useMatchup } from '../hooks/useMatchup';
import type { LiveSession } from '../hooks/useLiveSession';
import type { Match } from '../types';

type Tab = 'session' | 'tape' | 'stats' | 'history';

const TABS: Array<{ key: Tab; label: string }> = [
  { key: 'session', label: 'Session' },
  { key: 'tape', label: 'Tape' },
  { key: 'stats', label: 'All-time' },
  { key: 'history', label: 'History' },
];

interface SessionDetailsProps {
  live: LiveSession | null;
  /** The log card's current picks; the scoreboard and matchup card follow them. */
  shayneChar: string;
  mattChar: string;
  wide: boolean;
  onSeeAll: () => void;
  onEditMatch: (m: Match) => void;
  charts: MatchCharts;
  onAutoDetect: () => void;
}

function NoSession() {
  return (
    <div style={{ padding: '32px 10px', textAlign: 'center' }}>
      <div style={{ fontSize: 18, fontWeight: 700, color: 'var(--fg-light)', fontFamily: 'var(--font-display)' }}>
        No active session
      </div>
      <div style={{ color: 'var(--gray)', marginTop: 8 }}>Log your first match to start one.</div>
    </div>
  );
}

function Dashboard({ live, shayneChar, mattChar, onSeeAll, onEditMatch, charts, onAutoDetect }: Omit<SessionDetailsProps, 'live' | 'wide'> & { live: LiveSession }) {
  const matchup = useMatchup(shayneChar, mattChar, live.matches);
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 22 }}>
      <TitleStrip live={live} onAutoDetect={onAutoDetect} />
      <Scoreboard
        shayneChar={shayneChar}
        mattChar={mattChar}
        shayneWins={live.shayneWins}
        mattWins={live.mattWins}
        gameNumber={live.totalGames + 1}
        runPips={live.runPips}
        shayneRoster={live.roster.shayne}
        mattRoster={live.roster.matt}
      />
      <MatchupHistoryCard matchup={matchup} />
      <SessionTiles live={live} />
      <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0,1.15fr) minmax(0,1fr)', gap: 20 }}>
        <SessionMatchesCard matches={live.matches} total={live.totalGames} onSeeAll={onSeeAll} onEdit={onEditMatch} charts={charts} />
        <StagesThisSession stages={live.stages} />
      </div>
    </div>
  );
}

export default function SessionDetails({ live, shayneChar, mattChar, wide, onSeeAll, onEditMatch, charts, onAutoDetect }: SessionDetailsProps) {
  const [tab, setTab] = useState<Tab>('session');

  if (wide) {
    return live ? (
      <Dashboard live={live} shayneChar={shayneChar} mattChar={mattChar} onSeeAll={onSeeAll} onEditMatch={onEditMatch} charts={charts} onAutoDetect={onAutoDetect} />
    ) : (
      <NoSession />
    );
  }

  return (
    <>
      <div className="session-tabs">
        {TABS.map((t) => (
          <button type="button" key={t.key} aria-pressed={tab === t.key} onClick={() => setTab(t.key)}>
            {t.label}
          </button>
        ))}
      </div>
      {(tab === 'session' || tab === 'tape') && !live && <NoSession />}
      {tab === 'session' && live && (
        <>
          <div style={{ fontFamily: 'var(--font-mono)', fontSize: 11, color: 'var(--gray)', marginBottom: 10 }}>
            {live.displayName} · {live.totalGames} game{live.totalGames === 1 ? '' : 's'} · {formatDuration(live.durationMinutes)}
            {live.isActive ? '' : ' · ended'}
          </div>
          <MomentumHero live={live} onSeeAll={onSeeAll} onEditMatch={onEditMatch} charts={charts} />
        </>
      )}
      {tab === 'tape' && live && <TapeHero live={live} />}
      {tab === 'stats' && <StatsTab />}
      {tab === 'history' && <HistoryTab />}
    </>
  );
}
