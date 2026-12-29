import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { Match } from '../../types';
import MatchRow from './MatchRow';

const match: Match = {
  match_id: 'ff3e656e86c4',
  datetime: '2026-12-23 21:53:10',
  shayne_character: 'Snake',
  matt_character: 'Captain Falcon',
  winner: 'Shayne',
  stage: 'Hollow Bastion',
  stocks_remaining: 1,
};
const row = (ids?: string[]) =>
  renderToStaticMarkup(
    <MatchRow match={match} charts={ids && { ids: new Set(ids), open: () => undefined }} />,
  );

describe('MatchRow', () => {
  it('offers the damage chart only for a match that has one', () => {
    expect(row([match.match_id])).toContain('aria-label="Damage chart"');
    expect(row(['another'])).not.toContain('Damage chart');
    expect(row([])).not.toContain('Damage chart');
    expect(row()).not.toContain('Damage chart');
  });
});
