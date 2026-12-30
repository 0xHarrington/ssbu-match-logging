// The night of 2026-12-23, filmed for 38 of its 69 games. The numbers were worked
// out from the same timelines by a separate program in another language.
import { describe, expect, it } from 'vitest';
import type { LinkedPercents, Match, Player } from '../types';
import session from './fixtures/session-2026-12-23.json';
import { timelineStats, type MatchupRow, type StockStat } from './timelineStats';

// JSON has no tuples, so its types are wider than the real ones.
const { matches, percents } = session as unknown as { matches: Match[]; percents: LinkedPercents[] };
/** The 31 games nobody filmed count only towards how many were logged. */
const unfilmed = Array.from({ length: 31 }, (_, i): Match => ({ ...matches[0], match_id: `unfilmed${i}` }));

const stats = timelineStats(percents, [...unfilmed, ...matches]);

/** A stat that has enough to show, or a failed test. */
function shown<T extends { enough: boolean }>(stat: T): Extract<T, { enough: true }> {
  if (!stat.enough) throw new Error('This stat is under its minimum');
  return stat as Extract<T, { enough: true }>;
}

const rowText = ({ player, fighters, stocks, matches: n, median, lo, hi }: MatchupRow) =>
  [`${fighters.Matt} v ${fighters.Shayne}`, player, stocks, n, median, lo, hi];
const gapText = ({ rowGaps }: StockStat) =>
  rowGaps.map(({ a, b, gap }) => [a.player, a.fighters.Shayne, b.fighters.Shayne, gap]);

describe('what the page says once', () => {
  const { facts } = stats;

  it('counts the games logged and filmed', () => {
    expect([facts.logged, facts.filmed, facts.used]).toEqual([69, 38, 38]);
    expect(facts.leftOut).toEqual([]);
  });

  it('gives each player’s main fighter', () => {
    expect(facts.mainFighter.Matt).toEqual({ fighter: 'Captain Falcon', matches: 34, of: 38, mostly: true });
    expect(facts.mainFighter.Shayne).toEqual({ fighter: 'Snake', matches: 15, of: 38, mostly: false });
  });

  it('says who won the matches seen whole and the two that were not', () => {
    expect(facts.whole).toEqual({ matches: 36, wins: { Matt: 16, Shayne: 20 } });
    expect(facts.notWhole.map(({ why, winner }) => [why, winner])).toEqual([
      ['endNotSeen', 'Matt'],
      ['endNotSeen', 'Matt'],
    ]);
  });

  it('gives the order of Shayne’s fighters, which came in blocks, and none for Matt’s', () => {
    expect(facts.fighterBlocks).toEqual({ Matt: null, Shayne: ['Snake', 'Donkey Kong', 'Zero Suit Samus'] });
  });

  it('finds no clear gap between the players', () => {
    expect(facts.clearPlayerGaps).toEqual([]);
  });
});

describe('last read before a lost stock', () => {
  const stat = shown(stats.lastRead);

  it('gives the medians, middle halves and counts', () => {
    expect(stat.matches).toBe(38);
    expect(stat.players).toEqual({
      Matt: { stocks: 90, median: 125.6, q1: 86.8, q3: 144.3 },
      Shayne: { stocks: 86, median: 131.1, q1: 91.4, q3: 153.3 },
    });
    expect(stat.gap).toEqual({ value: -5.5, lo: -21.5, hi: 12.8, allowance: 15.7, clear: false });
  });

  it('gives the matchup rows with their ranges', () => {
    expect(stat.rows.map(rowText)).toEqual([
      ['Captain Falcon v Snake', 'Matt', 39, 15, 133.3, 111, 144.5],
      ['Captain Falcon v Donkey Kong', 'Matt', 30, 12, 114.1, 85.6, 139.3],
      ['Captain Falcon v Snake', 'Shayne', 34, 15, 147.4, 134.4, 154.2],
      ['Captain Falcon v Donkey Kong', 'Shayne', 27, 12, 132.2, 102.8, 140.1],
      ['Captain Falcon v Zero Suit Samus', 'Shayne', 20, 7, 91.4, 59, 112.4],
    ]);
  });

  it('finds one clear gap between rows, Snake over Zero Suit Samus', () => {
    expect(gapText(stat)).toEqual([
      ['Matt', 'Snake', 'Donkey Kong', { value: 19.2, lo: -13, hi: 50.5, allowance: 19.6, clear: false }],
      ['Shayne', 'Snake', 'Donkey Kong', { value: 15.2, lo: -0.6, hi: 38.8, allowance: 9.3, clear: false }],
      ['Shayne', 'Snake', 'Zero Suit Samus', { value: 56.1, lo: 26.9, hi: 90.6, allowance: 19.6, clear: true }],
      ['Shayne', 'Donkey Kong', 'Zero Suit Samus', { value: 40.9, lo: 7, hi: 76.4, allowance: 19.6, clear: false }],
    ]);
  });
});

