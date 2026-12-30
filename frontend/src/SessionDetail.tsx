import { useEffect, useState, type CSSProperties } from 'react';
import { useParams, Link } from 'react-router-dom';
import CharacterDisplay from './components/CharacterDisplay';
import MatchEditorModal, { type EditableMatch } from './components/MatchEditorModal';
import { LoadingState, ErrorState } from './components/Feedback';
import { stageImages } from './lib/stages';
import { PageColumn, SectionTitle, Card, GlowPanel } from './components/ui';
import { useLinkedPercents } from './hooks/useLinkedPercents';
import ChartButton from './session/components/ChartButton';
import DamageModal from './session/components/DamageModal';
import { SplitBar } from './session/components/bars';
import { clockTime, sessionDisplayName, formatDuration, matchTime, parseStocks, stocksLabel } from './session/format';
import { DamageStatsCard } from './charts/DamageStatsCard';
import { NightStory, type StoryGame } from './charts/Leads';
import { TugOfWar } from './charts/TugOfWar';
import { hasEnough } from './charts/minGames';
import { getAllTimeStats } from './lib/api';
import type { Player } from './types';
import { useViewer } from './viewer';

interface SessionStats {
  success: boolean;
  session_id: string;
  start_time: string;
  end_time: string;
  total_games: number;
  shayne_wins: number;
  matt_wins: number;
  shayne_characters: { [key: string]: number };
  matt_characters: { [key: string]: number };
  stage_stats: Array<{ stage: string; count: number }>;
  matchup_stats: Array<{
    shayne_character: string;
    matt_character: string;
    total_games: number;
    shayne_wins: number;
    matt_wins: number;
  }>;
}

interface SessionMatchesResponse {
  success: boolean;
  matches: EditableMatch[];
  total: number;
  message?: string;
}

// Home/away lookups over the fixed-name payloads: order follows the viewer
// (home first), colors follow the player.
const WIN_KEY = { Shayne: 'shayne_wins', Matt: 'matt_wins' } as const satisfies Record<Player, string>;
const CHAR_KEY = { Shayne: 'shayne_character', Matt: 'matt_character' } as const satisfies Record<Player, string>;
const CHARS_KEY = { Shayne: 'shayne_characters', Matt: 'matt_characters' } as const satisfies Record<Player, string>;
const CSS_COLOR: Record<Player, string> = { Shayne: 'var(--shayne)', Matt: 'var(--matt)' };

/** Takes the same room on a match without a chart, so the columns line up. */
const CHART_BUTTON: CSSProperties = { width: 24, padding: 5, boxSizing: 'border-box', background: 'none', border: 'none', color: 'var(--gray)', lineHeight: 1 };

