import { describe, expect, it } from 'vitest';
import { many, mattWins, neverLed, statsOf, swapped } from './fixtures/madeUpNights';
import type { MadeUpMatch } from './fixtures/madeUp';
import type { TimelineStats } from './timelineStats';
import { pageWords, type PageWords } from './timelineWords';

const NIGHT = { sessionId: '2027-02-03-20', startedOn: '2027-02-03 20:15:00' };
const wordsOf = (stats: TimelineStats, night = NIGHT) => pageWords(stats, night, ['Matt', 'Shayne']);

/** The words of a page with stats on it, or a failed test. */
function shown(words: PageWords) {
  if (words.kind !== 'stats') throw new Error(`Got ${words.kind}`);
  return words;
}
const saidIn = (stats: TimelineStats, night = NIGHT) => shown(wordsOf(stats, night)).said;

/** Two stocks lost by Matt and three by Shayne in each, so ten are enough. */
const close = (i: number, fields: Partial<MadeUpMatch> = {}, reads = {}) => mattWins(i, fields, { left: 1, ...reads });
const ofFighters = (i: number, Matt: string, Shayne: string, reads = {}) => close(i, { fighters: { Matt, Shayne } }, reads);

describe('a session with too few timelines', () => {
  it('says there are none', () => {
    const none = { kind: 'none', said: ['No match in this session has a percent timeline, so there are no damage stats.'] };
    expect(wordsOf(statsOf([], 3))).toEqual(none);
  });

  it('says that every one is left out, when there are some', () => {
    const flagged = [
      mattWins(0, { flags: { interrupted: true } }),
      mattWins(1, { flags: { joinedLate: true } }),
      mattWins(2, { sidesSure: false }),
    ];
    expect(wordsOf(statsOf(flagged, 3))).toEqual({
      kind: 'none',
      said: ["3 filmed matches are left out because reading was interrupted, began late, or the name tags weren't read. That leaves none for damage stats."],
    });
    expect(wordsOf(statsOf(flagged.slice(0, 1))).said).toEqual([
      "1 filmed match is left out because reading was interrupted, began late, or the name tags weren't read. That leaves none for damage stats.",
    ]);
  });

  it('says how many there are when no stat has enough', () => {
    expect(wordsOf(statsOf(many(4, (i) => mattWins(i)), 6))).toEqual({
      kind: 'tooFew',
      said: ["4 matches in this session have a percent timeline. That's too few for these stats, which need 20 lost stocks from each player or 25 matches."],
    });
    expect(wordsOf(statsOf([mattWins(0)])).said[0]).toMatch(/^1 match in this session has a percent timeline\. /);
  });

  it('says how many timelines are left out before how many that leaves, in one paragraph', () => {
    // Matt loses no stock, so he never has the 20 that some stats need.
    const lateFrom = (n: number, of: number) =>
      many(of, (i) => mattWins(i, i < n ? {} : { flags: { joinedLate: true } }, { left: 3 }));
    expect(wordsOf(statsOf(lateFrom(22, 26)))).toEqual({
      kind: 'tooFew',
      said: ["26 matches in this session have a percent timeline. 4 filmed matches are left out because reading was interrupted, began late, or the name tags weren't read. That leaves 22, too few for these stats, which need 20 lost stocks from each player or 25 matches."],
    });
    expect(wordsOf(statsOf(lateFrom(1, 2))).said).toEqual([
      "2 matches in this session have a percent timeline. 1 filmed match is left out because reading was interrupted, began late, or the name tags weren't read. That leaves 1, too few for these stats, which need 20 lost stocks from each player or 25 matches.",
    ]);
  });

  it('says what each stat needs when only some have enough', () => {
    const { stats } = shown(wordsOf(statsOf(many(12, (i) => close(i)))));
    expect(stats.lastRead.enough).toBe(true);
    expect(stats.comebacks).toEqual({ enough: false, name: 'Comebacks', needs: 'Needs 25 matches; this session has 12.' });
    const byMatch = shown(wordsOf(statsOf([...many(17, (i) => mattWins(i)), ...many(9, (i) => close(i + 17, {}, { left: 3 }))])));
    expect(byMatch.stats.firstDamage.enough).toBe(true);
    expect(byMatch.stats.stockLength).toEqual({
      enough: false, name: 'Stock length', needs: 'Needs 20 lost stocks from each player; this session has 17 and 78.',
    });
  });

  it('gives those two counts in the order the page shows the players', () => {
    const stats = statsOf(many(25, (i) => mattWins(i, {}, { left: 3 })));
    const { stats: words } = shown(pageWords(stats, NIGHT, ['Shayne', 'Matt']));
    expect(words.lastRead).toMatchObject({ needs: 'Needs 20 lost stocks from each player; this session has 75 and 0.' });
  });
});

