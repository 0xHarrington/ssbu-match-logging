import { describe, expect, it } from 'vitest';
import { matches, percents } from './fixtures/dec23';
import { many, mattWins, statsOf } from './fixtures/madeUpNights';
import { matchupGroups } from './timelineLayout';
import { columnsSpoken, dotsSpoken, halvesSpoken, marksSpoken, matchupName, outlineLabel, pairsSpoken, sharesSpoken } from './timelineSpoken';
import { timelineStats } from './timelineStats';

const night = timelineStats(percents, matches);
const ORDER = ['Matt', 'Shayne'] as const;
if (!night.lastRead.enough || !night.damagePerMatch.enough || !night.timeAhead.enough) throw new Error('Needs more');
const { lastRead, damagePerMatch, timeAhead } = night;

describe('the charts in words', () => {
  it('say who was ahead in each match, and who played whom', () => {
    const text = columnsSpoken(night.matches, ORDER);
    expect(text).toMatch(/^38 filmed matches in order, 9:53pm to 11:50pm\. Who was ahead on stocks, from start to end: match 1, 2:06: level, Shayne, level, Shayne, level; match 2, /);
    expect(text).toMatch(/; match 38, \d:\d\d: end not seen\. Matt’s fighter: /);
    expect(text).toContain('Matt’s fighter: Captain Falcon in 1 to 25, Jigglypuff in 26 to 28, Captain Falcon in 29 to 37, Ganondorf in 38.');
  });

  it('say how many of the filmed matches are drawn when some are left out', () => {
    const { matches: drawn } = statsOf(many(12, (i) => mattWins(i)));
    expect(columnsSpoken(drawn, ORDER, 15)).toMatch(/^12 of the 15 filmed matches in order, /);
    expect(columnsSpoken(drawn, ORDER, 12)).toMatch(/^12 filmed matches in order, /);
    expect(columnsSpoken(drawn.slice(0, 1), ORDER, 2)).toMatch(/^1 of the 2 filmed matches in order, /);
    expect(columnsSpoken(drawn.slice(0, 1), ORDER, 1)).toMatch(/^1 filmed match in order, /);
  });

  it('say the medians and ranges', () => {
    expect(halvesSpoken(lastRead.players, ORDER, '%')).toBe(
      'Matt’s stocks: median 125.6%, middle half 86.8% to 144.3%. Shayne’s stocks: median 131.1%, middle half 91.4% to 153.3%.',
    );
    expect(pairsSpoken(matchupGroups(lastRead.rows, night.matches), ORDER, '%')).toMatch(
      /^Median and range by matchup\. Falcon v Snake: Matt’s 133\.3%, 111\.0 to 144\.5; Shayne’s 147\.4%, 134\.4 to 154\.2\. .* Falcon v Zero Suit Samus: Shayne’s 91\.4%, 59\.0 to 112\.4\.$/,
    );
  });

  it('say the averages and how far the matches spread', () => {
    const whole = night.matches.filter((match) => match.whole);
    expect(dotsSpoken(whole, damagePerMatch.onMeter, ORDER)).toMatch(
      /^One dot for each of 36 matches\. On Matt’s meter: average 323\.0, from \d+\.\d to \d+\.\d\. On Shayne’s meter: average 327\.1, from \d+\.\d to \d+\.\d\.$/,
    );
  });

  it('say a strip match by match, and a bar by its parts', () => {
    expect(marksSpoken(['Shayne', 'Matt', 'Shayne', null])).toBe('Match by match: 1 Shayne, 2 Matt, 3 Shayne.');
    expect(sharesSpoken(timeAhead.percent, ORDER)).toBe('Matt 13.3%, level 62.1%, Shayne 24.6%.');
  });
});

describe('labels', () => {
  it('name a matchup with Matt’s fighter first', () => {
    expect(matchupName({ Matt: 'Captain Falcon', Shayne: 'Zero Suit Samus' })).toBe('Falcon v Zero Suit Samus');
  });

  it('say why a match is an outline', () => {
    expect(outlineLabel(night.matches)).toBe('End not seen');
    expect(outlineLabel(statsOf(many(2, (i) => mattWins(i))).matches)).toBeNull();
    const disputed = statsOf([mattWins(0), mattWins(1, { winner: 'Shayne' }), mattWins(2, { flags: { endSeen: false } })]);
    expect(outlineLabel(disputed.matches)).toBe('Result not certain');
    expect(columnsSpoken(disputed.matches, ORDER)).toMatch(/match 2, \d:\d\d: result not certain; match 3, \d:\d\d: end not seen\./);
  });
});
