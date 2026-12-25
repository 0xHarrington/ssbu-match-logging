// MatchupHistoryCard — the record for the log card's current picks, surfaced
// for mid-session coaching: all-time, last 50, and this session (per the design's key decision).
import CharToken from './CharToken';
import { SplitBar } from './bars';
import { useViewer } from '../../viewer';
import type { MatchupRecord } from '../../hooks/matchupRecord';
import type { Matchup } from '../../hooks/useMatchup';
import { shownRate } from '../../charts/scales';

interface Column {
  label: string;
  record: MatchupRecord | null;
  /** Shown in place of the record when there are no games to count. */
  emptyText: string;
}

function MatchupColumn({ label, record, emptyText }: Column) {
  const { home } = useViewer();
  const games = record?.games ?? 0;
  const s = record?.shayneWins ?? 0;
  const m = record?.mattWins ?? 0;
  const homeWins = home === 'Matt' ? m : s;
  const awayWins = home === 'Matt' ? s : m;
  // Viewer-denominated: the headline percentage is the home player's win rate.
  const winRate = shownRate(homeWins, games);

  return (
    <div style={{ background: 'var(--deep0)', border: '1px solid var(--line-2)', borderRadius: 14, padding: 15 }}>
      <div style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', marginBottom: 3 }}>
        <span style={{ fontSize: 12, color: 'var(--gray)', fontFamily: 'var(--font-mono)', letterSpacing: 0.5 }}>{label}</span>
        <span style={{ fontSize: 10, color: 'var(--faint)', fontFamily: 'var(--font-mono)' }}>{games > 0 ? `${games} game${games === 1 ? '' : 's'}` : ''}</span>
      </div>
      {games > 0 ? (
        <>
          <div style={{ display: 'flex', alignItems: 'baseline', gap: 8, margin: '8px 0 10px' }}>
            <span style={{ fontFamily: 'var(--font-mono)', fontSize: 24, fontWeight: 700, color: 'var(--fg-light)' }}>
              {homeWins}–{awayWins}
            </span>
            {winRate && <span style={{ fontSize: 12, color: 'var(--home)', fontWeight: 600 }}>{winRate}</span>}
          </div>
          <SplitBar shayne={s} matt={m} height={7} radius={4} />
        </>
      ) : (
        <div style={{ fontSize: 12, color: 'var(--faint)', margin: '12px 0 6px', fontFamily: 'var(--font-mono)' }}>
          {emptyText}
        </div>
      )}
    </div>
  );
}

export default function MatchupHistoryCard({ matchup }: { matchup: Matchup }) {
  const { home, away } = useViewer();
  const charFor = (p: 'Matt' | 'Shayne') => (p === 'Matt' ? matchup.mattChar : matchup.shayneChar);
  const fetchedEmpty = { loading: 'Loading…', error: 'Unavailable', ready: 'No games yet' }[matchup.status];
  const columns: Column[] = [
    { label: 'All-time', record: matchup.allTime, emptyText: fetchedEmpty },
    { label: 'Last 50', record: matchup.last50, emptyText: fetchedEmpty },
    { label: 'This session', record: matchup.thisSession, emptyText: 'No games yet' },
  ];
  return (
    <div style={{ background: 'linear-gradient(135deg,#201d1c,#1a1716)', border: '1px solid var(--line)', borderRadius: 18, padding: 22 }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 16, flexWrap: 'wrap', gap: 10 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
          <CharToken character={charFor(home)} player={home} size={38} radius={11} />
          <span style={{ fontSize: 16, fontWeight: 700, color: 'var(--fg-light)', fontFamily: 'var(--font-display)' }}>
            {charFor(home)} <span style={{ color: 'var(--faint)', fontWeight: 400 }}>vs</span> {charFor(away)}
          </span>
          <CharToken character={charFor(away)} player={away} size={38} radius={11} />
        </div>
        <span
          style={{
            fontFamily: 'var(--font-mono)',
            fontSize: 11,
            color: 'var(--blue)',
            background: 'var(--deep0)',
            border: '1px solid var(--line-2)',
            borderRadius: 8,
            padding: '5px 10px',
          }}
        >
          on-deck matchup · how it's gone
        </span>
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3,1fr)', gap: 16 }}>
        {columns.map((c) => (
          <MatchupColumn key={c.label} {...c} />
        ))}
      </div>
    </div>
  );
}
