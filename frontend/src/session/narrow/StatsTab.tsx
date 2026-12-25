// StatsTab — the narrow-window all-time overview: record, tug of war, two tiles,
// and win rate over time. This is where global/all-time stats live (the
// Session tab stays session-scoped, per the design's key decision).
import { useEffect, useState } from 'react';
import { WithGames, useGameLog } from '../../charts/GameCharts';
import { TugOfWar } from '../../charts/TugOfWar';
import { MonthlyWinRate, RollingWinRate } from '../../charts/WinRateCharts';
import { hasEnough } from '../../charts/minGames';
import { ErrorState, LoadingState } from '../../components/Feedback';
import { getAllTimeStats, getHeadToHead, getSessions } from '../../lib/api';
import type { AllTimeStats, HeadToHeadStats, Player } from '../../types';
import { useViewer } from '../../viewer';

interface Overview {
  stats: AllTimeStats;
  h2h: HeadToHeadStats;
  sessionCount: number;
}

export default function StatsTab() {
  const { home, away } = useViewer();
  const log = useGameLog();
  const [data, setData] = useState<Overview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [nonce, setNonce] = useState(0);

  useEffect(() => {
    let active = true;
    setError(null);
    Promise.all([getAllTimeStats(), getHeadToHead(), getSessions()])
      .then(([stats, h2h, sessions]) => {
        if (!active) return;
        setData({ stats, h2h, sessionCount: sessions.length });
      })
      .catch((e) => active && setError(e instanceof Error ? e.message : 'Failed to load stats'));
    return () => {
      active = false;
    };
  }, [nonce]);

  if (error) return <ErrorState message={error} onRetry={() => setNonce((n) => n + 1)} />;
  if (!data) return <LoadingState label="Loading all-time…" />;

  const { stats, h2h, sessionCount } = data;
  const totalGames = stats.shayne_wins + stats.matt_wins;
  const wins = (p: Player) => (p === 'Matt' ? stats.matt_wins : stats.shayne_wins);
  const rate = (p: Player) => (p === 'Matt' ? stats.matt_win_rate : stats.shayne_win_rate);
  const last50 = h2h.recent_form.last_50;
  const last50Wins = home === 'Matt' ? last50.matt_wins : last50.shayne_wins;
  const longest = h2h.streaks?.longest_win_streaks;
  const sStreak = longest?.Shayne?.length ?? 0;
  const mStreak = longest?.Matt?.length ?? 0;
  const longestStreak =
    sStreak > mStreak
      ? { player: 'Shayne', length: sStreak }
      : mStreak > sStreak
        ? { player: 'Matt', length: mStreak }
        : { player: 'Tied', length: sStreak };

  return (
    <div>
      <div style={{ fontSize: 19, fontWeight: 700, color: 'var(--fg-light)', marginBottom: 4, fontFamily: 'var(--font-display)' }}>All-time</div>
      <div style={{ fontFamily: 'var(--font-mono)', fontSize: 11, color: 'var(--gray)', marginBottom: 18 }}>
        {totalGames.toLocaleString()} matches · {sessionCount} sessions
      </div>

      <div style={{ background: 'var(--card)', border: '1px solid var(--line)', borderRadius: 18, padding: 18, marginBottom: 14 }}>
        <div style={{ fontFamily: 'var(--font-mono)', fontSize: 30, fontWeight: 700, color: 'var(--fg-light)', lineHeight: 1 }}>
          {wins(home)}
          <span style={{ color: 'var(--faint)' }}>–</span>
          {wins(away)}
        </div>
        <div style={{ fontSize: 12, color: 'var(--gray)', marginTop: 6 }}>
          {home} <span style={{ color: `var(--${home.toLowerCase()})`, fontWeight: 600 }}>{rate(home).toFixed(1)}%</span> · {away}{' '}
          <span style={{ color: `var(--${away.toLowerCase()})`, fontWeight: 600 }}>{rate(away).toFixed(1)}%</span>
        </div>
        <div style={{ fontSize: 11, color: 'var(--faint)', marginTop: 4, fontFamily: 'var(--font-mono)' }}>
          {Math.abs(wins(home) - wins(away))}-game margin
        </div>
        {hasEnough(totalGames) && (
          <div style={{ marginTop: 16 }}>
            <TugOfWar
              main={{ label: 'all-time', rate: rate(home) }}
              other={hasEnough(last50.total_games) ? { label: `last ${last50.total_games}:`, rate: (100 * last50Wins) / last50.total_games } : undefined}
            />
          </div>
        )}
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10, marginBottom: 14 }}>
        <div style={{ background: 'var(--card)', border: '1px solid var(--line)', borderRadius: 14, padding: 14 }}>
          <div style={{ fontFamily: 'var(--font-mono)', fontSize: 24, fontWeight: 700, color: 'var(--yellow)' }}>{longestStreak.length}</div>
          <div style={{ fontSize: 11, color: 'var(--gray)', marginTop: 3 }}>
            Longest win streak (
            {longestStreak.player === 'Tied' ? (
              <span style={{ color: 'var(--fg-light)' }}>Tied</span>
            ) : (
              longestStreak.player
            )}
            )
          </div>
        </div>
        <div style={{ background: 'var(--card)', border: '1px solid var(--line)', borderRadius: 14, padding: 14 }}>
          <div style={{ fontFamily: 'var(--font-mono)', fontSize: 24, fontWeight: 700, color: 'var(--blue)' }}>{sessionCount}</div>
          <div style={{ fontSize: 11, color: 'var(--gray)', marginTop: 3 }}>Sessions played</div>
        </div>
      </div>

      {[
        { title: 'LAST 100 GAMES, ROLLING', Chart: RollingWinRate },
        { title: 'BY MONTH', Chart: MonthlyWinRate },
      ].map(({ title, Chart }) => (
        <div key={title} style={{ marginBottom: 14 }}>
          <div style={{ fontSize: 11, color: 'var(--gray)', fontFamily: 'var(--font-mono)', marginBottom: 10 }}>
            {home.toUpperCase()} WIN RATE · {title}
          </div>
          <div style={{ background: 'var(--card)', border: '1px solid var(--line)', borderRadius: 14, padding: '14px 12px 8px' }}>
            <WithGames log={log}>{(games) => <Chart games={games} player={home} compact />}</WithGames>
          </div>
        </div>
      ))}
    </div>
  );
}
