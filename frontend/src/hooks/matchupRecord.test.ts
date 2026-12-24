import { describe, it, expect } from 'vitest';
import { tallyMatchup } from './matchupRecord';
import type { Match } from '../types';

const match = (shayne: string, matt: string, winner: string) =>
  ({ shayne_character: shayne, matt_character: matt, winner }) as Match;

const matches = [
  match('Fox', 'Ike', 'Matt'),
  match('Fox', 'Wolf', 'Shayne'),
  match('Fox', 'Ike', 'Shayne'),
  match('Fox', 'Ike', 'Matt'),
  match('Ike', 'Fox', 'Shayne'),
];

describe('tallyMatchup', () => {
  it('counts only the requested pairing, not the most recent or mirrored one', () => {
    expect(tallyMatchup(matches, 'Fox', 'Ike')).toEqual({ games: 3, shayneWins: 1, mattWins: 2 });
    expect(tallyMatchup(matches, 'Fox', 'Wolf')).toEqual({ games: 1, shayneWins: 1, mattWins: 0 });
  });

  it('returns null for a pairing not played', () => {
    expect(tallyMatchup(matches, 'Wolf', 'Ike')).toBeNull();
  });
});
