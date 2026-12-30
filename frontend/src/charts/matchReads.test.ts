import { describe, expect, it } from 'vitest';
import { madeUp, type MadeUpMatch } from './fixtures/madeUp';
import { leftOutBecause, readMatch } from './matchReads';

const read = (match: MadeUpMatch) => {
  const { linked, logged } = madeUp(match);
  return readMatch(linked, logged);
};

/** Matt wins with one stock left. Shayne leads, Matt draws level, and so on:
 *  the stocks go M 20, S 40, M 60, S 80, S 100 s. Percents and times below come
 *  back in tenths. */
const MATCH: MadeUpMatch = {
  Matt: {
    lastSeenAt: 104,
    stocks: [
      { reads: [[5, 12], [10, 50]], lostAt: 20 },
      { reads: [[30, 80]], lostAt: 60 },
      { reads: [[70, 30]] },
    ],
  },
  Shayne: {
    lastSeenAt: 100,
    stocks: [
      { reads: [[8, 20], [15, 60], [35, 90]], lostAt: 40 },
      { reads: [[50, 110]], lostAt: 80 },
      { reads: [[90, 40.5]] },
    ],
  },
};
const shayne = (stocks: MadeUpMatch['Shayne']['stocks'], lastSeenAt = 100): MadeUpMatch => ({
  ...MATCH,
  Shayne: { lastSeenAt, stocks },
});
const [SHAYNE_1, SHAYNE_2, SHAYNE_3] = MATCH.Shayne.stocks;

describe('a match seen whole', () => {
  const match = read(MATCH);

  it('gives each lost stock its last read, its length and when it ended', () => {
    expect(match.lost.Shayne).toEqual([
      { lastRead: 900, length: 400, endedAt: 400 },
      { lastRead: 1100, length: 400, endedAt: 800 },
      { lastRead: 405, length: 200, endedAt: 1000 },
    ]);
    expect(match.lost.Matt.map(({ lastRead }) => lastRead)).toEqual([500, 800]);
  });

  it('adds up the rises on each meter, in lost stocks or not', () => {
    expect(match.damage).toEqual({ Matt: 500 + 800 + 300, Shayne: 900 + 1100 + 405 });
  });

  it('is whole, and says who won', () => {
    expect([match.whole, match.notWhole, match.winner]).toEqual([true, null, 'Matt']);
  });

  it('follows the lead up to the last lost stock', () => {
    expect(match.lead).toEqual({
      first: 'Shayne',
      changed: false,
      firstDown: 'Matt',
      clock: 1000,
      spans: [
        { from: 0, to: 200, ahead: null },
        { from: 200, to: 400, ahead: 'Shayne' },
        { from: 400, to: 600, ahead: null },
        { from: 600, to: 800, ahead: 'Shayne' },
        { from: 800, to: 1000, ahead: null },
      ],
    });
  });
});

describe('a dropped read', () => {
  it('inside a stock changes no total and no last read', () => {
    const { lost, damage } = read(shayne([{ ...SHAYNE_1, reads: [[8, 20], [35, 90]] }, SHAYNE_2, SHAYNE_3]));
    expect(lost).toEqual(read(MATCH).lost);
    expect(damage).toEqual(read(MATCH).damage);
  });

  it('right before the blank leaves the last read and the total a hit short, not the length', () => {
    const { lost, damage } = read(shayne([{ ...SHAYNE_1, reads: [[8, 20], [15, 60]] }, SHAYNE_2, SHAYNE_3]));
    expect(lost.Shayne[0]).toEqual({ lastRead: 600, length: 400, endedAt: 400 });
    expect(damage.Shayne).toBe(read(MATCH).damage.Shayne - 300);
  });

  it('at the start can bring the first rises within a second of each other', () => {
    expect(read(MATCH).firstDamage).toBe('Matt');
    const late = { ...MATCH.Matt, stocks: [{ reads: [[9, 50]] as const, lostAt: 20 }, ...MATCH.Matt.stocks.slice(1)] };
    expect(read({ ...MATCH, Matt: late }).firstDamage).toBeNull();
  });
});

describe('a last hit that was read only once', () => {
  // Its point starts at the knockout itself, and the 0.0 follows 1.4 s later.
  const once = read(shayne([{ reads: [[8, 20], [15, 60], [40, 90]], lostAt: 40 }, SHAYNE_2, SHAYNE_3]));

  it('ends its stock at the knockout, not when the 0.0 comes back', () => {
    expect(once.lost.Shayne.slice(0, 2)).toEqual([
      { lastRead: 900, length: 400, endedAt: 400 },
      { lastRead: 1100, length: 400, endedAt: 800 },
    ]);
    expect(once.damage).toEqual(read(MATCH).damage);
  });
});

