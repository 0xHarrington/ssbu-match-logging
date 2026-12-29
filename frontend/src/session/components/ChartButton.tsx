// Opens a match's damage chart. Shown only on matches known to have one.
import type { CSSProperties } from 'react';
import type { Match } from '../../types';

/** Which matches have a damage chart, and how to open one. */
export interface MatchCharts {
  ids: ReadonlySet<string>;
  open: (match: Match) => void;
}

interface ChartButtonProps {
  onClick: () => void;
  style: CSSProperties;
}

export default function ChartButton({ onClick, style }: ChartButtonProps) {
  return (
    <button type="button" onClick={onClick} aria-label="Damage chart" title="Damage chart" style={{ padding: 0, ...style }}>
      <svg width={14} height={14} viewBox="0 0 14 14" aria-hidden style={{ display: 'block', flex: '0 0 auto' }}>
        <path d="M1 12.5V9.5H4V6H7V2H8.5V12.5H10.5V9H13" fill="none" stroke="currentColor" strokeWidth={1.5} strokeLinejoin="round" strokeLinecap="round" />
      </svg>
    </button>
  );
}
