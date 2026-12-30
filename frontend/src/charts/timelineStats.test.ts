import { describe, expect, it } from 'vitest';
import type { Player } from '../types';
import { madeUp, type MadeUpMatch } from './fixtures/madeUp';
import { many, mattWins, neverLed, statsOf, swapped } from './fixtures/madeUpNights';
import { filmedCount, timelineStats, type TimelineStats } from './timelineStats';

const STATS = ['lastRead', 'stockLength', 'damagePerMatch', 'firstLead', 'timeAhead', 'leadChanges', 'comebacks', 'firstDamage'] as const;
const enough = (stats: TimelineStats) => STATS.filter((name) => stats[name].enough);

describe('a session under the minimums', () => {
  it('has nothing to show without a timeline', () => {
    const stats = statsOf([], 3);
    expect(stats.facts).toMatchObject({ logged: 3, filmed: 0, used: 0, leftOut: [], notWhole: [] });
    expect(stats.facts.mainFighter).toEqual({ Matt: null, Shayne: null });
    expect(stats.matches).toEqual([]);
    expect(enough(stats)).toEqual([]);
    expect(stats.comebacks).toEqual({ enough: false, needs: 25, has: 0 });
    expect(stats.lastRead).toEqual({ enough: false, needs: 20, has: { Matt: 0, Shayne: 0 } });
  });

  it('says what each stat needs and what there is, and still gives the matches', () => {
    const stats = statsOf(many(4, (i) => mattWins(i)));
    expect(enough(stats)).toEqual([]);
    expect(stats.stockLength).toEqual({ enough: false, needs: 20, has: { Matt: 4, Shayne: 12 } });
    expect(stats.firstDamage).toEqual({ enough: false, needs: 25, has: 4 });
    expect(stats.matches).toHaveLength(4);
    expect(stats.matches[0].lead?.spans.map(({ ahead }) => ahead)).toEqual([null, 'Matt', null, 'Matt']);
  });

  it('shows the stats that have enough and not the others', () => {
    // 10 matches with two stocks lost by Matt and three by Shayne in each.
    const stats = statsOf(many(10, (i) => mattWins(i, {}, { left: 1 })));
    expect(enough(stats)).toEqual(['lastRead', 'stockLength']);
    // Shayne has 20 and Matt 19.
    const oneShort = statsOf([...many(9, (i) => mattWins(i, {}, { left: 1 })), mattWins(9)]);
    expect(oneShort.lastRead).toEqual({ enough: false, needs: 20, has: { Matt: 19, Shayne: 30 } });
  });

  it('counts a match whose end was not seen towards first damage only', () => {
    const stats = statsOf([...many(24, (i) => mattWins(i)), mattWins(24, { flags: { endSeen: false } })]);
    expect(stats.firstDamage).toMatchObject({ enough: true, matches: 25 });
    for (const name of ['damagePerMatch', 'firstLead', 'timeAhead', 'leadChanges', 'comebacks'] as const) {
      expect(stats[name]).toEqual({ enough: false, needs: 25, has: 24 });
    }
  });

  it('shows everything at 25 whole matches', () => {
    const stats = statsOf(many(25, (i) => mattWins(i)));
    expect(enough(stats)).toEqual([...STATS]);
  });
});

describe('timelines that count for nothing', () => {
  const flagged = [
    mattWins(1, { flags: { joinedLate: true } }),
    mattWins(2, { flags: { interrupted: true } }),
    mattWins(3, { sidesSure: false }),
  ];

  it('are left out of every count, with the reason', () => {
    const stats = statsOf([mattWins(0), ...flagged]);
    expect(stats.facts).toMatchObject({ logged: 4, filmed: 4, used: 1 });
    expect(stats.facts.leftOut).toEqual([
      { matchId: 'm1', why: ['joinedLate'] },
      { matchId: 'm2', why: ['interrupted'] },
      { matchId: 'm3', why: ['sidesNotRead'] },
    ]);
    expect(stats.matches.map(({ matchId }) => matchId)).toEqual(['m0']);
    expect(stats.lastRead).toMatchObject({ has: { Matt: 1, Shayne: 3 } });
  });

  it('change no number', () => {
    const night = many(25, (i) => mattWins(i + 10));
    const { facts: _with, ...withThem } = statsOf([...flagged, ...night]);
    const { facts: _without, ...without } = statsOf(night);
    expect(withThem).toEqual(without);
  });

  it('are only counted when their match is not in the log', () => {
    const [known, unknown] = [mattWins(0), mattWins(1)].map(madeUp);
    expect(timelineStats([unknown.linked], []).facts).toMatchObject({ logged: 0, filmed: 0, used: 0, unmatched: 1 });
    expect(timelineStats([known.linked, unknown.linked], [known.logged]).facts).toMatchObject({ filmed: 1, used: 1, leftOut: [], unmatched: 1 });
    expect(statsOf([mattWins(0)], 3).facts.unmatched).toBe(0);
  });

  it('are in the count of filmed matches, which can be had without the stats', () => {
    const [counts, leftOut, unknown] = [mattWins(0), flagged[0], mattWins(4)].map(madeUp);
    const timelines = [counts.linked, leftOut.linked, unknown.linked];
    const log = [counts.logged, leftOut.logged];
    expect(filmedCount(timelines, log)).toBe(2);
    expect(filmedCount(timelines, log)).toBe(timelineStats(timelines, log).facts.filmed);
  });
});

