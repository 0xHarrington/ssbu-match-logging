import React, { useCallback, useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import styles from './UserStats.module.css';
import CharacterDisplay from '../CharacterDisplay';
import { LoadingState, ErrorState } from '../Feedback';
import { stageImages } from '../../lib/stages';
import type { Player } from '../../types';
import { Card, SectionTitle } from '../ui';
import { WithGames, useGameLog } from '../../charts/GameCharts';
import { FighterList } from '../../charts/RateRows';
import { DayTimeGrid, HourlyRates } from '../../charts/TimeOfDay';
import { MonthlyWinRate, RollingWinRate } from '../../charts/WinRateCharts';
import { fighterOf } from '../../charts/gameLog';
import { shownRate } from '../../charts/scales';

interface CharacterStats {
  character: string;
  winRate: number;
  totalGames: number;
}

interface StageStats {
  stage: string;
  winRate: number;
  totalGames: number;
  wins: number;
  losses: number;
}

interface MostFacedCharacter {
  character: string;
  games: number;
  wins: number;
}

interface UserStatsData {
  overallWinRate: number;
  totalGames: number;
  avgStocksWhenWinning: number;
  currentStreak: {
    count: number;
    type: 'win' | 'loss' | null;
  };
  maxStreak: {
    count: number;
    type: 'win' | 'loss' | null;
  };
  recentPerformance: {
    games: number;
    winRate: number;
  };
  characterStats: CharacterStats[];
  stageStats: StageStats[];
  mostFacedCharacters: MostFacedCharacter[];
}

const CHART_PAIR: React.CSSProperties = {
  display: 'grid',
  gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 400px), 1fr))',
  gap: '1rem',
  marginBottom: '1rem',
};

/** "1 win", "2 wins", "3 losses" */
const streakLabel = (count: number, type: 'win' | 'loss' | null): string =>
  type === null ? 'none' : `${count} ${count === 1 ? type : type === 'win' ? 'wins' : 'losses'}`;

