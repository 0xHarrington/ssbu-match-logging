// @vitest-environment happy-dom
import { act } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import fixture from '../../charts/fixtures/timelines.json';
import { giveSize, mount } from '../../testing/mount';
import type { Match } from '../../types';
import DamageModal from './DamageModal';

const match: Match = {
  match_id: 'ff3e656e86c4',
  datetime: '2026-12-23 21:53:10',
  shayne_character: 'Snake',
  matt_character: 'Captain Falcon',
  winner: 'Shayne',
  stage: 'Hollow Bastion',
  stocks_remaining: 1,
};
// Matt loses three stocks in this one, and Shayne two.
const percents = { matchId: match.match_id, mattSide: 'right', sidesSure: true, timeline: fixture.finished };

/** Answers for this match's percents only, one per request. */
async function open(shown: Match, ...answers: unknown[]) {
  giveSize(600, 800);
  vi.stubGlobal('fetch', vi.fn(async (url: string) => {
    if (url !== `/api/matches/${match.match_id}/percents`) throw new Error(`No answer for ${url}`);
    return Response.json(answers.shift());
  }));
  const { page, close } = await mount(<DamageModal match={shown} onClose={() => undefined} />);
  const text = () => (page.textContent ?? '').replace(/\s+/g, ' ');
  await vi.waitFor(() => expect(text()).not.toContain('Loading percents'));
  const retry = () => [...page.querySelectorAll('button')].find((button) => button.textContent === 'Retry');
  return { page, text, retry, close };
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('DamageModal', () => {
  it('charts the percents of the match, each player with their own fighter', async () => {
    const { page, text, retry, close } = await open(match, { success: true, percents });
    expect(text()).toContain('Captain Falcon vs Snake');
    expect(text()).toContain('Shayne won, 1 stock left · Hollow Bastion · 21:53');
    expect(text()).toMatch(/KO\s*Matt\s*0 stocks left/);
    expect(text()).toMatch(/77%\s*Shayne\s*1 stock left/);
    expect(page.querySelector('svg')).not.toBeNull();
    expect(text()).not.toContain('match the log');
    expect(retry()).toBeUndefined();
    await close();
  });

  it('sets the stage behind it, and does without for a stage it has no picture of', async () => {
    const shown = await open(match, { success: true, percents });
    expect(shown.page.querySelector('[data-mark="stage"] img')?.getAttribute('src')).toContain('hollow');
    await shown.close();
    // About 220 old games have a timestamp where the stage should be.
    const bare = await open({ ...match, stage: '1761264000' }, { success: true, percents });
    expect(bare.page.querySelector('[data-mark="stage"]')).toBeNull();
    expect(bare.text()).toContain('Captain Falcon vs Snake');
    await bare.close();
  });

  it('says so when the percents dispute the logged result', async () => {
    const { text, close } = await open({ ...match, winner: 'Matt' }, { success: true, percents });
    expect(text()).toContain('This doesn’t match the log: the percents have Shayne winning with 1 stock left.');
    await close();
  });

  it('offers Retry when the answer has no percents in it', async () => {
    const { text, retry, close } = await open(match, { success: true }, { success: true, percents });
    expect(text()).toContain('no percents');
    await act(async () => retry()?.click());
    await vi.waitFor(() => expect(text()).toContain('0 stocks left'));
    expect(retry()).toBeUndefined();
    await close();
  });
});
