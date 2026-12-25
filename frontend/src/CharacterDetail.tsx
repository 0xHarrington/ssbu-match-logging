import React, { useCallback, useEffect, useState } from 'react';
import { useParams, Link } from 'react-router-dom';
import CharacterDisplay from './components/CharacterDisplay';
import { LoadingState, ErrorState } from './components/Feedback';
import { stageImages } from './lib/stages';
import type { Player } from './types';
import { useViewer } from './viewer';
import { Card, SectionTitle } from './components/ui';
import { WithGames, useGameLog } from './charts/GameCharts';
import { UsageBySession, UsageShare } from './charts/FighterUsage';
import { MatchupDots, PlayerRows } from './charts/RateRows';
import { DayTimeGrid, HourlyRates } from './charts/TimeOfDay';
import { fighterOf } from './charts/gameLog';
import { MIN_GAMES, hasEnough } from './charts/minGames';
import { shownRate } from './charts/scales';
import { rateOf } from './charts/stats';

interface MatchupData {
  opponent: string;
  games: number;
  wins: number;
  losses: number;
  win_rate: number;
}

interface StagePerformance {
  stage: string;
  games: number;
  wins: number;
  win_rate: number;
}

interface PlayerStats {
  games: number;
  wins: number;
  win_rate: number;
}

interface RecentPerformance {
  games: number;
  wins: number;
  win_rate: number;
}

interface CharacterStatsData {
  success: boolean;
  character: string;
  total_games: number;
  global_win_rate: number;
  shayne_stats: PlayerStats;
  matt_stats: PlayerStats;
  best_matchups: MatchupData[];
  worst_matchups: MatchupData[];
  stage_performance: StagePerformance[];
  recent_performance: RecentPerformance;
  shayne_matchups: MatchupData[];
  matt_matchups: MatchupData[];
}

// Home/away lookups over the fixed-name payload: order follows the viewer
// (home first), colors follow the player.
const STATS_KEY = { Shayne: 'shayne_stats', Matt: 'matt_stats' } as const satisfies Record<Player, string>;
const PLAYER_HEX: Record<Player, string> = { Shayne: '#fe8019', Matt: '#b8bb26' };

const CHART_PAIR: React.CSSProperties = {
  display: 'grid',
  gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 400px), 1fr))',
  gap: '1rem',
  marginBottom: '1rem',
};

