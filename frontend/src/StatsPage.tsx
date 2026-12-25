import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import CharacterDisplay from './components/CharacterDisplay';
import { LoadingState, ErrorState } from './components/Feedback';
import { PageColumn, PageHeader, SectionTitle, Card, GlowPanel, StatTile } from './components/ui';
import { SplitBar } from './session/components/bars';
import { useViewer } from './viewer';
import { WithGames, useGameLog } from './charts/GameCharts';
import { GamesByMonth } from './charts/GamesByMonth';
import { RunningScore } from './charts/Leads';
import { MatchupGrid, StockEndings } from './charts/Matchups';
import { StageEdges, TiltCheck } from './charts/RateRows';
import { DayTimeGrid, HourlyRates } from './charts/TimeOfDay';
import { TugOfWar } from './charts/TugOfWar';
import { MonthlyWinRate, RollingWinRate } from './charts/WinRateCharts';
import { hasEnough } from './charts/minGames';
import { shownRate } from './charts/scales';
import type { Player } from './types';

// ===== TYPE DEFINITIONS =====
interface TopMatchup {
  shayne_character: string;
  matt_character: string;
  total_games: number;
  shayne_wins: number;
  matt_wins: number;
}

interface StatsData {
  total_games: number;
  shayne_wins: number;
  matt_wins: number;
  shayne_win_rate: number;
  matt_win_rate: number;
  most_played_shayne: string;
  most_played_matt: string;
  last_game_date: string | null;
  games_this_week: number;
  current_streak: { player: string; length: number } | null;
  top_matchups: TopMatchup[];
}

interface CharacterWinRates {
  [character: string]: {
    wins: number;
    losses: number;
    total: number;
  };
}

interface CharacterWinRatesData {
  shayne: CharacterWinRates;
  matt: CharacterWinRates;
}

interface HeadToHeadStats {
  recent_form: {
    last_10: { shayne_wins: number; matt_wins: number; total_games: number };
    last_20: { shayne_wins: number; matt_wins: number; total_games: number };
    last_50: { shayne_wins: number; matt_wins: number; total_games: number };
  };
  monthly_breakdown: Array<{
    month: string;
    shayne_wins: number;
    matt_wins: number;
    total_games: number;
  }>;
  streaks: {
    current_streak: { player: string; length: number };
    longest_win_streaks: {
      Shayne: { length: number; date: string | null };
      Matt: { length: number; date: string | null };
    };
    longest_loss_streaks: {
      Shayne: { length: number; date: string | null };
      Matt: { length: number; date: string | null };
    };
  };
  avg_stock_differential: {
    shayne: number;
    matt: number;
  };
}

interface AdvancedMetrics {
  consistency_score: {
    shayne: number;
    matt: number;
  };
}

interface MatchupRow {
  shayne_character: string;
  matt_character: string;
  total_games: number;
  shayne_wins: number;
  matt_wins: number;
  shayne_win_rate: number;
  matt_win_rate: number;
}

interface MatchupMatrix {
  matrix: {
    [key: string]: MatchupRow;
  };
  top_matchups: MatchupRow[];
  best_matchups: {
    shayne: Array<unknown>;
    matt: Array<unknown>;
  };
  worst_matchups: {
    shayne: Array<unknown>;
    matt: Array<unknown>;
  };
}

// ===== VIEWER-RELATIVE HELPERS =====
// The stats API is denominated in fixed player names (`shayne_wins`, `{shayne,
// matt}`, …). The UI is denominated in home/away, so every read goes through
// one of these rather than naming a player literally.

/** Player -> CSS custom property holding their brand color. */
const CSS_COLOR: Record<Player, string> = { Shayne: 'var(--shayne)', Matt: 'var(--matt)' };

/** Player -> the lowercased key the API uses in `{shayne, matt}` payloads. */
const KEY: Record<Player, 'shayne' | 'matt'> = { Shayne: 'shayne', Matt: 'matt' };

const formWins = (d: { shayne_wins: number; matt_wins: number }, p: Player): number =>
  p === 'Shayne' ? d.shayne_wins : d.matt_wins;

const muChar = (mu: MatchupRow, p: Player): string =>
  p === 'Shayne' ? mu.shayne_character : mu.matt_character;