export const UserStats: React.FC = () => {
  const { username: rawUsername = '' } = useParams<{ username: string }>();
  // The API resolves any casing; canonicalize here too so colors and the
  // heading match (login names are lowercase: /users/matt).
  const lowered = rawUsername.trim().toLowerCase();
  const username = lowered === 'shayne' ? 'Shayne' : lowered === 'matt' ? 'Matt' : rawUsername;
  const [stats, setStats] = useState<UserStatsData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selectedCharacter, setSelectedCharacter] = useState<string | null>(null);
  const log = useGameLog();

  const fetchStats = useCallback(async () => {
    if (!username) {
      setError('Username is required');
      setLoading(false);
      return;
    }

    setLoading(true);
    setError(null);
    try {
      const response = await fetch(`/api/users/${username}/stats`);
      if (!response.ok) {
        throw new Error('Failed to fetch user stats');
      }
      const data = await response.json();
      setStats(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'An error occurred');
    } finally {
      setLoading(false);
    }
  }, [username]);

  useEffect(() => {
    fetchStats();
  }, [fetchStats]);

  // Early returns after all hooks
  if (loading) return <LoadingState label="Loading stats..." />;
  if (error) return <ErrorState message={error} onRetry={fetchStats} />;
  if (!stats) return <ErrorState message="No stats available" onRetry={fetchStats} />;

  // Calculate win rate trend (comparing recent to overall)
  const winRateTrend = stats.recentPerformance.winRate - stats.overallWinRate;
  const trendDirection = winRateTrend >= 0 ? 'positive' : 'negative';
  
  // characterStats only holds fighters with enough games for a win rate.
  const mostPlayedChar = stats.characterStats[0];
  const bestChar = [...stats.characterStats].sort((a, b) => b.winRate - a.winRate)[0];

  const openPlayerTearsheet = () => {
    window.open(`/player-tearsheet?username=${username}`, '_blank');
  };

  const player: Player = username === 'Shayne' ? 'Shayne' : 'Matt';

  return (
    <div className={styles['stats-container']}>
      {/* Compact Header */}
      <div className={styles['stats-header']}>
        <div className={styles['stats-header-content']}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.5rem' }}>
            <h1 style={{ fontSize: '1.8rem', margin: 0 }}>{username}'s Dashboard</h1>
            <button
              onClick={openPlayerTearsheet}
              style={{
                padding: '0.6rem 1.2rem',
                background: '#83a598',
                color: '#282828',
                border: 'none',
                borderRadius: '8px',
                fontSize: '0.9rem',
                fontWeight: 'bold',
                cursor: 'pointer',
                transition: 'all 0.2s',
                boxShadow: '0 2px 8px rgba(131, 165, 152, 0.3)'
              }}
              onMouseEnter={(e) => {
                e.currentTarget.style.background = '#a3c0b8';
                e.currentTarget.style.transform = 'translateY(-2px)';
                e.currentTarget.style.boxShadow = '0 4px 12px rgba(131, 165, 152, 0.4)';
              }}
              onMouseLeave={(e) => {
                e.currentTarget.style.background = '#83a598';
                e.currentTarget.style.transform = 'translateY(0)';
                e.currentTarget.style.boxShadow = '0 2px 8px rgba(131, 165, 152, 0.3)';
              }}
            >
              📊 View Tearsheet
            </button>
          </div>
          <p className={styles['stats-subtitle']} style={{ fontSize: '0.95rem', margin: '0.5rem 0' }}>
            {stats.totalGames} matches • <span className={styles['player-tag']}>{stats.overallWinRate.toFixed(1)}% WR</span>
          </p>
          
          <div className={styles['stats-summary']} style={{ gap: '1rem', marginTop: '1rem', paddingTop: '1rem' }}>
            <div className={styles['summary-item']} style={{ padding: '0.25rem' }}>
              <div className={styles['summary-label']} style={{ fontSize: '0.75rem', marginBottom: '0.3rem' }}>Most Played</div>
              <div className={styles['summary-value']} style={{ fontSize: '1.1rem' }}>
                <div className={styles['character-name']}>
                  {mostPlayedChar && <CharacterDisplay character={mostPlayedChar.character} />}
                </div>
                <div className={styles['stat-subtitle']} style={{ fontSize: '0.75rem' }}>
                  {mostPlayedChar ? `${mostPlayedChar.totalGames} games` : 'N/A'}
                </div>
              </div>
            </div>
            
            <div className={styles['summary-item']} style={{ padding: '0.25rem' }}>
              <div className={styles['summary-label']} style={{ fontSize: '0.75rem', marginBottom: '0.3rem' }}>Best Character</div>
              <div className={styles['summary-value']} style={{ fontSize: '1.1rem' }}>
                <div className={styles['character-name']}>
                  {bestChar && <CharacterDisplay character={bestChar.character} />}
                </div>
                <div className={styles['stat-subtitle']} style={{ fontSize: '0.75rem' }}>
                  {bestChar ? `${bestChar.winRate.toFixed(1)}%` : 'N/A'}
                </div>
              </div>
            </div>

            <div className={styles['summary-item']} style={{ padding: '0.25rem' }}>
              <div className={styles['summary-label']} style={{ fontSize: '0.75rem', marginBottom: '0.3rem' }}>Streak</div>
              <div className={`${styles['summary-value']} ${styles[stats.currentStreak.type || '']}`} style={{ fontSize: '1.1rem' }}>
                {streakLabel(stats.currentStreak.count, stats.currentStreak.type)}
                <div className={styles['stat-subtitle']} style={{ fontSize: '0.75rem' }}>
                  Max: {stats.maxStreak.count}
                </div>
              </div>
            </div>
            
            <div className={styles['summary-item']} style={{ padding: '0.25rem' }}>
              <div className={styles['summary-label']} style={{ fontSize: '0.75rem', marginBottom: '0.3rem' }}>Recent Form</div>
              <div className={`${styles['summary-value']} ${styles[trendDirection]}`} style={{ fontSize: '1.1rem' }}>
                {stats.recentPerformance.winRate.toFixed(1)}%
                <div className={styles['stat-subtitle']} style={{ fontSize: '0.75rem' }}>
                  Last {stats.recentPerformance.games}
                </div>
              </div>
            </div>

            <div className={styles['summary-item']} style={{ padding: '0.25rem' }}>
              <div className={styles['summary-label']} style={{ fontSize: '0.75rem', marginBottom: '0.3rem' }}>Avg Stocks</div>
              <div className={styles['summary-value']} style={{ fontSize: '1.1rem' }}>
                {stats.avgStocksWhenWinning.toFixed(2)}
                <div className={styles['stat-subtitle']} style={{ fontSize: '0.75rem' }}>
                  When winning
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Win rate over time */}
      <div style={CHART_PAIR}>
        <Card>
          <SectionTitle hint="rolling 100 games">Win rate over time</SectionTitle>
          <WithGames log={log}>{(games) => <RollingWinRate games={games} player={player} />}</WithGames>
        </Card>
        <Card>
          <SectionTitle>Win rate by month</SectionTitle>
          <WithGames log={log}>{(games) => <MonthlyWinRate games={games} player={player} />}</WithGames>
        </Card>
      </div>

      {/* Time of day, for every fighter or one */}
      <Card style={{ marginBottom: '1rem' }}>
          <SectionTitle hint={selectedCharacter ?? 'all fighters'}>When {username} plays, and how it goes</SectionTitle>
          <WithGames log={log}>
            {(all) => {
              const games = selectedCharacter ? all.filter((g) => fighterOf(g, player) === selectedCharacter) : all;
              return (
                <div style={{ ...CHART_PAIR, gap: 28, marginBottom: 0 }}>
                  <div style={{ minWidth: 0 }}><DayTimeGrid games={games} player={player} /></div>
                  <div style={{ minWidth: 0 }}><HourlyRates games={games} player={player} /></div>
                </div>
              );
            }}
          </WithGames>
          
          {/* Character Filter */}
          {stats && stats.characterStats && stats.characterStats.length > 0 && (
            <div style={{ marginTop: '0.75rem', paddingTop: '0.75rem', borderTop: '1px solid #504945' }}>
              <div style={{ fontSize: '0.75rem', color: '#a89984', marginBottom: '0.5rem', textAlign: 'center' }}>
                Filter by Character:
              </div>
              <div style={{ display: 'flex', gap: '0.5rem', justifyContent: 'center', flexWrap: 'wrap' }}>
                <button
                  onClick={() => setSelectedCharacter(null)}
                  style={{
                    padding: '0.4rem 0.6rem',
                    background: selectedCharacter === null ? '#83a598' : '#3c3836',
                    color: selectedCharacter === null ? '#282828' : '#ebdbb2',
                    border: '1px solid #504945',
                    borderRadius: '6px',
                    fontSize: '0.7rem',
                    cursor: 'pointer',
                    transition: 'all 0.2s',
                    fontWeight: selectedCharacter === null ? 'bold' : 'normal'
                  }}
                  onMouseEnter={(e) => {
                    if (selectedCharacter !== null) e.currentTarget.style.background = '#504945';
                  }}
                  onMouseLeave={(e) => {
                    if (selectedCharacter !== null) e.currentTarget.style.background = '#3c3836';
                  }}
                >
                  All Characters
                </button>
                {stats.characterStats.slice(0, 8).map((charStat) => (
                  <button
                    key={charStat.character}
                    onClick={() => setSelectedCharacter(charStat.character)}
                    style={{
                      padding: '0.3rem',
                      background: selectedCharacter === charStat.character ? '#83a598' : '#3c3836',
                      border: selectedCharacter === charStat.character ? '2px solid #83a598' : '1px solid #504945',
                      borderRadius: '6px',
                      cursor: 'pointer',
                      transition: 'all 0.2s',
                      display: 'flex',
                      alignItems: 'center',
                      gap: '0.3rem'
                    }}
                    onMouseEnter={(e) => {
                      if (selectedCharacter !== charStat.character) e.currentTarget.style.background = '#504945';
                    }}
                    onMouseLeave={(e) => {
                      if (selectedCharacter !== charStat.character) e.currentTarget.style.background = '#3c3836';
                    }}
                    title={`${charStat.character} (${charStat.totalGames} games, ${charStat.winRate.toFixed(1)}% WR)`}
                  >
                    <CharacterDisplay character={charStat.character} hideText={true} />
                    <span style={{ fontSize: '0.65rem', color: selectedCharacter === charStat.character ? '#282828' : '#a89984' }}>
                      {charStat.totalGames}
                    </span>
                  </button>
                ))}
              </div>
            </div>
          )}
      </Card>

      {/* Character & Stage Performance */}
      <div style={{ display: 'grid', gap: '1rem' }}>
        {/* Character Performance */}
        <Card>
          <SectionTitle hint="most played first">Fighters</SectionTitle>
          <WithGames log={log}>{(games) => <FighterList games={games} player={player} />}</WithGames>
        </Card>

        {/* Stage Performance */}
        <div className="card" style={{ padding: '1rem' }}>
          <h2 style={{ fontSize: '1.1rem', marginBottom: '0.75rem' }}>🎯 Stage Performance</h2>
          <div style={{ 
            display: 'grid', 
            gridTemplateColumns: 'repeat(auto-fill, minmax(160px, 1fr))', 
            gap: '0.75rem' 
          }}>
            {stats.stageStats
              .filter(stat => stat.stage !== 'No Stage' && stat.stage !== 'Northern Cave')
              .map((stat) => {
              const winRate = Math.round(stat.winRate);
              const color = winRate >= 60 ? '#b8bb26' : 
                           winRate >= 50 ? '#83a598' : 
                           winRate >= 40 ? '#fe8019' : '#fb4934';
              
              return (
                <div 
                  key={stat.stage}
                  style={{
                    backgroundImage: stageImages[stat.stage] ? `url(${stageImages[stat.stage]})` : 'none',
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
                    transition: 'all 0.2s',
                    cursor: 'default'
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
                    {stat.stage}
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
                      {stat.wins}W-{stat.losses}L ({stat.totalGames}g)
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {/* Most Faced Characters */}
      {stats.mostFacedCharacters.length > 0 && (
        <div className="card" style={{ padding: '1rem', marginTop: '1rem' }}>
          <h2 style={{ fontSize: '1.1rem', marginBottom: '0.75rem' }}>🤺 Most Faced Opponents</h2>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(180px, 1fr))', gap: '0.5rem' }}>
            {stats.mostFacedCharacters.slice(0, 6).map((opponent) => (
              <div key={opponent.character} style={{
                background: '#32302f',
                borderRadius: '6px',
                padding: '0.6rem',
                border: '1px solid #3c3836',
                display: 'flex',
                alignItems: 'center',
                gap: '0.5rem'
              }}>
                <CharacterDisplay character={opponent.character} hideText={true} />
                <div style={{ flex: 1 }}>
                  <div style={{ fontSize: '0.8rem', fontWeight: 'bold', color: '#ebdbb2' }}>{opponent.character}</div>
                  <div style={{ fontSize: '0.7rem', color: '#a89984' }}>
                    {opponent.wins}W-{opponent.games - opponent.wins}L ({opponent.games} games)
                  </div>
                  {shownRate(opponent.wins, opponent.games) && (
                    <div style={{ fontSize: '0.75rem', fontWeight: 'bold', color: opponent.wins / opponent.games >= 0.5 ? '#b8bb26' : '#fb4934' }}>
                      {shownRate(opponent.wins, opponent.games)} WR
                    </div>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}; 