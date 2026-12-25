import { describe, expect, it } from 'vitest';
import { decodeGameLog, type Game } from './gameLog';
import {
  byDayAndTime,
  byHour,
  fighterRates,
  matchupGrid,
  matchupRates,
  outsideRange,
  rateOf,
  situations,
  stageEdge,
  stockEndings,
} from './stats';
import {
  breaks,
  byMonth,
  emptyRuns,
  leadDomain,
  longestStall,
  monthlyShare,
  nights,
  rollingRate,
  runningScore,
  sessionUsage,
} from './overTime';
import type { Player } from '../types';

const at = (iso: string) => Date.parse(`${iso}Z`) / 60000;

function game(over: Partial<Game> = {}): Game {
  return {
    n: 1,
    t: at('2025-03-01T20:00'),
    matt: 'Falco',
    shayne: 'Fox',
    winner: 'Matt',
    stocks: 2,
    stage: 'Battlefield',
    session: 's1',
    ...over,
  };
}

/** `wins` wins for Matt, then `losses` losses, one minute apart. */
function run(wins: number, losses: number, over: Partial<Game> = {}): Game[] {
  const start = over.t ?? at('2025-03-01T20:00');
  return Array.from({ length: wins + losses }, (_, i) =>
    game({ ...over, t: start + i, winner: i < wins ? 'Matt' : 'Shayne' }),
  );
}

const numbered = (games: Game[]) => games.map((g, i) => ({ ...g, n: i + 1 }));

describe('decodeGameLog', () => {
  it('turns indexed columns into games numbered from 1', () => {
    const games = decodeGameLog({
      fighters: ['Falco', 'Fox'],
      stages: ['No Stage'],
      sessions: ['a'],
      games: { t: [10, 20], matt: [0, 1], shayne: [1, 0], matt_won: [1, 0], stocks: [null, 3], stage: [0, 0], session: [0, 0] },
    });
    expect(games[1]).toEqual({ n: 2, t: 20, matt: 'Fox', shayne: 'Falco', winner: 'Shayne', stocks: 3, stage: 'No Stage', session: 'a' });
    expect(games[0].stocks).toBeNull();
  });
});

describe('rateOf', () => {
  it('gives the 95% Wilson range', () => {
    const r = rateOf(1099, 1750);
    expect(r.rate).toBeCloseTo(62.8, 1);
    expect(r.lo).toBeCloseTo(60.5, 1);
    expect(r.hi).toBeCloseTo(65.0, 1);
  });

  it('keeps the range inside 0-100 at the extremes', () => {
    expect(rateOf(5, 5).hi).toBeLessThanOrEqual(100);
    expect(rateOf(0, 5).lo).toBeGreaterThanOrEqual(0);
  });

  it('is empty rather than NaN with no games', () => {
    expect(rateOf(0, 0)).toMatchObject({ games: 0, rate: 0 });
  });
});

describe('minimum of 25 games', () => {
  const games = [...run(20, 5), ...run(24, 0, { matt: 'Kirby', shayne: 'Snake' })];

  it('leaves out fighters under it and says how many', () => {
    const { rows, left } = fighterRates(games, 'Matt');
    expect(rows.map((r) => r.name)).toEqual(['Falco']);
    expect(left).toEqual({ count: 1, games: 24 });
  });

  it('leaves out opponents under it', () => {
    expect(matchupRates(games, 'Matt', 'Falco').rows.map((r) => r.name)).toEqual(['Fox']);
    expect(matchupRates(games, 'Matt', 'Kirby')).toEqual({ rows: [], left: { count: 1, games: 24 } });
  });

  it('counts wins for whichever player is asked about', () => {
    expect(fighterRates(games, 'Shayne').rows[0]).toMatchObject({ name: 'Fox', games: 25, wins: 5 });
  });
});

