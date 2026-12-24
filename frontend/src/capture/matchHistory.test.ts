import { describe, expect, it } from 'vitest';
import type { VisionCard, VisionMatchState } from '../types';
import { recordMatch, resultLabel, type SeenMatch } from './matchHistory';

const match = (number: number, inMatch = true): VisionMatchState => ({
  number,
  inMatch,
  stage: 'Smashville',
  stageConfirmed: true,
  stageVotes: { Smashville: 3 },
  skipped: null,
});

const card = (matchNumber: number, fields: Partial<VisionCard> = {}): VisionCard => ({
  matchNumber,
  shayneCharacter: 'Snake',
  mattCharacter: 'Captain Falcon',
  winner: 'Matt',
  stocksRemaining: 2,
  stage: 'Smashville',
  confidence: 0.98,
  needsReview: [],
  ...fields,
});

describe('recordMatch', () => {
  it('ignores reads before the first match', () => {
    expect(recordMatch([], match(0, false), null, 5)).toEqual([]);
  });

  it('keeps when a match was first and last played', () => {
    let seen = recordMatch([], match(1), null, 10);
    seen = recordMatch(seen, match(1), null, 15);
    seen = recordMatch(seen, match(1, false), null, 20);
    expect(seen).toHaveLength(1);
    expect(seen[0]).toMatchObject({ firstSeen: 10, lastSeen: 15, inMatch: false });
  });

  it('keeps one entry per match, with its latest stage', () => {
    let seen = recordMatch([], { ...match(1), stage: null }, null, 5);
    seen = recordMatch(seen, match(1), null, 10);
    seen = recordMatch(seen, { ...match(2), stage: null }, null, 60);
    expect(seen.map((m) => [m.number, m.stage, m.firstSeen, m.lastSeen])).toEqual([
      [1, 'Smashville', 5, 10],
      [2, null, 60, 60],
    ]);
  });

  it('attaches the result and keeps it on later reads', () => {
    let seen = recordMatch([], match(1), null, 10);
    seen = recordMatch(seen, match(1, false), card(1), 20);
    seen = recordMatch(seen, match(1, false), null, 25);
    expect(seen[0].card?.winner).toBe('Matt');
  });

  it('gives a late result to the match it belongs to', () => {
    let seen = recordMatch([], match(1), null, 10);
    seen = recordMatch(seen, match(2), card(1), 60);
    expect(seen.map((m) => m.card?.matchNumber ?? null)).toEqual([1, null]);
  });
});

describe('resultLabel', () => {
  const ended = (result: VisionCard | null): SeenMatch => ({
    ...match(1, false),
    firstSeen: 0,
    lastSeen: 100,
    card: result,
  });

  it('says who won and by how much, as far as it is known', () => {
    expect(resultLabel(ended(null))).toBeNull();
    expect(resultLabel(ended(card(1)))).toBe('Matt won, 2 stocks left');
    expect(resultLabel(ended(card(1, { stocksRemaining: 1 })))).toBe('Matt won, 1 stock left');
    expect(resultLabel(ended(card(1, { stocksRemaining: null })))).toBe('Matt won');
    expect(resultLabel(ended(card(1, { winner: null })))).toBe('winner not clear');
  });
});