describe('the sentences above the stats', () => {
  it('give the session’s own date and counts, and the check only for the night that was checked', () => {
    const said = saidIn(statsOf(many(25, (i) => mattWins(i)), 5));
    expect(said[0]).toMatch(/^These numbers come from 25 of the 30 games logged on February 3, the ones that were filmed\./);
    expect(said[said.length - 1]).toBe(
      "The percents were read off the video. This session wasn't checked by eye. On December 23, 6 of 48 last reads before a lost stock were low, usually by 15 to 18 points, and none was high; across that whole night, probably about one in six were low. A misread can also put one high.",
    );
  });

  it('name the fighter of a player who mostly used one, for either player', () => {
    const night = (falcons: number) => many(12, (i) => ofFighters(i, i < falcons ? 'Captain Falcon' : 'Fox', 'Zero Suit Samus'));
    expect(saidIn(statsOf(night(9)))[0]).toMatch(
      /Matt played Captain Falcon in 9 of the 12, so Matt's numbers are mostly Falcon's\. Shayne played Zero Suit Samus in 12 of the 12, so Shayne's numbers are mostly Zero Suit Samus's\.$/,
    );
    expect(saidIn(statsOf(night(8)))[0]).not.toContain('Matt played');
  });

  it('count every filmed match, then say how many of them a flag left out', () => {
    const flagged = [
      mattWins(50, { flags: { joinedLate: true } }),
      mattWins(51, { flags: { interrupted: true } }),
      mattWins(52, { sidesSure: false }),
    ];
    expect(saidIn(statsOf([...many(12, (i) => close(i)), ...flagged], 5))[0]).toContain(
      "These numbers come from 15 of the 20 games logged on February 3, the ones that were filmed. 3 filmed matches are left out because reading was interrupted, began late, or the name tags weren't read. Matt played",
    );
    expect(saidIn(statsOf(many(12, (i) => close(i)))).join()).not.toContain('left out because');
  });

  const ends = (n: number, winnerOf: (i: number) => 'Matt' | 'Shayne') =>
    many(n, (i) => {
      const match = close(100 + i, { flags: { endSeen: false } });
      return winnerOf(i) === 'Matt' ? match : swapped(match);
    });
  const aboutEnds = (night: MadeUpMatch[]) => saidIn(statsOf(night)).find((text) => text.includes('need a whole match'));

  it('say whose the matches are when some ends were not seen', () => {
    const night = many(12, (i) => (i < 9 ? close(i) : swapped(close(i))));
    expect(aboutEnds(night)).toBeUndefined();
    expect(aboutEnds([...night, ...ends(1, () => 'Shayne')])).toBe(
      "The end of one match wasn't seen, so numbers that need a whole match use the other 12. Matt won 9 of those and Shayne 3. Shayne won the one left out.",
    );
    expect(aboutEnds([...night, ...ends(12, (i) => (i < 2 ? 'Matt' : 'Shayne'))])).toBe(
      "The end of 12 matches wasn't seen, so numbers that need a whole match use the other 12. Matt won 9 of those and Shayne 3. Shayne won 10 of those left out and Matt 2.",
    );
  });

  it('put both of two counts in digits when either is 10 or more, and in words otherwise', () => {
    const night = many(12, (i) => close(i));
    expect(aboutEnds([...night, ...ends(11, (i) => (i < 2 ? 'Matt' : 'Shayne'))])).toMatch(/ Shayne won nine of those left out and Matt two\.$/);
    expect(aboutEnds([...night, ...ends(10, () => 'Matt'), close(20, { winner: 'Shayne' })])).toBe(
      "The end of 10 matches wasn't seen and the percents of 1 match don't match the log, so numbers that need a whole match use the other 12. Matt won 12 of those and Shayne 0. Matt won 10 of those left out and Shayne 1.",
    );
  });

  it('say only why when no match is whole', () => {
    const saidOf = (night: MadeUpMatch[]) => saidIn(statsOf(night))[1];
    expect(saidOf(ends(12, () => 'Matt'))).toBe("The end of 12 matches wasn't seen.");
    expect(saidOf([...ends(9, () => 'Matt'), ...many(3, (i) => close(i, { winner: 'Shayne' }))])).toBe(
      "The end of nine matches wasn't seen and the percents of three matches don't match the log.",
    );
  });

  it('don’t say an end wasn’t seen of a match that is left out for another reason', () => {
    const night = many(12, (i) => close(i));
    expect(aboutEnds([...night, close(20, { winner: 'Shayne' })])).toBe(
      "The percents of one match don't match the log, so numbers that need a whole match use the other 12. Matt won 12 of those and Shayne 0. Shayne won the one left out.",
    );
    expect(aboutEnds([...night, ...ends(2, () => 'Matt'), close(20, { winner: 'Shayne' })])).toMatch(
      /^The end of two matches wasn't seen and the percents of one match don't match the log, so numbers that need a whole match use the other 12\./,
    );
  });

  it('say so when the percents don’t settle who won', () => {
    const stats = statsOf(many(12, (i) => close(i)));
    const notWhole = [{ matchId: 'm', why: 'noWinner', winner: 'Matt' }] as const;
    expect(saidIn({ ...stats, facts: { ...stats.facts, notWhole } })[1]).toMatch(
      /^The percents don't show who won one match, so numbers that need a whole match use the other 12\./,
    );
  });

  const aboutOrder = (night: MadeUpMatch[]) => saidIn(statsOf(night)).find((text) => text.includes('earlier and later'));

  it('give the order of the fighters only when they came in blocks and rows show', () => {
    const blocks = [...many(10, (i) => ofFighters(i, 'Fox', 'Snake')), ...many(10, (i) => ofFighters(i + 10, 'Fox', 'Kirby'))];
    expect(aboutOrder(blocks)).toBe(
      'In the filmed games Shayne played Snake first, then Kirby. A gap between two matchups is also a gap between earlier and later in the night.',
    );
    const both = [...many(10, (i) => ofFighters(i, 'Fox', 'Snake')), ...many(10, (i) => ofFighters(i + 10, 'Link', 'Kirby'))];
    expect(aboutOrder(both)).toMatch(/^In the filmed games Matt played Fox first, then Link, and Shayne played Snake first, then Kirby\. /);
    expect(aboutOrder(many(20, (i) => ofFighters(i, 'Fox', i % 2 ? 'Snake' : 'Kirby')))).toBeUndefined();
    const everyRowShort = many(12, (i) => ofFighters(i, 'Fox', i < 6 ? 'Snake' : 'Kirby'));
    expect(aboutOrder(everyRowShort)).toBeUndefined();
  });

  it('leave that order out when no player has two rows to compare', () => {
    // Only Snake has 20: of Shayne's stocks in seven matches, and of Matt's too in ten.
    const snakeThenKirby = (snakes: number) => many(snakes + 4, (i) => ofFighters(i, 'Fox', i < snakes ? 'Snake' : 'Kirby'));
    expect(aboutOrder(snakeThenKirby(7))).toBeUndefined();
    expect(aboutOrder(snakeThenKirby(10))).toBeUndefined();
  });
});