function SessionDetail() {
  const { home, away } = useViewer();
  const { session_id } = useParams<{ session_id: string }>();
  const [stats, setStats] = useState<SessionStats | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [matches, setMatches] = useState<EditableMatch[]>([]);
  const [matchesLoading, setMatchesLoading] = useState(true);
  const [matchesError, setMatchesError] = useState<string | null>(null);
  const [editingMatch, setEditingMatch] = useState<EditableMatch | null>(null);
  const [chartMatch, setChartMatch] = useState<EditableMatch | null>(null);
  const linked = useLinkedPercents(matches.length > 0 ? matches : null);
  const anyLinked = matches.some((m) => linked.has(m.match_id));
  const [allTimeRate, setAllTimeRate] = useState<number | null>(null);

  // Only a reference mark beside this session's score, so the page does without
  // it if the request fails.
  useEffect(() => {
    let active = true;
    getAllTimeStats()
      .then((all) => active && setAllTimeRate(home === 'Matt' ? all.matt_win_rate : all.shayne_win_rate))
      .catch((err) => console.error('Error fetching all-time stats:', err));
    return () => {
      active = false;
    };
  }, [home]);

  useEffect(() => {
    if (session_id) {
      fetchSessionStats();
      fetchMatches();
    }
  }, [session_id]);

  const fetchSessionStats = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/sessions/${session_id}`);
      const data = await res.json();

      if (!data.success) {
        throw new Error(data.message || 'Failed to load session stats');
      }

      setStats(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load session');
    } finally {
      setLoading(false);
    }
  };

  const fetchMatches = async () => {
    if (!session_id) return;
    setMatchesLoading(true);
    setMatchesError(null);
    try {
      const res = await fetch(`/api/matches?session_id=${encodeURIComponent(session_id)}&limit=200`);
      const data: SessionMatchesResponse = await res.json();

      if (!data.success) {
        throw new Error(data.message || 'Failed to load session matches');
      }

      setMatches(data.matches);
    } catch (err: unknown) {
      setMatchesError(err instanceof Error ? err.message : String(err));
    } finally {
      setMatchesLoading(false);
    }
  };

  const handleMatchSaved = () => {
    fetchMatches();
    fetchSessionStats();
  };

  // The API lists matches newest first; the story reads oldest first. It needs
  // every game, so it waits until the list is complete.
  const story: StoryGame[] =
    stats && matches.length === stats.total_games
      ? [...matches].reverse().map((m) => ({
          winner: m.winner === 'Shayne' ? 'Shayne' : 'Matt',
          matt: m.matt_character,
          shayne: m.shayne_character,
          stocks: parseStocks(m.stocks_remaining ?? null),
          time: clockTime(m.datetime),
        }))
      : [];

  const formatTimeOfDay = (dateStr: string) => {
    const date = new Date(dateStr);
    return date.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
  };

  const formatDatePart = (dateStr: string) => {
    const date = new Date(dateStr);
    return date.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
  };

  const durationMinutes = () => {
    if (!stats) return 0;
    const start = new Date(stats.start_time);
    const end = new Date(stats.end_time);
    return Math.floor((end.getTime() - start.getTime()) / 60000);
  };

  const handleGenerateTearsheet = () => {
    window.open(`/session-tearsheet?session_id=${session_id}`, '_blank', 'width=900,height=1200');
  };

  if (loading) {
    return <LoadingState label="Loading session..." />;
  }

  if (error || !stats) {
    return <ErrorState message={`Error: ${error || 'Session not found'}`} onRetry={fetchSessionStats} />;
  }

  return (
    <PageColumn gap={24}>
      {/* Back link */}
      <Link
        to="/sessions"
        style={{
          fontFamily: 'var(--font-mono)',
          fontSize: 12,
          color: 'var(--blue)',
          textDecoration: 'none',
        }}
      >
        ← Back to Sessions
      </Link>

      {/* Header */}
      <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 20, flexWrap: 'wrap' }}>
        <div style={{ minWidth: 0 }}>
          <h2 style={{ fontSize: 26, fontWeight: 700, color: 'var(--fg-light)', letterSpacing: '-0.5px', margin: 0, fontFamily: 'var(--font-display)' }}>
            {sessionDisplayName(stats.start_time)}
          </h2>
          <div style={{ fontFamily: 'var(--font-mono)', fontSize: 12, color: 'var(--gray)', marginTop: 6 }}>
            {formatDatePart(stats.start_time)} · {formatTimeOfDay(stats.start_time)} → {formatTimeOfDay(stats.end_time)}
          </div>
          <div style={{ fontFamily: 'var(--font-mono)', fontSize: 11, color: 'var(--faint)', marginTop: 2 }}>
            Duration: {formatDuration(durationMinutes())}
          </div>
        </div>

        <button
          onClick={handleGenerateTearsheet}
          style={{
            background: 'var(--blue)',
            border: 'none',
            borderRadius: 12,
            padding: '11px 18px',
            color: 'var(--deep0)',
            fontFamily: 'var(--font-display)',
            fontSize: 13,
            fontWeight: 700,
            cursor: 'pointer',
          }}
        >
          Generate tearsheet
        </button>
      </div>

      {/* Score hero */}
      <GlowPanel style={{ padding: '28px 32px' }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 24, flexWrap: 'wrap' }}>
          <div>
            <div style={{ fontFamily: 'var(--font-mono)', fontSize: 11, color: 'var(--gray)', letterSpacing: 2, marginBottom: 12 }}>
              SESSION SCORE
            </div>
            <div style={{ display: 'flex', alignItems: 'baseline', gap: 20 }}>
              <div>
                <div style={{ fontFamily: 'var(--font-mono)', fontSize: 56, fontWeight: 700, color: CSS_COLOR[home], lineHeight: 1 }}>
                  {stats[WIN_KEY[home]]}
                </div>
                <div style={{ fontSize: 13, color: 'var(--gray)', marginTop: 4 }}>{home}</div>
              </div>
              <div style={{ fontFamily: 'var(--font-mono)', fontSize: 36, color: 'var(--border-light)' }}>–</div>
              <div>
                <div style={{ fontFamily: 'var(--font-mono)', fontSize: 56, fontWeight: 700, color: CSS_COLOR[away], lineHeight: 1 }}>
                  {stats[WIN_KEY[away]]}
                </div>
                <div style={{ fontSize: 13, color: 'var(--gray)', marginTop: 4 }}>{away}</div>
              </div>
            </div>
            <div style={{ fontFamily: 'var(--font-mono)', fontSize: 12, color: 'var(--gray)', marginTop: 14 }}>
              {stats.total_games} games played
            </div>
          </div>
        </div>
        <div style={{ marginTop: 22 }}>
          {hasEnough(stats.total_games) ? (
            <TugOfWar
              main={{ label: 'this session', rate: (100 * stats[WIN_KEY[home]]) / stats.total_games }}
              other={allTimeRate === null ? undefined : { label: 'all-time', rate: allTimeRate }}
            />
          ) : (
            <SplitBar shayne={stats.shayne_wins} matt={stats.matt_wins} height={10} />
          )}
        </div>
      </GlowPanel>

      {/* The session, game by game */}
      {story.length > 1 && (
        <Card>
          <SectionTitle hint={`${home}'s lead, game by game`}>Story of the night</SectionTitle>
          <NightStory games={story} />
        </Card>
      )}

      {/* Only for a session with timelines */}
      {session_id && anyLinked && <DamageStatsCard sessionId={session_id} matches={matches} />}

      {/* Character matchups */}
      {stats.matchup_stats && stats.matchup_stats.length > 0 && (
        <div>
          <SectionTitle>Character matchups</SectionTitle>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            {stats.matchup_stats.map((matchup, idx) => (
              <div
                key={idx}
                style={{
                  background: 'var(--panel)',
                  border: '1px solid var(--line-2)',
                  borderRadius: 12,
                  padding: '14px 18px',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 12,
                  flexWrap: 'wrap',
                }}
              >
                <div style={{ minWidth: 0 }}>
                  <div style={{ fontSize: 15, fontWeight: 600, display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                    <span style={{ color: CSS_COLOR[home] }}>{matchup[CHAR_KEY[home]]}</span>
                    <span style={{ color: 'var(--faint)', fontSize: 13 }}>vs</span>
                    <span style={{ color: CSS_COLOR[away] }}>{matchup[CHAR_KEY[away]]}</span>
                  </div>
                  <div style={{ fontFamily: 'var(--font-mono)', fontSize: 11, color: 'var(--gray)', marginTop: 3 }}>
                    {matchup.total_games} games
                  </div>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 18 }}>
                  <span style={{ fontFamily: 'var(--font-mono)', fontSize: 22, fontWeight: 700, color: CSS_COLOR[home] }}>
                    {matchup[WIN_KEY[home]]}
                  </span>
                  <span style={{ fontFamily: 'var(--font-mono)', fontSize: 16, color: 'var(--border-light)' }}>–</span>
                  <span style={{ fontFamily: 'var(--font-mono)', fontSize: 22, fontWeight: 700, color: CSS_COLOR[away] }}>
                    {matchup[WIN_KEY[away]]}
                  </span>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Character usage */}
      {(Object.keys(stats.shayne_characters).length > 0 || Object.keys(stats.matt_characters).length > 0) && (
        <div>
          <SectionTitle>Character usage</SectionTitle>
          <div className="char-usage-grid" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 16 }}>
            {[home, away].map((name) => [name, stats[CHARS_KEY[name]], CSS_COLOR[name]] as const).map(([name, chars, color]) => (
              <div
                key={name}
                style={{
                  background: 'var(--panel)',
                  border: '1px solid var(--line-2)',
                  borderRadius: 14,
                  padding: 18,
                }}
              >
                <div style={{ fontSize: 13, fontWeight: 700, color, marginBottom: 14 }}>{name}</div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 9 }}>
                  {Object.entries(chars)
                    .sort(([, a], [, b]) => b - a)
                    .map(([char, count]) => (
                      <div
                        key={char}
                        style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}
                      >
                        <CharacterDisplay character={char} />
                        <span style={{ fontFamily: 'var(--font-mono)', fontSize: 15, fontWeight: 700, color }}>
                          {count}
                        </span>
                      </div>
                    ))}
                </div>
              </div>
            ))}
          </div>
          <style>{`
            @media (max-width: 640px) {
              .char-usage-grid { grid-template-columns: 1fr !important; }
            }
          `}</style>
        </div>
      )}

      {/* Stage breakdown */}
      {stats.stage_stats.length > 0 && (
        <div>
          <SectionTitle>Stage breakdown</SectionTitle>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(140px,1fr))', gap: 12 }}>
            {stats.stage_stats.map((stat) => {
              const img = stageImages[stat.stage];
              return (
                <div
                  key={stat.stage}
                  style={{
                    position: 'relative',
                    overflow: 'hidden',
                    borderRadius: 14,
                    border: '1px solid var(--line)',
                    minHeight: 100,
                    display: 'flex',
                    flexDirection: 'column',
                    justifyContent: 'space-between',
                    padding: 14,
                  }}
                >
                  <div
                    style={{
                      position: 'absolute',
                      inset: 0,
                      backgroundImage: img
                        ? `url(${img})`
                        : 'repeating-linear-gradient(115deg,#2a2624,#2a2624 8px,#302b28 8px,#302b28 16px)',
                      backgroundSize: 'cover',
                      backgroundPosition: 'center',
                    }}
                  />
                  <div style={{ position: 'absolute', inset: 0, background: 'rgba(12,10,9,.55)' }} />
                  <div style={{ position: 'relative', fontSize: 12, color: 'var(--fg-light)', fontWeight: 600 }}>
                    {stat.stage}
                  </div>
                  <div style={{ position: 'relative', fontFamily: 'var(--font-mono)', fontSize: 28, fontWeight: 700, color: 'var(--aqua)' }}>
                    {stat.count}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Matches */}
      <div>
        <SectionTitle>Matches</SectionTitle>
        <Card style={{ borderRadius: 14 }} padding={12}>
          {matchesLoading && (
            <div style={{ fontFamily: 'var(--font-mono)', fontSize: 12, color: 'var(--gray)', padding: 8 }}>Loading matches...</div>
          )}
          {matchesError && (
            <div className="error" style={{ fontSize: 12, padding: 8 }}>{matchesError}</div>
          )}
          {!matchesLoading && !matchesError && matches.length === 0 && (
            <div style={{ fontFamily: 'var(--font-mono)', fontSize: 12, color: 'var(--gray)', padding: 8 }}>No matches found for this session.</div>
          )}
          {!matchesLoading && !matchesError && matches.map((match) => {
            const winColor = match.winner === 'Shayne' ? CSS_COLOR.Shayne : CSS_COLOR.Matt;
            return (
              <div
                key={match.match_id}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 12,
                  flexWrap: 'wrap',
                  padding: '10px 8px',
                  borderBottom: '1px solid var(--line-2)',
                }}
              >
                <span style={{ fontFamily: 'var(--font-mono)', fontSize: 11, color: 'var(--gray)', minWidth: 40 }}>
                  {matchTime(match.datetime)}
                </span>
                <span style={{ flex: 1, minWidth: 160, fontSize: 13, display: 'inline-flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                  <span style={{ color: CSS_COLOR[home] }}>{match[CHAR_KEY[home]]}</span>
                  <span style={{ color: 'var(--faint)', fontSize: 11 }}>vs</span>
                  <span style={{ color: CSS_COLOR[away] }}>{match[CHAR_KEY[away]]}</span>
                </span>
                <span
                  style={{
                    fontFamily: 'var(--font-mono)',
                    fontSize: 11,
                    fontWeight: 700,
                    color: winColor,
                    background: `color-mix(in srgb, ${winColor} 18%, transparent)`,
                    borderRadius: 6,
                    padding: '2px 8px',
                  }}
                >
                  {match.winner}
                </span>
                <span style={{ fontFamily: 'var(--font-mono)', fontSize: 11, color: 'var(--gray)', minWidth: 110 }}>
                  {match.stage || 'No stage'}
                </span>
                <span style={{ fontFamily: 'var(--font-mono)', fontSize: 11, color: 'var(--gray)', minWidth: 44, textAlign: 'right' }}>
                  {stocksLabel(match.stocks_remaining ?? null)}
                </span>
                {linked.has(match.match_id) ? (
                  <ChartButton onClick={() => setChartMatch(match)} style={{ ...CHART_BUTTON, cursor: 'pointer' }} />
                ) : (
                  anyLinked && <span style={CHART_BUTTON} />
                )}
                <button
                  type="button"
                  aria-label="Edit match"
                  title="Edit match"
                  onClick={() => setEditingMatch(match)}
                  style={{
                    background: 'none',
                    border: 'none',
                    color: 'var(--gray)',
                    fontSize: 14,
                    cursor: 'pointer',
                    padding: 2,
                    lineHeight: 1,
                  }}
                >
                  ✎
                </button>
              </div>
            );
          })}
        </Card>
      </div>

      {chartMatch && <DamageModal match={chartMatch} onClose={() => setChartMatch(null)} />}

      {editingMatch && (
        <MatchEditorModal
          match={editingMatch}
          onClose={() => setEditingMatch(null)}
          onSaved={handleMatchSaved}
        />
      )}
    </PageColumn>
  );
}

export default SessionDetail;