const muRate = (mu: MatchupRow, p: Player): number =>
  p === 'Shayne' ? mu.shayne_win_rate : mu.matt_win_rate;

const CHART_PAIR: React.CSSProperties = {
  display: 'grid',
  gridTemplateColumns: 'repeat(auto-fit,minmax(min(100%,400px),1fr))',
  gap: 20,
};

const TOOLTIPS: Record<string, { title: string; body: React.ReactNode }> = {
  consistency: {
    title: 'Consistency',
    body: 'Win-rate volatility — the standard deviation of performance across rolling 20-game windows. Lower is steadier.',
  },
};

// ===== MAIN COMPONENT =====
const StatsPage: React.FC = () => {
  const { home, away } = useViewer();
  const [stats, setStats] = useState<StatsData | null>(null);
  const [charWinRates, setCharWinRates] = useState<CharacterWinRatesData | null>(null);
  const [headToHead, setHeadToHead] = useState<HeadToHeadStats | null>(null);
  const [advancedMetrics, setAdvancedMetrics] = useState<AdvancedMetrics | null>(null);
  const [matchupMatrix, setMatchupMatrix] = useState<MatchupMatrix | null>(null);
  const [sessionCount, setSessionCount] = useState<number>(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const log = useGameLog();
  const [activeTooltip, setActiveTooltip] = useState<string | null>(null);

  const fetchStats = React.useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [statsRes, charRes, h2hRes, advRes, matchupRes, sessRes] = await Promise.all([
        fetch('/api/stats'),
        fetch('/api/character_win_rates'),
        fetch('/api/head_to_head_stats'),
        fetch('/api/advanced_metrics'),
        fetch('/api/matchup_matrix'),
        fetch('/api/sessions'),
      ]);

      const statsData = await statsRes.json();
      const charData = await charRes.json();
      const h2hData = await h2hRes.json();
      const advData = await advRes.json();
      const matchupData = await matchupRes.json();
      const sessData = await sessRes.json().catch(() => null);

      if (!statsData.success) throw new Error(statsData.message || 'Failed to load stats');
      if (!charData.success) throw new Error(charData.message || 'Failed to load character win rates');
      if (!h2hData.success) throw new Error(h2hData.message || 'Failed to load head-to-head stats');
      if (!advData.success) throw new Error(advData.message || 'Failed to load advanced metrics');
      if (!matchupData.success) throw new Error(matchupData.message || 'Failed to load matchup matrix');

      setStats(statsData.stats);
      setCharWinRates(charData);
      setHeadToHead(h2hData);
      setAdvancedMetrics(advData);
      setMatchupMatrix(matchupData);
      setSessionCount(sessData?.sessions?.length ?? 0);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load statistics');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchStats();
  }, [fetchStats]);

  if (loading) return <LoadingState label="Loading statistics…" />;
  if (error) return <ErrorState message={error} onRetry={fetchStats} />;
  if (!stats || !charWinRates || !headToHead || !advancedMetrics || !matchupMatrix) return null;

  const getTop5 = (data: CharacterWinRates) =>
    Object.entries(data)
      .filter(([, s]) => hasEnough(s.total))
      .sort((a, b) => b[1].total - a[1].total)
      .slice(0, 5);

  const longestStreak = Math.max(
    headToHead.streaks.longest_win_streaks.Shayne.length,
    headToHead.streaks.longest_win_streaks.Matt.length,
  );

  // Home/away accessors over the fixed-name payloads.
  const hk = KEY[home];
  const ak = KEY[away];
  const wins = (p: Player) => (p === 'Shayne' ? stats.shayne_wins : stats.matt_wins);
  const winRate = (p: Player) => (p === 'Shayne' ? stats.shayne_win_rate : stats.matt_win_rate);
  // Signed from the home player's perspective: positive means they're ahead.
  const lead = wins(home) - wins(away);

  // Merged character win-rate bars (top by games, both players).
  const mergedChars = [
    ...Object.entries(charWinRates.shayne).map(([c, s]) => ({ character: c, player: 'Shayne' as const, ...s })),
    ...Object.entries(charWinRates.matt).map(([c, s]) => ({ character: c, player: 'Matt' as const, ...s })),
  ]
    .filter((c) => hasEnough(c.total))
    .sort((a, b) => b.total - a.total)
    .slice(0, 8);

  const last50 = headToHead.recent_form.last_50;
  const last50Pull = hasEnough(last50.total_games)
    ? { label: `last ${last50.total_games}:`, rate: (100 * formWins(last50, home)) / last50.total_games }
    : undefined;

  // `h` / `a` are the home and away values.
  const metricCards = [
    { key: 'avg', emoji: '🎯', label: 'Avg stocks left', sub: 'when winning', h: headToHead.avg_stock_differential[hk], a: headToHead.avg_stock_differential[ak] },
    { key: 'consistency', emoji: '📊', label: 'Consistency', sub: 'lower is steadier', h: advancedMetrics.consistency_score[hk], a: advancedMetrics.consistency_score[ak] },
  ];

  return (
    <PageColumn>
      <PageHeader title="Statistics" subtitle={`${home} vs ${away} · all-time`} />

      {/* H2H hero */}
      <GlowPanel style={{ padding: '28px 32px' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 36, flexWrap: 'wrap' }}>
          <div style={{ flex: 1, minWidth: 200 }}>
            <div style={{ fontFamily: 'var(--font-mono)', fontSize: 11, color: 'var(--gray)', letterSpacing: 2, marginBottom: 8 }}>ALL-TIME RECORD</div>
            <div style={{ fontFamily: 'var(--font-mono)', fontSize: 52, fontWeight: 700, lineHeight: 1 }}>
              <span style={{ color: CSS_COLOR[home] }}>{wins(home)}</span>
              <span style={{ color: 'var(--border-light)' }}>–</span>
              <span style={{ color: CSS_COLOR[away] }}>{wins(away)}</span>
            </div>
            <div style={{ display: 'flex', gap: 24, marginTop: 14, flexWrap: 'wrap' }}>
              <div><div style={{ fontSize: 13, color: CSS_COLOR[home], fontWeight: 600 }}>{home} {winRate(home)}%</div><div style={{ fontSize: 11, color: 'var(--gray)', fontFamily: 'var(--font-mono)', marginTop: 2 }}>{wins(home)} wins</div></div>
              <div><div style={{ fontSize: 13, color: CSS_COLOR[away], fontWeight: 600 }}>{away} {winRate(away)}%</div><div style={{ fontSize: 11, color: 'var(--gray)', fontFamily: 'var(--font-mono)', marginTop: 2 }}>{wins(away)} wins</div></div>
              <div><div style={{ fontSize: 13, color: 'var(--fg)', fontWeight: 600 }}>{lead >= 0 ? '+' : '−'}{Math.abs(lead)}</div><div style={{ fontSize: 11, color: 'var(--gray)', fontFamily: 'var(--font-mono)', marginTop: 2 }}>margin</div></div>
            </div>
          </div>
        </div>
        {hasEnough(stats.total_games) && (
          <div style={{ marginTop: 22 }}>
            <TugOfWar main={{ label: 'all-time', rate: winRate(home) }} other={last50Pull} />
          </div>
        )}
      </GlowPanel>

      {/* quick tiles */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(150px,1fr))', gap: 14 }}>
        <StatTile value={stats.total_games.toLocaleString()} label="Total matches" color="var(--blue)" />
        <StatTile value={stats.current_streak?.length ?? 0} label={`Current streak · ${stats.current_streak?.player ?? 'None'}`} color={stats.current_streak?.player === 'Shayne' ? CSS_COLOR.Shayne : CSS_COLOR.Matt} />
        <StatTile value={longestStreak} label="Longest streak" color="var(--yellow)" />
        <StatTile value={sessionCount} label="Sessions played" color="var(--purple)" />
      </div>

      {/* the running score */}
      <Card>
        <SectionTitle hint={`${home}'s lead, every game`}>The running score</SectionTitle>
        <WithGames log={log}>{(games) => <RunningScore games={games} />}</WithGames>
      </Card>

      {/* win rate over time */}
      <div style={CHART_PAIR}>
        <Card>
          <SectionTitle hint={`rolling 100 games · ${home}`}>Win rate over time</SectionTitle>
          <WithGames log={log}>{(games) => <RollingWinRate games={games} player={home} />}</WithGames>
        </Card>
        <Card>
          <SectionTitle hint={home}>Win rate by month</SectionTitle>
          <WithGames log={log}>{(games) => <MonthlyWinRate games={games} player={home} />}</WithGames>
        </Card>
      </div>

      {/* character win rates */}
      <Card>
        <SectionTitle>Character win rates</SectionTitle>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          {mergedChars.map((c) => {
            const wr = Math.round((c.wins / c.total) * 100);
            const color = CSS_COLOR[c.player];
            return (
              <div key={`${c.player}-${c.character}`} style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                <span style={{ width: 90, flex: '0 0 auto', fontSize: 13, color: 'var(--fg)', fontWeight: 500, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{c.character}</span>
                <div style={{ flex: 1, height: 8, background: 'var(--deep1)', borderRadius: 4, overflow: 'hidden' }}>
                  <div style={{ height: '100%', width: `${wr}%`, background: color, borderRadius: 4 }} />
                </div>
                <span style={{ width: 40, textAlign: 'right', fontFamily: 'var(--font-mono)', fontSize: 12, fontWeight: 700, color }}>{wr}%</span>
                <span style={{ width: 56, textAlign: 'right', fontFamily: 'var(--font-mono)', fontSize: 11, color: 'var(--faint)' }}>{c.total}g</span>
              </div>
            );
          })}
        </div>
      </Card>

      {/* recent form */}
      <div>
        <SectionTitle>Recent form</SectionTitle>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(180px,1fr))', gap: 14 }}>
          {[
            { label: 'Last 10', data: headToHead.recent_form.last_10 },
            { label: 'Last 20', data: headToHead.recent_form.last_20 },
            { label: 'Last 50', data: headToHead.recent_form.last_50 },
          ].map((item) => {
            const hWins = formWins(item.data, home);
            const aWins = formWins(item.data, away);
            // Under the minimum these stay a plain record.
            const hWR = shownRate(hWins, item.data.total_games) ?? 'wins';
            const aWR = shownRate(aWins, item.data.total_games) ?? 'wins';
            return (
              <Card key={item.label} padding={18} style={{ borderRadius: 16 }}>
                <div style={{ fontFamily: 'var(--font-mono)', fontSize: 11, color: 'var(--gray)', letterSpacing: '0.5px', marginBottom: 12 }}>{item.label.toUpperCase()} GAMES</div>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', marginBottom: 10 }}>
                  <div><div style={{ fontFamily: 'var(--font-mono)', fontSize: 22, fontWeight: 700, color: CSS_COLOR[home] }}>{hWins}</div><div style={{ fontSize: 11, color: CSS_COLOR[home], fontFamily: 'var(--font-mono)' }}>{hWR}</div></div>
                  <div style={{ textAlign: 'right' }}><div style={{ fontFamily: 'var(--font-mono)', fontSize: 22, fontWeight: 700, color: CSS_COLOR[away] }}>{aWins}</div><div style={{ fontSize: 11, color: CSS_COLOR[away], fontFamily: 'var(--font-mono)' }}>{aWR}</div></div>
                </div>
                <SplitBar shayne={item.data.shayne_wins} matt={item.data.matt_wins} height={6} radius={3} />
              </Card>
            );
          })}
        </div>
      </div>

      {/* how games end, and what comes after */}
      <div style={CHART_PAIR}>
        <Card>
          <SectionTitle hint="stocks the winner had left">How games end</SectionTitle>
          <WithGames log={log}>{(games) => <StockEndings games={games} />}</WithGames>
        </Card>
        <Card>
          <SectionTitle hint={`win rate by situation · ${home}`}>Tilt and fatigue</SectionTitle>
          <WithGames log={log}>{(games) => <TiltCheck games={games} player={home} />}</WithGames>
        </Card>
      </div>

      {/* advanced metrics */}
      <div>
        <SectionTitle>Advanced metrics</SectionTitle>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(200px,1fr))', gap: 14 }}>
          {metricCards.map((c) => {
            const tip = TOOLTIPS[c.key];
            return (
              <Card key={c.key} padding={18} style={{ borderRadius: 16 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                  <span style={{ fontSize: 13, fontWeight: 600, color: 'var(--fg)' }}>{c.emoji} {c.label}</span>
                  {tip && (
                    <span
                      onMouseEnter={() => setActiveTooltip(c.key)}
                      onMouseLeave={() => setActiveTooltip(null)}
                      style={{ cursor: 'help', width: 14, height: 14, borderRadius: '50%', border: '1px solid var(--border-light)', color: 'var(--faint)', fontSize: 9, display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}
                    >
                      i
                    </span>
                  )}
                </div>
                <div style={{ fontSize: 11, color: 'var(--faint)', fontFamily: 'var(--font-mono)', margin: '2px 0 12px' }}>{c.sub}</div>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end' }}>
                  <div><div style={{ fontFamily: 'var(--font-mono)', fontSize: 20, fontWeight: 700, color: CSS_COLOR[home] }}>{c.h}</div><div style={{ fontSize: 10, color: 'var(--gray)' }}>{home}</div></div>
                  <div style={{ textAlign: 'right' }}><div style={{ fontFamily: 'var(--font-mono)', fontSize: 20, fontWeight: 700, color: CSS_COLOR[away] }}>{c.a}</div><div style={{ fontSize: 10, color: 'var(--gray)' }}>{away}</div></div>
                </div>
              </Card>
            );
          })}
        </div>
      </div>

      {/* streak records */}
      <div>
        <SectionTitle>Streak records</SectionTitle>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(220px,1fr))', gap: 14 }}>
          {[
            { label: '🔥 LONGEST WIN STREAK', h: headToHead.streaks.longest_win_streaks[home].length, a: headToHead.streaks.longest_win_streaks[away].length, hc: CSS_COLOR[home], ac: CSS_COLOR[away] },
            { label: '❄️ LONGEST LOSS STREAK', h: headToHead.streaks.longest_loss_streaks[home].length, a: headToHead.streaks.longest_loss_streaks[away].length, hc: 'var(--red)', ac: 'var(--red)' },
          ].map((s) => (
            <GlowPanel key={s.label} style={{ borderRadius: 16, padding: '18px 20px' }}>
              <div style={{ fontFamily: 'var(--font-mono)', fontSize: 11, color: 'var(--gray)', letterSpacing: '0.5px', marginBottom: 14 }}>{s.label}</div>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end' }}>
                <div><div style={{ fontFamily: 'var(--font-mono)', fontSize: 30, fontWeight: 700, color: s.hc, lineHeight: 1 }}>{s.h}</div><div style={{ fontSize: 11, color: 'var(--gray)', marginTop: 4 }}>{home}</div></div>
                <div style={{ textAlign: 'right' }}><div style={{ fontFamily: 'var(--font-mono)', fontSize: 30, fontWeight: 700, color: s.ac, lineHeight: 1 }}>{s.a}</div><div style={{ fontSize: 11, color: 'var(--gray)', marginTop: 4 }}>{away}</div></div>
              </div>
            </GlowPanel>
          ))}
        </div>
      </div>

      {/* top characters */}
      <div>
        <SectionTitle>Top characters</SectionTitle>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(280px,1fr))', gap: 20 }}>
          {([
            [home, charWinRates[hk], CSS_COLOR[home]],
            [away, charWinRates[ak], CSS_COLOR[away]],
          ] as Array<[Player, CharacterWinRates, string]>).map(([name, data, color]) => (
            <Card key={name} padding={20}>
              <div style={{ fontSize: 13, fontWeight: 700, color, textAlign: 'center', marginBottom: 16 }}>{name}</div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 13 }}>
                {getTop5(data).map(([character, s]) => {
                  const wr = Math.round((s.wins / s.total) * 100);
                  const wPct = (s.wins / s.total) * 100;
                  return (
                    <div key={character}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 5, alignItems: 'center' }}>
                        <CharacterDisplay character={character} textClassName="stat-char-name" />
                        <span style={{ fontFamily: 'var(--font-mono)', fontSize: 11, color: 'var(--gray)' }}>{wr}% · {s.total}</span>
                      </div>
                      <div style={{ display: 'flex', height: 18, borderRadius: 5, overflow: 'hidden', fontFamily: 'var(--font-mono)', fontSize: 10, fontWeight: 700, color: '#1b1817' }}>
                        <div style={{ width: `${wPct}%`, background: color, display: 'flex', alignItems: 'center', paddingLeft: 6, minWidth: 24 }}>{s.wins}</div>
                        <div style={{ width: `${100 - wPct}%`, background: 'var(--border-light)', display: 'flex', alignItems: 'center', justifyContent: 'flex-end', paddingRight: 6, color: 'var(--fg)', minWidth: 24 }}>{s.losses}</div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </Card>
          ))}
        </div>
      </div>

      {/* top matchups */}
      <div>
        <SectionTitle>Top matchups</SectionTitle>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(240px,1fr))', gap: 14 }}>
          {matchupMatrix.top_matchups.filter((mu) => hasEnough(mu.total_games)).slice(0, 6).map((mu, i) => (
            <Card key={i} padding={18} style={{ borderRadius: 16 }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', paddingBottom: 10, marginBottom: 10, borderBottom: '1px solid var(--line-2)' }}>
                <span style={{ fontSize: 13, fontWeight: 600, display: 'flex', alignItems: 'center', gap: 6 }}>
                  <span style={{ color: CSS_COLOR[home] }}>{muChar(mu, home)}</span>
                  <span style={{ color: 'var(--faint)' }}>vs</span>
                  <span style={{ color: CSS_COLOR[away] }}>{muChar(mu, away)}</span>
                </span>
                <span style={{ fontFamily: 'var(--font-mono)', fontSize: 10, color: 'var(--faint)' }}>{mu.total_games}g</span>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 6 }}>
                <span style={{ fontFamily: 'var(--font-mono)', fontSize: 12, color: CSS_COLOR[home], fontWeight: 700 }}>{formWins(mu, home)} <span style={{ color: 'var(--gray)', fontWeight: 400 }}>{muRate(mu, home)}%</span></span>
                <span style={{ fontFamily: 'var(--font-mono)', fontSize: 12, color: CSS_COLOR[away], fontWeight: 700 }}><span style={{ color: 'var(--gray)', fontWeight: 400 }}>{muRate(mu, away)}%</span> {formWins(mu, away)}</span>
              </div>
              <SplitBar shayne={mu.shayne_wins} matt={mu.matt_wins} height={6} radius={3} />
            </Card>
          ))}
        </div>
      </div>

      {/* every pairing */}
      <Card>
        <SectionTitle hint={`${home}'s win rate`}>Matchup grid</SectionTitle>
        <WithGames log={log}>{(games) => <MatchupGrid games={games} />}</WithGames>
      </Card>

      {/* games by month */}
      <Card>
        <SectionTitle>Games by month</SectionTitle>
        <WithGames log={log}>{(games) => <GamesByMonth games={games} />}</WithGames>
      </Card>

      {/* day and time */}
      <div style={CHART_PAIR}>
        <Card>
          <SectionTitle hint={`win rate · ${home}`}>By night and time</SectionTitle>
          <WithGames log={log}>{(games) => <DayTimeGrid games={games} player={home} />}</WithGames>
        </Card>
        <Card>
          <SectionTitle hint={home}>By hour</SectionTitle>
          <WithGames log={log}>{(games) => <HourlyRates games={games} player={home} />}</WithGames>
        </Card>
      </div>

      {/* stages */}
      <Card>
        <SectionTitle hint={`points above or below expected · ${home}`}>Stage edge</SectionTitle>
        <WithGames log={log}>{(games) => <StageEdges games={games} player={home} />}</WithGames>
      </Card>

      {/* metric tooltips */}
      {activeTooltip && TOOLTIPS[activeTooltip] && createPortal(
        <div style={{ position: 'fixed', top: '50%', left: '50%', transform: 'translate(-50%,-50%)', background: 'var(--deep2)', border: '1px solid var(--border-light)', borderRadius: 10, padding: 14, width: 280, fontSize: 12, color: 'var(--fg)', lineHeight: 1.5, zIndex: 9999, boxShadow: '0 8px 24px rgba(0,0,0,0.8)', pointerEvents: 'none' }}>
          <div style={{ fontWeight: 700, marginBottom: 6, color: 'var(--yellow)' }}>{TOOLTIPS[activeTooltip].title}</div>
          {TOOLTIPS[activeTooltip].body}
        </div>,
        document.body,
      )}
    </PageColumn>
  );
};

export default StatsPage;