describe('the words under the matchup rows', () => {
  const underLastReads = (night: MadeUpMatch[]) => {
    const { lastRead, stockLength } = shown(wordsOf(statsOf(night))).stats;
    if (!lastRead.enough || !stockLength.enough) throw new Error('Needs more stocks');
    return [lastRead.underRows, stockLength.underRows];
  };
  /** Shayne's stocks end at 150 with Snake and at 60 with everyone else. */
  const night = (n: number, fighterOf: (i: number) => string) =>
    many(n, (i) => ofFighters(i, 'Fox', fighterOf(i), { shayne: fighterOf(i) === 'Snake' ? 150 : 60 }));

  it('don’t show when no matchup has 20', () => {
    expect(underLastReads(night(12, (i) => (i % 2 ? 'Snake' : 'Kirby')))).toEqual([[], []]);
  });

  it('call no gap clear or unclear when no player has two rows to compare', () => {
    const range =
      "The range is how far a median moves when the night's matches are redrawn at random. Matchups with fewer than 20 lost stocks aren't shown.";
    const shayneOnly = night(11, (i) => (i < 7 ? 'Snake' : 'Kirby'));
    expect(underLastReads(shayneOnly)).toEqual([[range], [range]]);
    const oneEach = night(12, () => 'Snake');
    expect(underLastReads(oneEach)).toEqual([[range], [range]]);
  });

  it('say when a matchup was filmed only if the fighters came in blocks', () => {
    const [[, inBlocks]] = underLastReads(night(20, (i) => (i < 10 ? 'Kirby' : 'Snake')));
    expect(inBlocks).toBe(
      "One gap here is clear. Shayne's last reads were about 90 points higher with Snake (30 stocks, filmed last) than with Kirby (30 stocks, filmed first).",
    );
    const [[, mixed]] = underLastReads(night(20, (i) => (i % 2 ? 'Kirby' : 'Snake')));
    expect(mixed).toBe(
      "One gap here is clear. Shayne's last reads were about 90 points higher with Snake (30 stocks) than with Kirby (30 stocks).",
    );
  });

  it('name every clear gap, and one in the middle by its place', () => {
    const [[, text], [, lengths]] = underLastReads(night(30, (i) => ['Kirby', 'Snake', 'Link'][Math.floor(i / 10)]));
    expect(text).toBe(
      "Two gaps here are clear. Shayne's last reads were about 90 points higher with Snake (30 stocks, filmed second) than with Kirby (30 stocks, filmed first). " +
        "Shayne's last reads were about 90 points higher with Snake (30 stocks, filmed second) than with Link (30 stocks, filmed last).",
    );
    expect(lengths).toBe('No gap here is clear.');
  });

  it('say whose fighter changed', () => {
    const against = many(20, (i) => ofFighters(i, 'Fox', i < 10 ? 'Snake' : 'Kirby', { matt: i < 10 ? 120 : 20 }));
    expect(underLastReads(against)[0][1]).toBe(
      "One gap here is clear. Matt's last reads were about 100 points higher against Snake (20 stocks, filmed first) than against Kirby (20 stocks, filmed last).",
    );
    const both = many(20, (i) => ofFighters(i, i < 10 ? 'Captain Falcon' : 'Fox', i < 10 ? 'Snake' : 'Kirby', { matt: i < 10 ? 120 : 20 }));
    expect(underLastReads(both)[0][1]).toContain('higher with Falcon against Snake (20 stocks) than with Fox against Kirby (20 stocks).');
  });
});