describe('matches that are not whole', () => {
  it('are listed with the reason and the logged winner', () => {
    const stats = statsOf([
      mattWins(0),
      mattWins(1, { flags: { endSeen: false } }),
      mattWins(2, { winner: 'Shayne' }),
    ]);
    expect(stats.facts.whole).toEqual({ matches: 1, wins: { Matt: 1, Shayne: 0 } });
    expect(stats.facts.notWhole).toEqual([
      { matchId: 'm1', why: 'endNotSeen', winner: 'Matt' },
      { matchId: 'm2', why: 'disagreesWithLog', winner: 'Shayne' },
    ]);
  });
});

describe('the order of the night', () => {
  const as = (i: number, Shayne: string, Matt = 'Captain Falcon') => mattWins(i, { fighters: { Matt, Shayne } });
  const blocks = (...fighters: string[]) => statsOf(fighters.map((fighter, i) => as(i, fighter))).facts.fighterBlocks.Shayne;

  it('comes from when the matches were played, whatever order they arrive in', () => {
    const night = [as(0, 'Snake'), as(1, 'Fox'), as(2, 'Kirby')];
    const stats = statsOf([night[2], night[0], night[1]]);
    expect(stats.matches.map(({ matchId }) => matchId)).toEqual(['m0', 'm1', 'm2']);
    expect(stats.facts.fighterBlocks.Shayne).toEqual(['Snake', 'Fox', 'Kirby']);
  });

  it('has blocks only when no fighter came back', () => {
    expect(blocks('Snake', 'Snake', 'Fox')).toEqual(['Snake', 'Fox']);
    expect(blocks('Snake', 'Fox', 'Snake')).toBeNull();
  });

  it('looks only at the matches that count', () => {
    // Snake comes back in a match whose reading was interrupted.
    const back = { ...as(2, 'Snake'), flags: { interrupted: true } };
    expect(statsOf([as(0, 'Snake'), as(1, 'Fox'), back]).facts.fighterBlocks.Shayne).toEqual(['Snake', 'Fox']);
    expect(statsOf([as(0, 'Snake'), { ...as(1, 'Fox'), flags: { interrupted: true } }]).facts.fighterBlocks.Shayne).toBeNull();
  });

  it('has none to tell of with one fighter', () => {
    expect(blocks('Snake', 'Snake')).toBeNull();
    expect(blocks()).toBeNull();
  });

  it('calls a fighter the main one from three quarters of the matches', () => {
    const main = (...fighters: string[]) => statsOf(fighters.map((f, i) => as(i, 'Fox', f))).facts.mainFighter.Matt;
    expect(main('Kirby', 'Fox', 'Fox', 'Fox')).toEqual({ fighter: 'Fox', matches: 3, of: 4, mostly: true });
    expect(main('Kirby', 'Fox', 'Fox')).toMatchObject({ fighter: 'Fox', matches: 2, mostly: false });
  });
});

describe('matchup rows', () => {
  it('need 20 of that player’s lost stocks', () => {
    // Shayne loses 3 a match and Matt 2: Snake gives 30 and 20, Fox 18 and 12.
    const night = many(16, (i) => mattWins(i, { fighters: { Matt: 'Captain Falcon', Shayne: i < 10 ? 'Snake' : 'Fox' } }, { left: 1 }));
    const { lastRead } = statsOf(night);
    if (!lastRead.enough) throw new Error('too few');
    expect(lastRead.rows.map(({ player, fighters, stocks, matches }) => [player, fighters.Shayne, stocks, matches])).toEqual([
      ['Matt', 'Snake', 20, 10],
      ['Shayne', 'Snake', 30, 10],
    ]);
    expect(lastRead.rowGaps).toEqual([]);
  });

  it('are none when no matchup has enough', () => {
    const night = many(12, (i) => mattWins(i, { fighters: { Matt: 'Captain Falcon', Shayne: `Fighter ${i % 2}` } }, { left: 1 }));
    const { stockLength } = statsOf(night);
    expect(stockLength).toMatchObject({ enough: true, rows: [], rowGaps: [] });
  });
});

