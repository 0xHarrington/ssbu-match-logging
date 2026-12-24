// Live answer to "what stage is this?", plus the matches seen so far and how
// they ended.
import { resultLabel, type SeenMatch } from './matchHistory';
import { formatClock } from './replay';

interface StageReadoutProps {
  matches: readonly SeenMatch[];
  /** Recordings show positions in the file; live matches show the time of day. */
  timeline: 'clock' | 'recording';
}

const SKIPPED = { short: 'Skipped, too short', quit: 'Skipped, ended early' };

function stageLabel(match: SeenMatch): string {
  if (match.skipped) return SKIPPED[match.skipped];
  if (!match.stage) return 'Stage not clear yet';
  return match.stageConfirmed ? match.stage : `${match.stage}?`;
}

function timeLabel(sec: number, timeline: StageReadoutProps['timeline']): string {
  if (timeline === 'recording') return formatClock(sec);
  return new Date(sec * 1000).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
}

export default function StageReadout({ matches, timeline }: StageReadoutProps) {
  if (matches.length === 0) return null;
  const newestFirst = [...matches].reverse();
  return (
    <div
      style={{
        background: 'var(--card)',
        border: '1px solid var(--line)',
        borderRadius: 14,
        padding: '4px 14px',
        marginBottom: 12,
      }}
    >
      {newestFirst.map((m, i) => {
        const votes = Object.values(m.stageVotes).reduce((a, b) => a + b, 0);
        return (
          <div
            key={m.number}
            style={{
              display: 'flex',
              alignItems: 'baseline',
              gap: 10,
              padding: '9px 0',
              borderTop: i === 0 ? 'none' : '1px solid var(--line)',
            }}
          >
            <span
              style={{
                fontSize: i === 0 ? 17 : 14,
                fontWeight: i === 0 ? 700 : 500,
                fontFamily: 'var(--font-display)',
                color: m.stageConfirmed && !m.skipped ? 'var(--fg-light)' : 'var(--gray)',
              }}
            >
              {stageLabel(m)}
            </span>
            <span
              style={{
                marginLeft: 'auto',
                fontFamily: 'var(--font-mono)',
                fontSize: 11,
                color: m.inMatch ? 'var(--aqua)' : 'var(--gray)',
              }}
            >
              {m.inMatch ? 'playing' : (resultLabel(m) ?? 'ended')} ·{' '}
              {timeLabel(m.firstSeen, timeline)} ·{' '}
              {votes} {votes === 1 ? 'read' : 'reads'}
            </span>
          </div>
        );
      })}
    </div>
  );
}