describe('the words about who led first', () => {
  it('count only the matches somebody led', () => {
    const { firstLead } = shown(wordsOf(statsOf(many(26, (i) => (i < 6 ? neverLed(i) : mattWins(i)))))).stats;
    expect(firstLead).toMatchObject({
      count: '26 matches',
      notes: expect.arrayContaining([
        'Who went ahead on stocks first. That player won 20 of the 20; if every stock were a coin flip, it would be about 14.',
      ]),
    });
  });
});

describe('a clear gap between the players', () => {
  const words = shown(wordsOf(statsOf(many(25, (i) => close(i, {}, { matt: 40, shayne: 120 })))));
  const lastNote = (name: keyof typeof words.stats) => {
    const stat = words.stats[name];
    return stat.enough ? stat.notes.slice(1) : null;
  };

  it('is pointed to above the stats', () => {
    expect(words.said).toContain(
      "Only the gaps named below are clear. A gap is called clear only if it holds with any one match left out and with the reader's misses counted against it.",
    );
    expect(words.said.join()).not.toContain('No gap between Matt and Shayne');
  });

  it('is named under its stat with both numbers and both counts', () => {
    expect(lastNote('lastRead')).toEqual(["This gap is clear: Matt's median is 40.0% (50 stocks) and Shayne's is 120.0% (75 stocks)."]);
    expect(lastNote('damagePerMatch')).toEqual(["This gap is clear: 90.0 on Matt's meter (25 matches) and 360.0 on Shayne's (25 matches)."]);
    expect(lastNote('firstLead')).toEqual(['This gap is clear: Matt in 25 of the matches and Shayne in 0.']);
    // Matt is ahead for 20 s of each 120 s, and Shayne for 30.
    expect(lastNote('timeAhead')).toEqual(['This gap is clear: Matt 16.7% and Shayne 25.0%, over the same 25 matches.']);
    expect(lastNote('firstDamage')).toEqual(["This gap is clear: on Matt in 0 of the matches and on Shayne in 25."]);
  });

  it('is never named for the counts that belong to neither player', () => {
    expect(lastNote('leadChanges')).toEqual([]);
    expect(lastNote('comebacks')).toEqual([]);
  });
});
