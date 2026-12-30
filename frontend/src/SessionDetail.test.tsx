// @vitest-environment happy-dom
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { madeUp } from './charts/fixtures/madeUp';
import { mattWins } from './charts/fixtures/madeUpNights';
import SessionDetail from './SessionDetail';
import { giveSize, mount } from './testing/mount';

const match = (match_id: string, stage: string) => ({
  match_id,
  datetime: '2026-12-23 21:53:10',
  shayne_character: 'Snake',
  matt_character: 'Captain Falcon',
  winner: 'Shayne',
  stage,
  stocks_remaining: 1,
});
const timeline = (interrupted: boolean, id = 'with') => madeUp(mattWins(0, { id, flags: { interrupted } })).linked;
const ANSWERS: Record<string, unknown> = {
  '/api/matches': { success: true, total: 2, matches: [match('with', 'Smashville'), match('without', 'Kalos Pokemon League')] },
  '/api/stats': { success: true, stats: { matt_win_rate: 50, shayne_win_rate: 50 } },
  '/api/percents/linked': { success: true, matchIds: ['with'] },
  '/api/sessions/s1/percents': { success: true, percents: [timeline(false)] },
  '/api/sessions/s1': {
    success: true, session_id: 's1', start_time: '2026-12-23 21:00:00', end_time: '2026-12-23 22:00:00',
    total_games: 2, shayne_wins: 2, matt_wins: 0,
    shayne_characters: { Snake: 2 }, matt_characters: { 'Captain Falcon': 2 }, stage_stats: [], matchup_stats: [],
  },
};

const serve = (changed: Record<string, unknown> = {}) => {
  const asked = vi.fn(async (url: string) => {
    const answer = { ...ANSWERS, ...changed }[url.split('?')[0]];
    if (!answer) throw new Error(`No answer for ${url}`);
    return Response.json(answer);
  });
  vi.stubGlobal('fetch', asked);
  return asked;
};
const open = () =>
  mount(
    <MemoryRouter initialEntries={['/sessions/s1']}>
      <Routes>
        <Route path="/sessions/:session_id" element={<SessionDetail />} />
      </Routes>
    </MemoryRouter>,
  );

beforeEach(() => giveSize(700, 900));
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('SessionDetail', () => {
  it('offers the damage chart only on the matches that have one', async () => {
    const complained = vi.spyOn(console, 'error');
    serve();
    const { page, close } = await open();
    await vi.waitFor(() => expect(page.querySelector('[aria-label="Damage chart"]')).not.toBeNull());
    expect(page.querySelectorAll('[aria-label="Edit match"]')).toHaveLength(2);
    const buttons = [...page.querySelectorAll('[aria-label="Damage chart"]')];
    expect(buttons.map((button) => button.parentElement?.textContent)).toEqual([expect.stringContaining('Smashville')]);
    expect(complained).not.toHaveBeenCalled();
    await close();
  });
});

describe('the way in to the damage stats', () => {
  const wayIn = (page: HTMLElement) => page.querySelector<HTMLAnchorElement>('a[href="/sessions/s1/damage"]');

  it('shows after the story of the night, with the filmed matches counted and drawn', async () => {
    serve();
    const { page, close } = await open();
    await vi.waitFor(() => expect(wayIn(page)).not.toBeNull());
    expect(wayIn(page)?.textContent).toBe('Damage stats1 filmed match');
    expect(wayIn(page)?.querySelector('svg[role="img"]')).not.toBeNull();
    expect(wayIn(page)?.previousElementSibling?.textContent).toContain('Story of the night');
    await close();
  });

  it('counts the filmed matches that are left out too, and draws the others', async () => {
    serve({ '/api/sessions/s1/percents': { success: true, percents: [timeline(false), timeline(true, 'without')] } });
    const { page, close } = await open();
    await vi.waitFor(() => expect(wayIn(page)).not.toBeNull());
    expect(wayIn(page)?.textContent).toBe('Damage stats2 filmed matches');
    expect(wayIn(page)?.querySelectorAll('[data-mark="column"]')).toHaveLength(1);
    await close();
  });

  it('is read out as its title and count, without the drawing', async () => {
    serve();
    const { page, close } = await open();
    await vi.waitFor(() => expect(wayIn(page)).not.toBeNull());
    const readOut = wayIn(page)?.cloneNode(true) as HTMLElement;
    readOut.querySelectorAll('[aria-hidden="true"]').forEach((hidden) => hidden.remove());
    expect(readOut.textContent).toBe('Damage stats1 filmed match');
    expect(readOut.querySelectorAll('svg, [aria-label], [title], [role]')).toHaveLength(0);
    await close();
  });

  it('is not there without a timeline, and none are asked for', async () => {
    const asked = serve({ '/api/percents/linked': { success: true, matchIds: ['of another session'] } });
    const { page, close } = await open();
    await vi.waitFor(() => expect(asked).toHaveBeenCalledWith('/api/percents/linked', expect.anything()));
    await vi.waitFor(() => expect(page.textContent).toContain('Kalos Pokemon League'));
    expect(wayIn(page)).toBeNull();
    expect(asked.mock.calls.map(([url]) => url)).not.toContain('/api/sessions/s1/percents');
    await close();
  });

  it('is not there when no timeline can be used', async () => {
    const asked = serve({ '/api/sessions/s1/percents': { success: true, percents: [timeline(true)] } });
    const { page, close } = await open();
    await vi.waitFor(() => expect(asked).toHaveBeenCalledWith('/api/sessions/s1/percents', expect.anything()));
    await vi.waitFor(() => expect(page.querySelector('[aria-label="Damage chart"]')).not.toBeNull());
    expect(wayIn(page)).toBeNull();
    await close();
  });
});