describe('a clear gap between the players', () => {
  const clearIn = (matches: MadeUpMatch[]) => statsOf(matches).facts.clearPlayerGaps;
  /** Half won by each, so that only the percents differ. */
  const evenNight = (matt: number, shayne: number) =>
    many(26, (i) => (i % 2 ? mattWins(i, {}, { matt, shayne }) : swapped(mattWins(i, {}, { matt: shayne, shayne: matt }))));

  it('is named by its stat', () => {
    expect(clearIn(evenNight(90, 90))).toEqual([]);
    // Damage per match isn't clear: it differs far more between a match won and
    // a match lost than between the players.
    expect(clearIn(evenNight(140, 90))).toEqual(['lastRead']);
  });

  it('is not claimed for last reads the reader’s misses could explain', () => {
    // Matt’s are 15 higher in every match, and one read in six may be 19.6 low.
    const near = (matt: number, i: number) => mattWins(i, {}, { left: 1, matt, shayne: 60 + 10 * (i % 10) });
    const stats = statsOf(many(30, (i) => near(75 + 10 * (i % 10), i)));
    expect(stats.lastRead).toMatchObject({ gap: { value: 15, clear: false } });
  });

  it('is held against the misses worked out again with each match left out', () => {
    // Matt’s last reads are all 110. Shayne’s are 85 and 115 in twelve matches and
    // 100 three times in six, so the gap is 10.0 in every draw. Eight low reads
    // can’t move his median of 42 stocks, but they can lift one of 39 by 15.
    const shayneWins = (i: number) => mattWins(i, {
      winner: 'Shayne',
      Matt: { lastSeenAt: 100, stocks: [{ reads: [[10, 110]], lostAt: 20 }, { reads: [[30, 110]], lostAt: 45 }, { reads: [[95, 110]] }] },
      Shayne: { lastSeenAt: 104, stocks: [{ reads: [[12, 85]], lostAt: 25 }, { reads: [[35, 115]], lostAt: 50 }, { reads: [[95, 40]] }] },
    }, { left: 1 });
    const stats = statsOf(many(18, (i) => (i < 12 ? shayneWins(i) : mattWins(i, {}, { matt: 110, shayne: 100 }))));
    expect(stats.lastRead).toMatchObject({ gap: { value: 10, lo: 10, hi: 10, allowance: 0, clear: false } });
  });

  it('is held against the misses spread over one match fewer, for damage per match', () => {
    // 190.0 on Matt’s meter and 197.7 on Shayne’s in every match. Ten low reads
    // come to 7.5 a match over 26 matches and to 7.8 over 25.
    const stats = statsOf(many(26, (i) => mattWins(i, {}, { left: 1, matt: 90, shayne: 65.9 })));
    expect(stats.damagePerMatch).toMatchObject({ gap: { value: -7.7, lo: -7.7, hi: -7.7, allowance: 7.5, clear: false } });
  });

  it('covers who led first, who was ahead for longer and who took first damage', () => {
    // Shayne’s meter moves first, Matt leads first and is never behind.
    expect(clearIn(many(26, (i) => mattWins(i)))).toEqual(['stockLength', 'damagePerMatch', 'firstLead', 'timeAhead', 'firstDamage']);
  });
});

/** Shayne leads first. Matt is down to a last stock at 25 s and wins from there. */
const comeback = (i: number): MadeUpMatch => mattWins(i, {
  stocksLeft: 1,
  Matt: { lastSeenAt: 124, stocks: [{ reads: [[5, 60]], lostAt: 12 }, { reads: [[20, 60]], lostAt: 25 }, { reads: [[115, 10]] }] },
});

/** Shayne leads first. Matt goes ahead at 100 s and wins with two stocks left. */
const leadChange = (i: number): MadeUpMatch => mattWins(i, {
  Matt: { lastSeenAt: 124, stocks: [{ reads: [[5, 60]], lostAt: 12 }, { reads: [[115, 10]] }] },
});

