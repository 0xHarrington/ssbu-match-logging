// MatchRow — a single logged match, shared by the session feed, the see-all
// modal, and the narrow momentum feed. A 6px accent bar in the winner's color,
// the char-vs-char line (home player's fighter first), stage/time, the winner
// label, an optional damage chart button, and an optional edit ✎.
import type { CSSProperties } from 'react';
import { PLAYER_COLOR_VAR, winnerColorVar } from '../palette';
import { matchTime, stocksLabel } from '../format';
import { useViewer } from '../../viewer';
import ChartButton, { type MatchCharts } from './ChartButton';
import type { Match } from '../../types';

interface MatchRowProps {
  match: Match;
  onEdit?: (match: Match) => void;
  charts?: MatchCharts;
  compact?: boolean;
}

const iconButton: CSSProperties = {
  flex: '0 0 auto',
  width: 30,
  height: 30,
  borderRadius: 9,
  background: 'var(--deep0)',
  border: '1px solid var(--line)',
  color: 'var(--gray)',
  cursor: 'pointer',
  fontSize: 13,
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
};

const cutShort: CSSProperties = { whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' };

export default function MatchRow({ match, onEdit, charts, compact = false }: MatchRowProps) {
  const { home } = useViewer();
  const winColor = winnerColorVar(String(match.winner));
  const fontSize = compact ? 13 : 14;
  const hasChart = charts?.ids.has(match.match_id) ?? false;
  const stage = match.stage || 'No Stage';
  const time = matchTime(match.datetime);
  const charFor = (p: 'Matt' | 'Shayne') =>
    p === 'Matt' ? match.matt_character : match.shayne_character;
  const first = home;
  const second = home === 'Matt' ? ('Shayne' as const) : ('Matt' as const);

  const against = (
    <>
      <span style={{ color: 'var(--faint)', fontSize: 12, flex: '0 0 auto' }}>vs</span>
      <span style={{ color: PLAYER_COLOR_VAR[second], ...cutShort }}>{charFor(second)}</span>
    </>
  );
  const editButton = onEdit && (
    <button onClick={() => onEdit(match)} aria-label="Edit match" style={hasChart ? { ...iconButton, padding: 0 } : iconButton}>
      ✎
    </button>
  );

  return (
    <div
      className={hasChart ? 'match-row-with-chart' : undefined}
      style={{
        display: 'flex',
        gap: 10,
        alignItems: 'center',
        background: 'var(--card)',
        border: '1px solid var(--line)',
        borderRadius: 12,
        padding: '10px 12px',
      }}
    >
      <div style={{ width: 6, alignSelf: 'stretch', borderRadius: 4, background: winColor, flex: '0 0 auto' }} />
      <div style={{ flex: 1, minWidth: 0 }}>
        {/* The second button leaves a phone too little room for both names on
            one line. The line then breaks before "vs", never inside a name. */}
        <div style={{ display: 'flex', flexWrap: hasChart ? 'wrap' : 'nowrap', alignItems: 'center', gap: '0 8px', fontSize, fontWeight: 600, color: 'var(--fg-light)' }}>
          <span style={{ color: PLAYER_COLOR_VAR[first], ...cutShort }}>{charFor(first)}</span>
          {hasChart ? (
            <span style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}>{against}</span>
          ) : (
            against
          )}
        </div>
        <div style={{ display: hasChart ? 'flex' : 'block', fontSize: 11, color: 'var(--gray)', fontFamily: 'var(--font-mono)', marginTop: 2 }}>
          {hasChart ? (
            <>
              <span style={cutShort}>{stage}</span>
              <span style={{ flex: '0 0 auto', whiteSpace: 'pre' }}>{` · ${time}`}</span>
            </>
          ) : (
            `${stage} · ${time}`
          )}
        </div>
      </div>
      <div style={{ textAlign: 'right', flex: '0 0 auto' }}>
        <div style={{ fontSize: 13, fontWeight: 700, color: winColor }}>{String(match.winner)}</div>
        <div style={{ fontSize: 10, color: 'var(--faint)', fontFamily: 'var(--font-mono)' }}>
          {stocksLabel(match.stocks_remaining)} left
        </div>
      </div>
      {charts && hasChart ? (
        <div className="match-row-buttons">
          <ChartButton onClick={() => charts.open(match)} style={iconButton} />
          {editButton}
        </div>
      ) : (
        editButton
      )}
    </div>
  );
}