describe('time of day', () => {
  it('counts games after midnight as the night before', () => {
    // 2025-03-01 is a Saturday; 1am on the 2nd is still Saturday night.
    const { cells, bins } = byDayAndTime([...run(20, 5), ...run(25, 0, { t: at('2025-03-02T01:00') })], 'Matt');
    expect(cells.map((c) => [c.day, bins[c.bin].label])).toEqual([[5, '8–10p'], [5, '12–2a']]);
  });

  it('drops only the quiet ends of the evening and counts what it dropped', () => {
    const { bins, outside } = byDayAndTime([...run(25, 0), ...run(3, 0, { t: at('2025-03-01T10:00') })], 'Matt');
    expect(bins.map((b) => b.label)).toEqual(['8–10p']);
    expect(outside).toBe(3);
  });

  it('orders hours from the afternoon through the small hours', () => {
    const rows = byHour([...run(25, 0, { t: at('2025-03-01T23:00') }), ...run(25, 0, { t: at('2025-03-02T01:00') })], 'Matt');
    expect(rows.map((r) => r.hour)).toEqual([23, 0, 1]);
    expect(rows[1].games).toBe(0);
  });
});

describe('outsideRange', () => {
  it('finds only rates whose whole range misses the average, with enough games', () => {
    const rows = [{ ...rateOf(90, 100) }, { ...rateOf(60, 100) }, { ...rateOf(10, 10) }];
    expect(outsideRange(rows, 58.5)).toEqual([rows[0]]);
  });
});

describe('matchupGrid', () => {
  it('puts the first player on the rows and lists each pairing once', () => {
    const games = [...run(20, 5), ...run(3, 22, { shayne: 'Snake' })];
    const grid = matchupGrid(games, 'Shayne', 'Matt');
    expect(grid.columns).toEqual(['Falco']);
    expect(grid.cells.find((c) => c.row === 'Snake')).toMatchObject({ column: 'Falco', games: 25, wins: 22 });
  });
});

describe('stockEndings', () => {
  it('counts from the biggest loss to the biggest win, skipping unknown stocks', () => {
    const games = [game({ stocks: 3 }), game({ stocks: 1 }), game({ winner: 'Shayne', stocks: 3 }), game({ stocks: null })];
    expect(stockEndings(games, 'Matt', 'Shayne').all).toEqual({ name: 'All games', games: 3, counts: [1, 0, 0, 1, 0, 1] });
    expect(stockEndings(games, 'Shayne', 'Matt').all.counts).toEqual([1, 0, 1, 0, 0, 1]);
  });
});

describe('stageEdge', () => {
  it('is zero when a stage only looks good because of the matchup played there', () => {
    const games = [
      ...run(40, 10, { stage: 'Smashville' }),
      ...run(10, 40, { stage: 'Battlefield', shayne: 'Snake' }),
    ];
    for (const row of stageEdge(games, 'Matt').rows) expect(row.edge).toBeCloseTo(0, 6);
  });

  it('is positive where the same matchup goes better than usual', () => {
    const { rows, unlogged } = stageEdge(
      [...run(40, 10, { stage: 'Smashville' }), ...run(10, 40), ...run(1, 1, { stage: 'No Stage' })],
      'Matt',
    );
    expect(rows[0].name).toBe('Smashville');
    expect(rows[0].edge).toBeGreaterThan(25);
    expect(rows[0].lo).toBeGreaterThan(0);
    expect(unlogged).toBe(2);
  });
});

describe('situations', () => {
  it('looks back only within a session', () => {
    const games = [
      game({ winner: 'Shayne', session: 'a' }),
      game({ winner: 'Shayne', session: 'a' }),
      game({ winner: 'Matt', session: 'a' }),
      game({ winner: 'Matt', session: 'b' }),
    ];
    const { afterLast } = situations(games, 'Matt');
    const row = (label: string) => afterLast.find((r) => r.name === label);
    expect(row('After 2+ losses')).toMatchObject({ games: 1, wins: 1 });
    expect(row('After a loss')).toMatchObject({ games: 2, wins: 1 });
    expect(row('After a win')).toMatchObject({ games: 0 });
  });

  it('numbers games from the start of each session', () => {
    const { byPoint } = situations([...run(12, 0, { session: 'a' }), ...run(5, 0, { session: 'b' })], 'Matt');
    expect(byPoint[0]).toMatchObject({ name: 'Game 1–10', games: 15 });
    expect(byPoint[1]).toMatchObject({ name: 'Game 11–20', games: 2 });
  });
});