describe('stock length', () => {
  const stat = shown(stats.stockLength);

  it('gives the medians, middle halves and counts', () => {
    expect(stat.matches).toBe(38);
    expect(stat.players).toEqual({
      Matt: { stocks: 90, median: 47.9, q1: 33.4, q3: 71.5 },
      Shayne: { stocks: 86, median: 52.2, q1: 32.7, q3: 70 },
    });
    expect(stat.gap).toEqual({ value: -4.3, lo: -14.4, hi: 7.4, allowance: 0, clear: false });
  });

  it('gives the matchup rows with their ranges', () => {
    expect(stat.rows.map(rowText)).toEqual([
      ['Captain Falcon v Snake', 'Matt', 39, 15, 60.1, 48, 70.1],
      ['Captain Falcon v Donkey Kong', 'Matt', 30, 12, 44.8, 33.5, 53],
      ['Captain Falcon v Snake', 'Shayne', 34, 15, 61.5, 51.6, 71.6],
      ['Captain Falcon v Donkey Kong', 'Shayne', 27, 12, 49.3, 44.1, 53.4],
      ['Captain Falcon v Zero Suit Samus', 'Shayne', 20, 7, 34.5, 22.2, 59.8],
    ]);
  });

  it('finds no clear gap between rows', () => {
    expect(gapText(stat)).toEqual([
      ['Matt', 'Snake', 'Donkey Kong', { value: 15.3, lo: -0.5, hi: 30, allowance: 0, clear: false }],
      ['Shayne', 'Snake', 'Donkey Kong', { value: 12.2, lo: 1.4, hi: 24.9, allowance: 0, clear: false }],
      ['Shayne', 'Snake', 'Zero Suit Samus', { value: 27, lo: -0.6, hi: 45.1, allowance: 0, clear: false }],
      ['Shayne', 'Donkey Kong', 'Zero Suit Samus', { value: 14.8, lo: -10.9, hi: 28.1, allowance: 0, clear: false }],
    ]);
  });
});