const CharacterDetail: React.FC = () => {
  const { home, away } = useViewer();
  const { character } = useParams<{ character: string }>();
  const [data, setData] = useState<CharacterStatsData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const log = useGameLog();

  const fetchData = useCallback(async () => {
    if (!character) return;

    setLoading(true);
    setError(null);
    try {
      const response = await fetch(`/api/characters/${encodeURIComponent(character)}/stats`);
      const result = await response.json();
      if (result.success) {
        setData(result);
      } else {
        setError(result.message || 'Failed to load character data');
      }
    } catch {
      setError('Failed to fetch character details');
    } finally {
      setLoading(false);
    }
  }, [character]);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  if (loading) {
    return (
      <div className="stats-container" style={{
        minHeight: '100vh',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center'
      }}>
        <LoadingState label="Loading character details..." />
      </div>
    );
  }

  if (error) {
    return (
      <div className="stats-container" style={{
        minHeight: '100vh',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center'
      }}>
        <ErrorState message={error} onRetry={fetchData} />
      </div>
    );
  }
  
  if (!data || !character) return null;

  // Time of day and usage follow whoever plays this fighter more.
  const mainPlayer = data[STATS_KEY[away]].games > data[STATS_KEY[home]].games ? away : home;
  const players = [home, away].filter((p) => hasEnough(data[STATS_KEY[p]].games));
  const rateColor = (rate: number, games: number) =>
    !hasEnough(games) ? '#a89984' : rate >= 50 ? '#b8bb26' : '#fb4934';
  const recent = data.recent_performance;

  return (
    <div className="stats-container" style={{ 
      maxWidth: '1400px', 
      padding: '1.5rem',
      margin: '0 auto'
    }}>
      {/* Navigation */}
      <div style={{ marginBottom: '1rem' }}>
        <Link 
          to="/characters" 
          style={{ 
            color: '#83a598', 
          textDecoration: 'none', 
            fontSize: '0.9rem',
            display: 'inline-flex',
            alignItems: 'center',
            gap: '0.5rem',
            padding: '0.5rem 1rem',
            background: '#3c3836',
            borderRadius: '8px',
            border: '1px solid #504945',
            transition: 'all 0.2s'
          }}
          onMouseEnter={(e) => {
            e.currentTarget.style.background = '#504945';
            e.currentTarget.style.transform = 'translateX(-4px)';
          }}
          onMouseLeave={(e) => {
            e.currentTarget.style.background = '#3c3836';
            e.currentTarget.style.transform = 'none';
          }}
        >
          ← Back to Characters
        </Link>
      </div>

      {/* Hero Header */}
      <div style={{
        background: 'linear-gradient(135deg, #3c3836 0%, #282828 100%)',
        borderRadius: '16px',
        padding: '2rem',
        border: '1px solid #504945',
        marginBottom: '1.5rem',
        textAlign: 'center',
        boxShadow: '0 4px 12px rgba(0,0,0,0.3)'
      }}>
        <div style={{ 
          display: 'flex', 
          justifyContent: 'center', 
          alignItems: 'center', 
          gap: '1rem', 
          marginBottom: '1.5rem' 
        }}>
          <CharacterDisplay character={character} hideText={false} />
        </div>
        
        <div style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(140px, 1fr))',
          gap: '1.5rem',
          marginTop: '1.5rem'
        }}>
          <div>
            <div style={{ 
              fontSize: '0.7rem', 
              color: '#a89984', 
              marginBottom: '0.5rem',
              textTransform: 'uppercase',
              letterSpacing: '0.5px'
            }}>
              Total Games
            </div>
            <div style={{ fontSize: '2rem', fontWeight: 'bold', color: '#83a598' }}>
              {data.total_games}
            </div>
          </div>
          <div>
            <div style={{ 
              fontSize: '0.7rem', 
              color: '#a89984', 
              marginBottom: '0.5rem',
              textTransform: 'uppercase',
              letterSpacing: '0.5px'
            }}>
              Overall Win Rate
            </div>
            <div style={{ 
              fontSize: '2rem', 
              fontWeight: 'bold', 
              color: rateColor(data.global_win_rate, data.total_games)
            }}>
              {hasEnough(data.total_games) ? `${data.global_win_rate}%` : '–'}
            </div>
          </div>
          <div>
            <div style={{ 
              fontSize: '0.7rem', 
              color: '#a89984', 
              marginBottom: '0.5rem',
              textTransform: 'uppercase',
              letterSpacing: '0.5px'
            }}>
              Recent Form
            </div>
            <div style={{ 
              fontSize: '2rem', 
              fontWeight: 'bold', 
              color: rateColor(recent.win_rate, recent.games)
            }}>
              {shownRate(recent.wins, recent.games) ?? `${recent.wins}–${recent.games - recent.wins}`}
            </div>
            <div style={{ fontSize: '0.7rem', color: '#a89984', marginTop: '0.25rem' }}>
              Last {recent.games} games
            </div>
          </div>
        </div>
      </div>

      {/* Player comparison and matchups */}
      <div style={CHART_PAIR}>
        <Card>
          <SectionTitle hint={character}>Player comparison</SectionTitle>
          <PlayerRows
            stats={{
              Matt: rateOf(data.matt_stats.wins, data.matt_stats.games),
              Shayne: rateOf(data.shayne_stats.wins, data.shayne_stats.games),
            }}
          />
        </Card>
        {players.map((player) => (
          <Card key={player}>
            <SectionTitle hint={`${player}'s win rate`}>{player}’s {character} by opponent</SectionTitle>
            <WithGames log={log}>{(games) => <MatchupDots games={games} player={player} fighter={character} />}</WithGames>
          </Card>
        ))}
      </div>

      {/* Time of day */}
      {hasEnough(data[STATS_KEY[mainPlayer]].games) && (
        <div style={CHART_PAIR}>
          <Card>
            <SectionTitle hint={`${mainPlayer}'s ${character}`}>By night and time</SectionTitle>
            <WithGames log={log}>
              {(games) => <DayTimeGrid games={games.filter((g) => fighterOf(g, mainPlayer) === character)} player={mainPlayer} />}
            </WithGames>
          </Card>
          <Card>
            <SectionTitle hint={`${mainPlayer}'s ${character}`}>By hour</SectionTitle>
            <WithGames log={log}>
              {(games) => <HourlyRates games={games.filter((g) => fighterOf(g, mainPlayer) === character)} player={mainPlayer} />}
            </WithGames>
          </Card>
        </div>
      )}

      {/* Player Stats & Stage Performance - Side by Side Cards */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 400px), 1fr))', gap: '1rem', marginBottom: '1.5rem' }}>
        {/* Player Performance Card */}
        <div className="card" style={{ padding: '1rem' }}>
          <h2 style={{ fontSize: '1.1rem', marginBottom: '0.75rem' }}>👥 Player Performance</h2>
          
          {[home, away].map((player, i) => {
            const ps = data[STATS_KEY[player]];
            const losses = ps.games - ps.wins;
            const diff = ps.wins - losses;
            return (
              <div
                key={player}
                style={{
                  background: '#32302f',
                  borderRadius: '8px',
                  padding: '0.75rem',
                  marginBottom: i === 0 ? '0.5rem' : undefined,
                  border: `2px solid ${PLAYER_HEX[player]}`,
                }}
              >
                <div style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  marginBottom: '0.5rem'
                }}>
                  <h3 style={{
                    color: PLAYER_HEX[player],
                    fontSize: '0.85rem',
                    fontWeight: 'bold',
                    textTransform: 'uppercase',
                    letterSpacing: '0.5px',
                    margin: 0
                  }}>
                    {player}
                  </h3>
                  <div style={{
                    fontSize: hasEnough(ps.games) ? '1.5rem' : '0.85rem',
                    fontWeight: 'bold',
                    color: rateColor(ps.win_rate, ps.games)
                  }}>
                    {shownRate(ps.wins, ps.games) ?? `under ${MIN_GAMES} games`}
                  </div>
                </div>
                <div style={{
                  display: 'grid',
                  gridTemplateColumns: 'repeat(4, 1fr)',
                  gap: '0.5rem',
                  fontSize: '0.75rem'
                }}>
                  {([
                    ['Games', ps.games, '#ebdbb2'],
                    ['Wins', ps.wins, '#b8bb26'],
                    ['Losses', losses, '#fb4934'],
                    ['Diff', diff > 0 ? `+${diff}` : diff, '#83a598'],
                  ] as const).map(([label, value, color]) => (
                    <div key={label} style={{ textAlign: 'center' }}>
                      <div style={{ fontSize: '1.1rem', fontWeight: 'bold', color }}>
                        {value}
                      </div>
                      <div style={{ fontSize: '0.6rem', color: '#a89984', textTransform: 'uppercase' }}>
                        {label}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            );
          })}
        </div>

        {/* Stage Performance Card */}
        {data.stage_performance.length > 0 && (
          <div className="card" style={{ padding: '1rem' }}>
            <h2 style={{ fontSize: '1.1rem', marginBottom: '0.75rem' }}>🎯 Stage Performance</h2>
            <div style={{ 
              display: 'grid', 
              gridTemplateColumns: 'repeat(auto-fill, minmax(130px, 1fr))', 
              gap: '0.75rem' 
            }}>
              {data.stage_performance
                .filter(stage => stage.stage !== 'No Stage' && stage.stage !== 'Northern Cave')
                .sort((a, b) => b.win_rate - a.win_rate)
                .slice(0, 9)
                .map(stage => {
                const winRate = Math.round(stage.win_rate);
                const color = winRate >= 60 ? '#b8bb26' : 
                             winRate >= 50 ? '#83a598' : 
                             winRate >= 40 ? '#fe8019' : '#fb4934';
                
                return (
                  <div 
                    key={stage.stage}
                    style={{
                      backgroundImage: stageImages[stage.stage] ? `url(${stageImages[stage.stage]})` : 'none',
                      backgroundSize: 'cover',
                      backgroundPosition: 'center',
                      borderRadius: '12px',
                      padding: '1rem',
                      minHeight: '100px',
                      display: 'flex',
                      flexDirection: 'column',
                      justifyContent: 'space-between',
                      position: 'relative',
                      overflow: 'hidden',
                      border: '2px solid #504945',
                      transition: 'all 0.2s'
                    }}
                    onMouseEnter={(e) => {
                      e.currentTarget.style.transform = 'translateY(-2px)';
                      e.currentTarget.style.boxShadow = '0 6px 16px rgba(0,0,0,0.4)';
                    }}
                    onMouseLeave={(e) => {
                      e.currentTarget.style.transform = 'none';
                      e.currentTarget.style.boxShadow = 'none';
                    }}
                  >
                    <div style={{
                      position: 'absolute',
                      top: 0,
                      left: 0,
                      right: 0,
                      bottom: 0,
                      backgroundColor: 'rgba(0, 0, 0, 0.65)',
                      zIndex: 1,
                    }} />
                    <div style={{ 
                      position: 'relative',
                      zIndex: 2,
                      fontSize: '0.85rem',
                      color: '#fbf1c7',
                      fontWeight: 'bold',
                      textShadow: '0 2px 4px rgba(0,0,0,0.9)',
                      marginBottom: '0.5rem'
                    }}>
                      {stage.stage}
                    </div>
                    <div style={{
                      position: 'relative',
                      zIndex: 2
                    }}>
                      <div style={{ 
                        fontSize: '2rem',
                        fontWeight: 'bold',
                        color: color,
                        textShadow: '0 2px 4px rgba(0,0,0,0.9)',
                        lineHeight: 1
                      }}>
                        {winRate}%
                      </div>
                      <div style={{
                        fontSize: '0.75rem',
                        color: '#a89984',
                        textShadow: '0 2px 4px rgba(0,0,0,0.9)',
                        marginTop: '0.25rem'
                      }}>
                        {stage.wins}W-{stage.games - stage.wins}L ({stage.games}g)
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>

      {/* Usage over time */}
      {data.total_games > 0 && (
        <div style={CHART_PAIR}>
          <Card>
            <SectionTitle hint={`share of ${mainPlayer}'s games`}>How often {mainPlayer} picks {character}</SectionTitle>
            <WithGames log={log}>{(games) => <UsageShare games={games} player={mainPlayer} fighter={character} />}</WithGames>
          </Card>
          <Card>
            <SectionTitle hint={`${mainPlayer}'s games`}>Games per session</SectionTitle>
            <WithGames log={log}>{(games) => <UsageBySession games={games} player={mainPlayer} fighter={character} />}</WithGames>
          </Card>
        </div>
      )}

      {/* Matchups - Enhanced Side by Side */}
      <div style={{
        display: 'grid',
        gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 320px), 1fr))',
        gap: '1rem'
      }}>
        {/* Best Matchups */}
        <div style={{
          background: '#3c3836',
          borderRadius: '12px',
          padding: '1.25rem',
          border: '1px solid #504945',
          boxShadow: '0 2px 8px rgba(0,0,0,0.2)'
        }}>
          <h3 style={{ 
            color: '#b8bb26', 
            marginBottom: '0.75rem', 
            fontSize: '1.1rem',
            fontWeight: 'bold',
            display: 'flex',
            alignItems: 'center',
            gap: '0.5rem'
          }}>
            ✅ Best Matchups
          </h3>
          <div style={{ 
            fontSize: '0.7rem', 
            color: '#a89984', 
            marginBottom: '1rem',
            padding: '0.5rem',
            background: '#282828',
            borderRadius: '6px',
            textAlign: 'center'
          }}>
            At least {MIN_GAMES} games, 50% or better
          </div>
          {data.best_matchups.length > 0 ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
              {data.best_matchups.map((matchup) => (
                <div key={matchup.opponent} style={{
                  background: '#282828',
                  borderRadius: '8px',
                  padding: '0.75rem',
                  border: '1px solid #3c3836',
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  transition: 'all 0.2s'
                }}
                onMouseEnter={(e) => {
                  e.currentTarget.style.background = '#3c3836';
                  e.currentTarget.style.borderColor = '#b8bb26';
                }}
                onMouseLeave={(e) => {
                  e.currentTarget.style.background = '#282828';
                  e.currentTarget.style.borderColor = '#3c3836';
                }}>
                  <CharacterDisplay character={matchup.opponent} />
                  <div style={{ textAlign: 'right' }}>
                    <div style={{ 
                      fontSize: '1.2rem', 
                      fontWeight: 'bold', 
                      color: '#b8bb26',
                      marginBottom: '0.25rem'
                    }}>
                      {Math.round(matchup.win_rate)}%
                    </div>
                    <div style={{ fontSize: '0.7rem', color: '#a89984' }}>
                      {matchup.wins}W-{matchup.losses}L ({matchup.games}g)
                    </div>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <div style={{ 
              color: '#a89984', 
              fontStyle: 'italic', 
              fontSize: '0.85rem',
              textAlign: 'center',
              padding: '2rem 1rem',
              background: '#282828',
              borderRadius: '8px'
            }}>
              No opponent with {MIN_GAMES}+ games is at 50% or better
            </div>
          )}
        </div>

        {/* Worst Matchups */}
        <div style={{
          background: '#3c3836',
          borderRadius: '12px',
          padding: '1.25rem',
          border: '1px solid #504945',
          boxShadow: '0 2px 8px rgba(0,0,0,0.2)'
        }}>
          <h3 style={{ 
            color: '#fb4934', 
            marginBottom: '0.75rem', 
            fontSize: '1.1rem',
            fontWeight: 'bold',
            display: 'flex',
            alignItems: 'center',
            gap: '0.5rem'
          }}>
            ⚠️ Tough Matchups
          </h3>
          <div style={{ 
            fontSize: '0.7rem', 
            color: '#a89984', 
            marginBottom: '1rem',
            padding: '0.5rem',
            background: '#282828',
            borderRadius: '6px',
            textAlign: 'center'
          }}>
            At least {MIN_GAMES} games, under 50%
          </div>
          {data.worst_matchups.length > 0 ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
              {data.worst_matchups.map((matchup) => (
                <div key={matchup.opponent} style={{
                  background: '#282828',
                  borderRadius: '8px',
                  padding: '0.75rem',
                  border: '1px solid #3c3836',
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  transition: 'all 0.2s'
                }}
                onMouseEnter={(e) => {
                  e.currentTarget.style.background = '#3c3836';
                  e.currentTarget.style.borderColor = '#fb4934';
                }}
                onMouseLeave={(e) => {
                  e.currentTarget.style.background = '#282828';
                  e.currentTarget.style.borderColor = '#3c3836';
                }}>
                  <CharacterDisplay character={matchup.opponent} />
                  <div style={{ textAlign: 'right' }}>
                    <div style={{ 
                      fontSize: '1.2rem', 
                      fontWeight: 'bold', 
                      color: '#fb4934',
                      marginBottom: '0.25rem'
                    }}>
                      {Math.round(matchup.win_rate)}%
                    </div>
                    <div style={{ fontSize: '0.7rem', color: '#a89984' }}>
                      {matchup.wins}W-{matchup.losses}L ({matchup.games}g)
                    </div>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <div style={{ 
              color: '#a89984', 
              fontStyle: 'italic', 
              fontSize: '0.85rem',
              textAlign: 'center',
              padding: '2rem 1rem',
              background: '#282828',
              borderRadius: '8px'
            }}>
              No opponent with {MIN_GAMES}+ games is under 50%
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

export default CharacterDetail;