describe('both players losing a stock in the same second', () => {
  const together = (gapSec: number) =>
    read(shayne([{ reads: [[8, 20], [15, 60]], lostAt: 20 + gapSec }, SHAYNE_2, SHAYNE_3]));

  it('is one event, so nobody was ahead in between', () => {
    const { lead } = together(1);
    expect(lead?.spans.slice(0, 2)).toEqual([
      { from: 0, to: 600, ahead: null },
      { from: 600, to: 800, ahead: 'Shayne' },
    ]);
    expect(lead?.firstDown).toBe('Matt');
  });

  it('is two events when they are further apart', () => {
    expect(together(1.1).lead?.spans[1]).toEqual({ from: 200, to: 211, ahead: 'Shayne' });
  });

  it('leaves each stock its own last read and length', () => {
    const { lost } = together(1);
    expect(lost.Matt[0]).toEqual({ lastRead: 500, length: 200, endedAt: 200 });
    expect(lost.Shayne[0]).toEqual({ lastRead: 600, length: 210, endedAt: 210 });
  });

  it('never pairs two stocks of the same player', () => {
    const quick = read(shayne([{ reads: [[8, 20]], lostAt: 30 }, { reads: [], lostAt: 31 }, SHAYNE_3]));
    expect(quick.lead?.spans.map(({ to, ahead }) => [to, ahead])).toEqual([
      [200, null], [300, 'Shayne'], [310, null], [600, 'Matt'], [1000, null],
    ]);
    expect([quick.lead?.first, quick.lead?.changed, quick.lead?.firstDown]).toEqual(['Shayne', true, 'Shayne']);
  });

  it('counts the last stock of a winner who went out with the loser', () => {
    const out = read({ ...MATCH, Matt: { stocks: MATCH.Matt.stocks.slice(0, 1).concat({ reads: [[70, 30]] }), lastSeenAt: 100.5 } });
    expect(out.winner).toBe('Matt');
    expect(out.lost.Matt).toHaveLength(2);
    expect(out.lead?.clock).toBe(1000);
  });
});

describe('a stock lost at 0%', () => {
  const match = read(shayne([{ reads: [], lostAt: 25 }, SHAYNE_2, SHAYNE_3]));

  it('counts as a lost stock with a last read of 0', () => {
    expect(match.lost.Shayne[0]).toEqual({ lastRead: 0, length: 250, endedAt: 250 });
    expect(match.lead?.spans[1]).toEqual({ from: 200, to: 250, ahead: 'Shayne' });
  });

  it('adds no damage and is not the first damage', () => {
    expect(match.damage.Shayne).toBe(1100 + 405);
    expect(match.firstDamage).toBe('Matt');
  });
});

describe('a fall with no lost stock', () => {
  it('adds nothing and takes nothing away', () => {
    const healed = read(shayne([{ reads: [[8, 60], [12, 45], [35, 90]], lostAt: 40 }, SHAYNE_2, SHAYNE_3]));
    expect(healed.damage.Shayne).toBe(600 + 450 + 1100 + 405);
    expect(healed.lost.Shayne[0]).toEqual({ lastRead: 900, length: 400, endedAt: 400 });
  });
});

describe('a match whose end was not seen', () => {
  const match = read({ ...MATCH, flags: { endSeen: false } });

  it('keeps its knockouts and its first damage, and drops the stock in progress', () => {
    expect(match.lost.Matt).toHaveLength(2);
    expect(match.lost.Shayne).toHaveLength(2);
    expect(match.firstDamage).toBe('Matt');
  });

  it('has no lead to tell, because it is not whole', () => {
    expect([match.whole, match.notWhole, match.winner, match.lead]).toEqual([false, 'endNotSeen', null, null]);
  });
});

describe('a match that is not whole for another reason', () => {
  it('was quit, so nobody won it', () => {
    const quit = read(shayne([SHAYNE_1, { reads: [[50, 110]] }]));
    expect([quit.notWhole, quit.lead]).toEqual(['noWinner', null]);
  });

  it('contradicts the log on the winner or on the stocks left', () => {
    expect(read({ ...MATCH, winner: 'Shayne' }).notWhole).toBe('disagreesWithLog');
    expect(read({ ...MATCH, stocksLeft: 2 }).notWhole).toBe('disagreesWithLog');
    expect(read({ ...MATCH, stocksLeft: 1 }).notWhole).toBeNull();
  });
});

describe('the loser’s last stock', () => {
  it('ends the match, so it is never a change of lead', () => {
    // Shayne leads first and Matt wins from one stock each.
    expect(read(MATCH).lead).toMatchObject({ first: 'Shayne', changed: false, firstDown: 'Matt' });
  });

  it('can follow a change of lead in play', () => {
    const { lead } = read({
      ...MATCH,
      Matt: { ...MATCH.Matt, stocks: [{ reads: [[5, 12]], lostAt: 20 }, { reads: [[70, 30]] }] },
    });
    expect(lead).toMatchObject({ first: 'Shayne', changed: true, firstDown: 'Shayne' });
  });

  it('leaves nobody first when no stock but the last one split the players', () => {
    const level = read({
      Matt: { lastSeenAt: 104, stocks: [{ reads: [[5, 50]], lostAt: 20 }, { reads: [[30, 50]], lostAt: 60 }, { reads: [] }] },
      Shayne: { lastSeenAt: 100, stocks: [{ reads: [[8, 50]], lostAt: 20 }, { reads: [[30, 50]], lostAt: 60 }, { reads: [[70, 50]] }] },
    });
    expect(level.whole).toBe(true);
    expect(level.lead).toMatchObject({ first: null, changed: false, firstDown: null });
  });
});

describe('first damage', () => {
  it('is on the only player whose meter moved', () => {
    const untouched = { lastSeenAt: 104, stocks: [{ reads: [] }] };
    expect(read({ ...MATCH, Matt: untouched }).firstDamage).toBe('Shayne');
  });
});

describe('leftOutBecause', () => {
  const reasons = (match: Partial<MadeUpMatch>) => leftOutBecause(madeUp({ ...MATCH, ...match }).linked);

  it('names each flag that keeps a timeline out', () => {
    expect(reasons({})).toEqual([]);
    expect(reasons({ flags: { joinedLate: true } })).toEqual(['joinedLate']);
    expect(reasons({ flags: { interrupted: true } })).toEqual(['interrupted']);
    expect(reasons({ sidesSure: false })).toEqual(['sidesNotRead']);
    expect(reasons({ flags: { joinedLate: true, interrupted: true }, sidesSure: false })).toHaveLength(3);
  });

  it('keeps a match whose end was not seen', () => {
    expect(reasons({ flags: { endSeen: false } })).toEqual([]);
  });
});