describe('stats counted in matches', () => {
  it('damage read per match', () => {
    const { matches: n, onMeter, gap } = shown(stats.damagePerMatch);
    expect([n, onMeter]).toEqual([36, { Matt: 323, Shayne: 327.1 }]);
    expect(gap).toEqual({ value: -4.1, lo: -29.3, hi: 21.7, allowance: 8.7, clear: false });
  });

  it('first lead', () => {
    const { matches: n, players, nobody, mattShare, leaderWon } = shown(stats.firstLead);
    expect([n, players, nobody]).toEqual([36, { Matt: 14, Shayne: 22 }, 0]);
    expect(mattShare).toMatchObject({ count: 14, of: 36, lo: 24.8, hi: 55.1, chancePercent: 50, clear: false });
    expect(leaderWon).toEqual({
      count: 24, of: 36, lo: 50.3, hi: 79.8, chancePercent: 68.75, chanceCount: 25, clear: false,
    });
  });

  it('time ahead on stocks', () => {
    const { matches: n, clockSec, percent, gap } = shown(stats.timeAhead);
    expect([n, clockSec]).toEqual([36, 5291.2]);
    expect([Math.round(clockSec), Math.round(clockSec / 60)]).toEqual([5291, 88]);
    expect(percent).toEqual({ Matt: 13.3, Shayne: 24.6, level: 62.1 });
    expect(gap).toEqual({ value: -11.4, lo: -23.5, hi: 0.6, allowance: 0, clear: false });
  });

  it('lead changes', () => {
    const { matches: n, changed } = shown(stats.leadChanges);
    expect(n).toBe(36);
    expect(changed).toEqual({
      count: 8, of: 36, lo: 11.7, hi: 38.1, chancePercent: 25, chanceCount: 9, clear: false,
    });
  });

  it('comebacks', () => {
    const { matches: n, won } = shown(stats.comebacks);
    expect(n).toBe(36);
    expect(won).toEqual({
      count: 10, of: 36, lo: 15.8, hi: 44, chancePercent: 18.75, chanceCount: 7, clear: false,
    });
  });

  it('first damage', () => {
    const { matches: n, on, tooClose, mattShare } = shown(stats.firstDamage);
    expect([n, on, tooClose]).toEqual([38, { Matt: 21, Shayne: 15 }, 2]);
    expect(mattShare).toMatchObject({ count: 21, of: 36, lo: 42.2, hi: 72.9, clear: false });
  });
});

describe('the matches one by one', () => {
  // The night's matches are numbered 2 to 38 and 40.
  const numbered = stats.matches.map((match, i) => ({ ...match, number: i < 37 ? i + 2 : 40 }));
  const numbers = (keep: (match: (typeof numbered)[number]) => boolean) =>
    numbered.filter(keep).map(({ number }) => number);

  it('come in the order they were played, with their fighters and logged time', () => {
    expect(stats.matches.map(({ matchId }) => matchId)).toEqual(matches.map((m) => m.match_id));
    expect(stats.matches[0]).toMatchObject({
      datetime: 'Wed, 23 Dec 2026 21:53:12 GMT',
      fighters: { Matt: 'Captain Falcon', Shayne: 'Snake' },
    });
  });

  it('say which ends were not seen, and leave their lead out', () => {
    expect(numbers((m) => !m.endSeen)).toEqual([5, 40]);
    expect(numbers((m) => !m.whole)).toEqual([5, 40]);
    expect(numbers((m) => m.lead === null)).toEqual([5, 40]);
  });

  it('say where the lead changed and whose first damage was too close to call', () => {
    expect(numbers((m) => m.lead?.changed === true)).toEqual([11, 12, 18, 22, 32, 33, 35, 38]);
    expect(numbers((m) => m.firstDamage === null)).toEqual([27, 28]);
  });

  it('say how long each lasted, who was ahead when, and the damage on each meter', () => {
    const [first] = stats.matches;
    expect(first.seconds).toBe(131.2);
    expect(first.damage).toEqual({ Matt: 318.6, Shayne: 375.1 });
    expect(first.firstDamage).toBe('Shayne');
    expect(first.lead).toEqual({
      first: 'Shayne',
      changed: false,
      spans: [
        { from: 0, to: 34.3, ahead: null },
        { from: 34.3, to: 60.2, ahead: 'Shayne' },
        { from: 60.2, to: 66.8, ahead: null },
        { from: 66.8, to: 104.4, ahead: 'Shayne' },
        { from: 104.4, to: 126.9, ahead: null },
      ],
    });
  });

  it('add up to the session’s numbers', () => {
    const whole = stats.matches.filter((m) => m.whole);
    const total = (player: Player) => whole.reduce((sum, m) => sum + m.damage[player], 0);
    expect(total('Matt')).toBeCloseTo(11628.9);
    expect(total('Shayne')).toBeCloseTo(11777.2);
    const clock = whole.reduce((sum, m) => sum + (m.lead?.spans[m.lead.spans.length - 1].to ?? 0), 0);
    expect(clock).toBeCloseTo(5291.2);
  });
});