describe('rollingRate', () => {
  it('covers every trailing window and nothing shorter', () => {
    const points = rollingRate(numbered(run(100, 50)), 'Matt', 100);
    expect(points).toHaveLength(51);
    expect(points[0]).toEqual({ n: 100, rate: 100 });
    expect(points[points.length - 1]).toEqual({ n: 150, rate: 50 });
  });
});

describe('months', () => {
  const games = numbered([...run(3, 1), ...run(1, 0, { t: at('2025-07-04T20:00'), matt: 'Kirby' })]);

  it('keeps the empty months', () => {
    const months = byMonth(games, 'Matt');
    expect(months.map((m) => m.key)).toEqual(['2025-03', '2025-04', '2025-05', '2025-06', '2025-07']);
    expect(months.map((m) => m.games)).toEqual([4, 0, 0, 0, 1]);
    expect(emptyRuns(months)).toEqual([{ from: 1, to: 3 }]);
  });

  it('crosses a year end', () => {
    const months = byMonth([game({ t: at('2025-12-31T23:00') }), game({ t: at('2026-01-01T01:00') })], 'Matt');
    expect(months.map((m) => m.key)).toEqual(['2025-12', '2026-01']);
  });

  it('gives a fighter share only for months with games', () => {
    expect(monthlyShare(games, 'Matt', 'Kirby').map((m) => m.share)).toEqual([0, null, null, null, 100]);
  });

  it('finds the long break by game number', () => {
    expect(breaks(games)).toEqual([{ n: 5, days: 124, label: '4 months off' }]);
  });
});

describe('leadDomain', () => {
  it('includes leads below zero, so an away lead is drawn', () => {
    expect(leadDomain([0, -4, 2])).toEqual([-4, 2]);
  });

  it('never collapses to nothing', () => {
    expect(leadDomain([0, 0])).toEqual([-1, 1]);
    expect(leadDomain([1, 2, 3])).toEqual([-1, 3]);
  });
});

describe('runningScore', () => {
  const games = numbered([...run(3, 2), ...run(1, 0), ...run(2, 0)]);

  it('is signed for the player asked about', () => {
    expect(runningScore(games, 'Matt').map((p) => p.lead)).toEqual([1, 2, 3, 2, 1, 2, 3, 4]);
    expect(runningScore(games, 'Shayne').pop()?.lead).toBe(-4);
  });

  it('finds the leader’s longest stretch without a new high', () => {
    expect(longestStall(games, 'Matt')).toEqual({ from: 3, to: 7, games: 4, lead: 3 });
  });
});

describe('nights', () => {
  it('joins sessions either side of midnight and links to the longer one', () => {
    const session = (id: string, start: string, m: number, s: number) => ({ session_id: id, start_time: start, matt_wins: m, shayne_wins: s });
    expect(nights([session('late', '2025-03-02 00:30:00', 1, 4), session('early', '2025-03-01 19:00:00', 6, 2)])).toEqual([
      { date: '2025-03-01', matt: 7, shayne: 6, session: 'early' },
    ]);
  });
});

describe('sessionUsage', () => {
  it('counts sessions where the fighter sat out, and averages the last five', () => {
    const games = [...run(4, 0, { session: 'a' }), game({ session: 'b', matt: 'Kirby', t: at('2025-03-02T20:00') })];
    const rows = sessionUsage(games, 'Matt' as Player, 'Falco');
    expect(rows.map((r) => [r.session, r.games, r.average])).toEqual([['a', 4, 4], ['b', 0, 2]]);
  });
});