describe('a clear share of the matches', () => {
  /** 26 matches, `n` of them made one way and the rest the other. */
  const night = (n: number, make: (i: number) => MadeUpMatch, rest: (i: number) => MadeUpMatch) =>
    statsOf(many(26, (i) => (i < n ? make(i) : rest(i))));
  const shayneWins = (i: number) => swapped(mattWins(i));

  it('holds with any one match left out, for the shares of the two players', () => {
    // The player who leads first takes first damage second. 18 of 26 is past
    // even, but 17 of 25 isn't, and neither is 8 of 25 on the other side.
    const byOne = night(18, mattWins, shayneWins);
    expect(byOne.firstLead).toMatchObject({ mattShare: { count: 18, of: 26, lo: 50, clear: false } });
    expect(byOne.firstDamage).toMatchObject({ mattShare: { count: 8, of: 26, hi: 50, clear: false } });
    expect(byOne.facts.clearPlayerGaps).not.toContain('firstLead');
    expect(byOne.facts.clearPlayerGaps).not.toContain('firstDamage');

    const byTwo = night(19, mattWins, shayneWins);
    expect(byTwo.firstLead).toMatchObject({ mattShare: { count: 19, of: 26, clear: true } });
    expect(byTwo.firstDamage).toMatchObject({ mattShare: { count: 7, of: 26, clear: true } });
  });

  it('holds with any one match left out, for the counts against coin-flip stocks', () => {
    // 13 of 26 is short of 68.75%, but 13 of 25 isn't. 11 of 26 is past 25% and
    // 10 of 25 isn't. 9 of 26 is past 18.75% and 8 of 25 isn't.
    expect(night(13, comeback, mattWins).firstLead).toMatchObject({ leaderWon: { count: 13, of: 26, clear: false } });
    expect(night(14, comeback, mattWins).firstLead).toMatchObject({ leaderWon: { count: 12, of: 26, clear: true } });
    expect(night(11, leadChange, mattWins).leadChanges).toMatchObject({ changed: { count: 11, of: 26, clear: false } });
    expect(night(12, leadChange, mattWins).leadChanges).toMatchObject({ changed: { count: 12, of: 26, clear: true } });
    expect(night(9, comeback, mattWins).comebacks).toMatchObject({ won: { count: 9, of: 26, clear: false } });
    expect(night(10, comeback, mattWins).comebacks).toMatchObject({ won: { count: 10, of: 26, clear: true } });
  });
});

describe('counts against coin-flip stocks', () => {
  it('give the whole matches times the chance, to the nearest match', () => {
    const { firstLead, leadChanges, comebacks } = statsOf(many(26, (i) => mattWins(i)));
    // 26 matches: 17.875, 6.5 and 4.875.
    expect(firstLead).toMatchObject({ leaderWon: { count: 26, of: 26, chanceCount: 18, clear: true } });
    expect(leadChanges).toMatchObject({ changed: { count: 0, of: 26, chanceCount: 7, clear: true } });
    expect(comebacks).toMatchObject({ won: { count: 0, of: 26, chanceCount: 5 } });
  });

  it('hold the player who led first against the matches somebody led', () => {
    const { firstLead } = statsOf(many(26, (i) => (i < 6 ? neverLed(i) : mattWins(i))));
    expect(firstLead).toMatchObject({ matches: 26, players: { Matt: 20, Shayne: 0 }, nobody: 6 });
    // 20 of 20 has a range from 83.9%, and 11 in 16 of 20 is 13.75.
    expect(firstLead).toMatchObject({ leaderWon: { count: 20, of: 20, lo: 83.9, hi: 100, chanceCount: 14 } });
  });

  it('count a comeback for either player', () => {
    const night = many(25, (i) => (i < 3 ? comeback(i) : i < 5 ? swapped(comeback(i)) : mattWins(i)));
    expect(statsOf(night).comebacks).toMatchObject({ matches: 25, won: { count: 5 } });
  });
});

describe('timelineStats', () => {
  it('changes nothing it is given', () => {
    const freeze = <T>(value: T): T => {
      if (typeof value === 'object' && value !== null) Object.values(value).forEach(freeze);
      return Object.freeze(value);
    };
    const made = many(25, (i) => mattWins(24 - i)).map(madeUp);
    const players: Player[] = ['Matt', 'Shayne'];
    const stats = timelineStats(freeze(made.map(({ linked }) => linked)), freeze(made.map(({ logged }) => logged)));
    expect(players.map((player) => stats.facts.whole.wins[player])).toEqual([25, 0]);
  });
});
