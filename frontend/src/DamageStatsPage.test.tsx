// @vitest-environment happy-dom
import { act } from 'react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEC_23, matches, percents } from './charts/fixtures/dec23';
import { madeUp, type MadeUpMatch } from './charts/fixtures/madeUp';
import { many, mattWins } from './charts/fixtures/madeUpNights';
import { heat } from './charts/theme';
import DamageStatsPage from './DamageStatsPage';
import { giveSize, mount, type Mounted } from './testing/mount';
import type { LinkedPercents, Match } from './types';

interface Served {
  percents: readonly LinkedPercents[];
  matches: readonly Match[];
  startedOn?: string;
}

const asked = vi.fn();

function serve({ percents: timelines, matches: log, startedOn = '2027-02-03 20:15:00' }: Served) {
  vi.stubGlobal('fetch', vi.fn(async (url: string) => {
    asked(url);
    const [path] = url.split('?');
    if (path.endsWith('/percents')) return Response.json({ success: true, percents: timelines });
    if (path === '/api/matches') return Response.json({ success: true, matches: log, total: log.length });
    return Response.json({ success: true, start_time: startedOn });
  }));
}
const serveMadeUp = (night: readonly MadeUpMatch[]) => {
  const made = night.map(madeUp);
  serve({ percents: made.map(({ linked }) => linked), matches: made.map(({ logged }) => logged) });
};

const open = (sessionId: string) =>
  mount(
    <MemoryRouter initialEntries={[`/sessions/${sessionId}/damage`]}>
      <Routes><Route path="/sessions/:session_id/damage" element={<DamageStatsPage />} /></Routes>
    </MemoryRouter>,
  );
const loaded = ({ page }: Mounted) => vi.waitFor(() => expect(page.querySelector('h2')).not.toBeNull(), 5000);
/** All a reader gets, the words for a screen reader included. */
const wordsIn = (page: HTMLElement) =>
  [page.textContent, ...[...page.querySelectorAll('[aria-label], [alt], [title]')].flatMap((el) =>
    ['aria-label', 'alt', 'title'].map((name) => el.getAttribute(name) ?? ''))].join(' ');
const headings = (page: HTMLElement) => [...page.querySelectorAll('h3')].map((h) => h.textContent);

beforeEach(() => giveSize(700, 900));
afterEach(() => {
  document.body.replaceChildren();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  asked.mockClear();
});

