import { expect, it } from 'vitest';
import { indexRow, scorecard } from './report';
import type { Scored } from './score';

const side = { points: [[1000, 0]] as const, knockouts: [], lastSeenAt: 1100 };
const right: Scored = {
  truth: {
    n: 2,
    startS: 0,
    endS: 100,
    winner: 'Matt',
    matchId: 'abc',
    loggedWinner: 'Matt',
    loggedStocks: 1,
  },
  timeline: null,
  payload: {
    startedAt: 1000,
    endedAt: 1100,
    joinedLate: false,
    interrupted: true,
    endSeen: true,
    sides: [side, side],
    stocksLost: [2, 3],
    winner: 0,
    stocksLeft: 1,
    captureSessionId: 's',
    matchNumber: 2,
  },
  mattSide: 'left',
  winnerName: 'Matt',
  verdict: 'right',
};
const missing: Scored = { ...right, payload: null, mattSide: null, winnerName: null, verdict: 'open' };

it('keeps the flags, the result and the log side by side', () => {
  expect(indexRow(right)).toEqual({
    n: 2,
    startS: 0,
    endS: 100,
    matchId: 'abc',
    mattSide: 'left',
    joinedLate: false,
    interrupted: true,
    endSeen: true,
    stocksLost: [2, 3],
    winner: 0,
    stocksLeft: 1,
    winnerName: 'Matt',
    loggedWinner: 'Matt',
    loggedStocks: 1,
    verdict: 'right',
  });
  expect(indexRow(missing)).toMatchObject({ joinedLate: null, winner: null, verdict: 'open' });
});

it('counts verdicts, flags and matches missing or extra', () => {
  const text = scorecard([right, missing], [{ ...right.payload!, startedAt: 1500, endedAt: 1600 }], {
    video: 'V.MOV',
    startedAt: 1000,
    command: 'run it',
    wallS: 61,
    pieces: 3,
  });
  expect(text).toContain('1 of 2 matches found, 1 extra');
  expect(text).toContain('Logged matches: 1 right, 1 open, 0 wrong.');
  expect(text).toContain('interrupted 1 (match 2)');
  expect(text).toContain('Extra timeline from 500.0 s to 600.0 s');
  expect(text).toContain('run it');
});
