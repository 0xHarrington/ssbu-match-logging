// Live damage percents for both players, as read off the TV.
import type { PercentStatus } from './percentMonitor';

interface PercentReadoutProps {
  status: PercentStatus | null;
  problem: string | null;
}

function noteFor(status: PercentStatus): string {
  if (status.blurry) return 'Percents are paused: the picture is out of focus or the corners are off';
  if (status.found[0] && status.found[1]) return 'Reading percents';
  return status.current
    ? 'Lost sight of a damage meter. If this lasts, check the corners.'
    : 'Looking for the damage meters';
}

const showPercent = (percent: number | null) =>
  percent === null ? '–' : `${percent.toFixed(1)}%`;

export default function PercentReadout({ status, problem }: PercentReadoutProps) {
  if (!status) return null;
  const knockouts = (side: 0 | 1) => status.current?.sides[side].knockouts.length ?? 0;
  return (
    <div
      style={{
        background: 'var(--card)',
        border: '1px solid var(--line)',
        borderRadius: 14,
        padding: '10px 14px',
        marginBottom: 12,
      }}
    >
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
        {([0, 1] as const).map((side) => (
          <div key={side}>
            <div style={{ fontSize: 11, color: 'var(--gray)' }}>
              {side === 0 ? 'Left' : 'Right'}
              {knockouts(side) > 0 && ` · ${knockouts(side)} KO`}
            </div>
            <div
              style={{
                fontFamily: 'var(--font-mono)',
                fontSize: 24,
                fontWeight: 700,
                color: 'var(--fg-light)',
              }}
            >
              {showPercent(status.percents[side])}
            </div>
          </div>
        ))}
      </div>
      <div style={{ fontSize: 12, color: 'var(--gray)', marginTop: 6 }}>
        {problem ?? noteFor(status)}
      </div>
    </div>
  );
}