describe('the page for December 23', () => {
  // Shown once: the stats take a moment to work out, and nothing here changes the page.
  let page: HTMLElement;
  let requests: string[];
  let errors: number;
  const LAST_READ = 'Last read before a lost stock';
  const card = (name: string) => [...page.querySelectorAll('section')].find((s) => s.querySelector('h3')?.textContent === name)!;

  beforeAll(async () => {
    const logged = vi.spyOn(console, 'error');
    giveSize(700, 900);
    serve({ percents, matches, startedOn: DEC_23.startedOn });
    const mounted = await open(DEC_23.sessionId);
    await loaded(mounted);
    page = mounted.page.cloneNode(true) as HTMLElement;
    requests = asked.mock.calls.map(([url]) => url as string);
    errors = logged.mock.calls.length;
    await mounted.close();
  });

  it('has its title, the way back and the stats in order', () => {
    expect(page.querySelector('h2')?.textContent).toBe('Damage stats');
    expect(page.textContent).toContain('Wednesday Night Set · Dec 23, 2026');
    const back = [...page.querySelectorAll('a')].find((a) => a.textContent === '← Back to the session');
    expect(back?.getAttribute('href')).toBe('/sessions/2026-12-23-20');
    expect(headings(page)).toEqual([
      'Who was ahead, match by match', 'Last read before a lost stock', 'Stock length', 'Damage read per match', 'First lead',
      'Time ahead on stocks', 'Lead changes', 'Comebacks', 'First damage',
    ]);
    expect(errors).toBe(0);
  });

  it('shows every number of the list', () => {
    const text = page.textContent ?? '';
    for (const number of [
      '125.6%', '131.1%', '86.8% to 144.3%', '91.4% to 153.3%', 'Median of 90 lost', 'Median of 86 lost',
      '47.9 s', '52.2 s', '33.4 to 71.5 s', '32.7 to 70.0 s', '323.0', '327.1', '13.3%', '24.6%', '62.1%',
      '133.3%', '111.0 to 144.5', '114.1%', '85.6 to 139.3', '147.4%', '134.4 to 154.2', '132.2%', '102.8 to 140.1', '59.0 to 112.4',
      '60.1 s', '48.0 to 70.1', '44.8 s', '33.5 to 53.0', '61.5 s', '51.6 to 71.6', '49.3 s', '44.1 to 53.4', '34.5 s', '22.2 to 59.8',
      '14Matt', '22Shayne', '21On Matt', '15On Shayne', '2Too close to call', '8of 36 matches', '10of 36 matches',
    ]) expect(text).toContain(number);
    // Shayne's middle half starts at 91.4% too, so this one is looked for in its row.
    const row = card(LAST_READ).querySelector('[aria-label="Falcon v Zero Suit Samus"]')?.parentElement;
    expect(row?.textContent).toContain('Shayne’s91.4%59.0 to 112.4');
  });

  it('colours by how high they are the last reads, and no other number', () => {
    // Each big number is slanted, and is the plain colour or one of the game's.
    const hot = [...page.querySelectorAll<HTMLElement>('span[style*="skewX"]')].filter(({ style }) => style.color !== 'var(--fg-light)');
    const inCard = [...card(LAST_READ).querySelectorAll('span[style*="skewX"]')];
    expect(hot).toEqual(inCard);
    expect(hot.map(({ textContent }) => textContent)).toEqual(['125.6%', '131.1%', '133.3%', '147.4%', '114.1%', '132.2%', '91.4%']);
    for (const { style, textContent } of hot) expect(style.color).toBe(heat(parseFloat(textContent ?? '')));
  });

  it('has none of the words that say who or what caused damage', () => {
    expect(wordsIn(page)).not.toMatch(/kill percent|lost at|dealt|taken|combo/i);
  });

  it('splits no comeback and no win of a first leader by player', () => {
    expect(wordsIn(card('Comebacks'))).not.toMatch(/Matt|Shayne/);
    const lead = wordsIn(card('First lead'));
    expect(lead).toContain('That player won 24 of the 36');
    expect(lead).not.toMatch(/(Matt|Shayne)[^.]* won/);
  });

  it('draws each chart with words for a screen reader', () => {
    const labels = [...page.querySelectorAll('svg[role="img"]')].map((svg) => svg.getAttribute('aria-label'));
    // Columns, two charts in each of two cards, dots, and one for each of the last five.
    expect(labels).toHaveLength(11);
    for (const label of labels) expect(label?.length).toBeGreaterThan(12);
  });

  it('draws the fighters’ names over their strips', () => {
    const names = [...page.querySelectorAll('svg text')].filter((text) => text.textContent === 'Falcon');
    const strips = [...page.querySelectorAll('[data-mark="strip"]')];
    expect([names.length > 0, strips.length]).toEqual([true, 7]);
    for (const name of names) {
      for (const strip of strips) expect(strip.compareDocumentPosition(name) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    }
  });

  it('asks for every match of the session, once', () => {
    expect([...requests].sort()).toEqual([
      '/api/matches?session_id=2026-12-23-20&limit=200', '/api/sessions/2026-12-23-20', '/api/sessions/2026-12-23-20/percents',
    ]);
  });
});

describe('a session with too few timelines', () => {
  it('says there are none, with the way back and nothing else', async () => {
    serve({ percents: [], matches });
    const mounted = await open('s1');
    await loaded(mounted);
    const { page, close } = mounted;
    expect(page.textContent).toContain('No match in this session has a percent timeline, so there are no damage stats.');
    expect(page.querySelector('a')?.textContent).toBe('← Back to the session');
    expect([headings(page), page.querySelectorAll('svg').length]).toEqual([[], 0]);
    await close();
  });

  it('says that every timeline is left out, with the way back and nothing else', async () => {
    serveMadeUp(many(3, (i) => mattWins(i, { flags: { interrupted: true } })));
    const mounted = await open('s1');
    await loaded(mounted);
    const { page, close } = mounted;
    expect(page.textContent).toContain('3 filmed matches are left out because');
    expect(page.textContent).toContain('That leaves none for damage stats.');
    expect(page.textContent).not.toContain('No match in this session has a percent timeline');
    expect(page.querySelector('a')?.textContent).toBe('← Back to the session');
    expect([headings(page), page.querySelectorAll('svg').length]).toEqual([[], 0]);
    await close();
  });

  it('draws the matches it has and one sentence when no stat has enough', async () => {
    serveMadeUp(many(4, (i) => mattWins(i)));
    const mounted = await open('s1');
    await loaded(mounted);
    const { page, close } = mounted;
    expect(headings(page)).toEqual(['Who was ahead, match by match']);
    expect(page.textContent).toContain('4 matches in this session have a percent timeline.');
    expect(page.querySelectorAll('svg[role="img"]')).toHaveLength(1);
    await close();
  });

  it('says in the words of the chart how many of the filmed matches it draws', async () => {
    serveMadeUp([...many(4, (i) => mattWins(i)), mattWins(4, { flags: { interrupted: true } })]);
    const mounted = await open('s1');
    await loaded(mounted);
    const { page, close } = mounted;
    expect(page.querySelectorAll('[data-mark="column"]')).toHaveLength(4);
    expect(page.querySelector('svg[role="img"]')?.getAttribute('aria-label')).toMatch(/^4 of the 5 filmed matches in order, /);
    await close();
  });

  it('keeps the name of a stat without enough, and says what it needs', async () => {
    serveMadeUp(many(12, (i) => mattWins(i, {}, { left: 1 })));
    const mounted = await open('s1');
    await loaded(mounted);
    const { page, close } = mounted;
    expect(headings(page)).toHaveLength(9);
    expect(page.textContent?.split('Needs 25 matches; this session has 12.')).toHaveLength(7);
    await close();
  });
});

describe('before and instead of the stats', () => {
  it('says that it is loading', async () => {
    vi.stubGlobal('fetch', vi.fn(() => new Promise(() => {})));
    const { page, close } = await open('s1');
    expect(page.textContent).toContain('Loading damage stats…');
    await close();
  });

  it('says what went wrong and tries again when asked', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({ success: false, message: 'Session s1 not found' })));
    const { page, close } = await open('s1');
    await vi.waitFor(() => expect(page.textContent).toContain('Session s1 not found'));
    expect(page.querySelector('a')?.textContent).toBe('← Back to the session');
    serveMadeUp(many(4, (i) => mattWins(i)));
    await act(async () => page.querySelector('button')?.click());
    await vi.waitFor(() => expect(headings(page)).toEqual(['Who was ahead, match by match']));
    await close();
  });

  it('prints a fighter’s name as text, whatever is in it', async () => {
    const fighters = { Matt: '<img src=x onerror=alert(1)>', Shayne: 'Snake' };
    serveMadeUp(many(12, (i) => mattWins(i, { fighters }, { left: 1 })));
    const mounted = await open('s1');
    await loaded(mounted);
    expect(mounted.page.querySelector('[onerror]')).toBeNull();
    expect(mounted.page.textContent).toContain('Matt played <img src=x onerror=alert(1)> in 12 of the 12');
    await mounted.close();
  });
});
