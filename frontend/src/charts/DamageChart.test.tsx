// @vitest-environment happy-dom
import { act } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { giveSize, mount } from '../testing/mount';
import type { LinkedPercents, Player } from '../types';
import { damageStory } from './damage';
import { DamageChart } from './DamageChart';
import { MARGIN, percentTop, plotHeight } from './damageLayout';
import { DamagePanels } from './DamagePanels';
import { DamagePlot } from './DamagePlot';
import fixture from './fixtures/timelines.json';
import { INK, PLAYER_FILL } from './theme';

const { finished, bothOut } = fixture as unknown as Record<'finished' | 'bothOut', LinkedPercents['timeline']>;
const storyOf = (timeline: LinkedPercents['timeline'], mattSide: 'left' | 'right' = 'right') =>
  damageStory({ matchId: 'm', mattSide, sidesSure: true, timeline });
const FIGHTERS = { Matt: 'Captain Falcon', Shayne: 'Snake' };

const textOf = (markup: string) => markup.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
const panels = (story: ReturnType<typeof storyOf>, at: number | null = null) =>
  renderToStaticMarkup(<DamagePanels story={story} order={['Matt', 'Shayne']} fighters={FIGHTERS} at={at} compact={false} />);
const plot = (story: ReturnType<typeof storyOf>, at: number | null = null) =>
  renderToStaticMarkup(<svg><DamagePlot story={story} order={['Matt', 'Shayne']} width={600} at={at} /></svg>);
const chart = (story: ReturnType<typeof storyOf>) => (
  <DamageChart story={story} order={['Matt', 'Shayne']} fighters={FIGHTERS} notes={[]} />
);
const count = (markup: string, what: string) => markup.split(what).length - 1;

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('DamagePanels', () => {
  it('shows how the match ended while no moment is pointed at', () => {
    expect(textOf(panels(storyOf(finished)))).toBe('KO Matt 0 stocks left 77 % Shayne 1 stock left');
  });

  it('follows the moment pointed at', () => {
    expect(textOf(panels(storyOf(finished), 0))).toBe('0 % Matt 3 stocks left 0 % Shayne 3 stocks left');
    expect(textOf(panels(storyOf(finished), 130))).toBe('KO Matt 0 stocks left 77 % Shayne 1 stock left');
  });

  it('greys out as many stocks as were lost', () => {
    const page = document.createElement('div');
    page.innerHTML = panels(storyOf(finished));
    const stocks = [...page.querySelectorAll<HTMLElement>('[data-mark="stock"]')];
    expect(stocks.map((icon) => icon.dataset.lost)).toEqual(['true', 'true', 'true', 'false', 'true', 'true']);
  });

  it('shows no stocks when some may be missing', () => {
    for (const flag of [{ joinedLate: true }, { interrupted: true }]) {
      const markup = panels(storyOf({ ...finished, ...flag }));
      expect(markup).not.toContain('data-mark="stock"');
      expect(textOf(markup)).toBe('KO Matt 77 % Shayne');
    }
  });

  it('claims no knockout when the end was not seen', () => {
    expect(textOf(panels(storyOf({ ...finished, endSeen: false })))).toBe('146 % Matt 77 % Shayne');
  });

  it('says KO only of the loser when both went out on the last hit', () => {
    expect(textOf(panels(storyOf(bothOut, 'left')))).toBe('– Matt 2 stocks left KO Shayne 0 stocks left');
  });

  it('has a dash once a line stops with nobody known to be out', () => {
    expect(textOf(panels(storyOf({ ...finished, endSeen: false }), 131))).toContain('– Matt');
  });
});

describe('wording', () => {
  // Some reads before a knockout miss the hit that took the stock, and a misread
  // can be too high, so none may be called the percent of the knockout.
  it('never calls a last read the percent a stock was lost at', async () => {
    giveSize(600, 900);
    for (const story of [storyOf(finished), storyOf(bothOut, 'left'), storyOf({ ...finished, interrupted: true })]) {
      const { page, close } = await mount(chart(story));
      // The drawing and its words are only there once the chart has a width.
      expect(page.querySelector('svg')?.getAttribute('aria-label')).toContain('’s last read before each lost stock: ');
      expect(page.querySelectorAll('[data-mark="line"]')).toHaveLength(2);
      expect(page.innerHTML).not.toMatch(/lost at|out at|KO at|knocked out|knockout percent|ended on/i);
      expect(page.innerHTML).toContain('the last percent read before a lost stock');
      expect(page.innerHTML).toContain('6 of the 48 checked were low');
      expect(page.innerHTML).not.toMatch(/floor|at least|one in eight/i);
      await close();
    }
  });
});

describe('DamagePlot', () => {
  it('draws one line each, a cross on every stock seen lost, and a dot on a line still in', () => {
    const marks = (story: ReturnType<typeof storyOf>) =>
      ['line', 'lost', 'in'].map((mark) => count(plot(story), `data-mark="${mark}"`));
    expect(marks(storyOf(finished))).toEqual([2, 5, 1]);
    expect(marks(storyOf(bothOut, 'left'))).toEqual([2, 4, 0]);
    expect(marks(storyOf({ ...finished, endSeen: false }))).toEqual([2, 4, 2]);
  });

  it('puts the time over the cursor, and nothing there without one', () => {
    expect(plot(storyOf(finished))).not.toContain('data-mark="clock"');
    const page = document.createElement('div');
    page.innerHTML = plot(storyOf(finished), 75.9);
    const clock = page.querySelector('[data-mark="clock"]');
    const cursor = page.querySelector('[data-mark="cursor"]');
    expect(clock?.textContent).toBe('1:15');
    expect(clock?.querySelector('text')?.getAttribute('x')).toBe(cursor?.getAttribute('x1'));
    const box = clock?.querySelector('rect');
    expect(Number(box?.getAttribute('y')) + Number(box?.getAttribute('height'))).toBeLessThanOrEqual(Number(cursor?.getAttribute('y1')));
  });

  it('marks the moment pointed at on both lines, or only where there are reads', () => {
    expect(count(plot(storyOf(finished)), 'data-mark="moment"')).toBe(0);
    expect(count(plot(storyOf(finished), 60), 'data-mark="moment"')).toBe(2);
    expect(count(plot(storyOf(finished), 130), 'data-mark="moment"')).toBe(1);
  });
});

describe('DamageChart', () => {
  it('labels both of two lines that end together at 0%', async () => {
    const complained = vi.spyOn(console, 'error');
    giveSize(226, 568);
    const at = finished.startedAt;
    const untouched = { points: [[at, 0]], knockouts: [], lastSeenAt: at + 60 } as const;
    const { page, close } = await mount(
      chart(storyOf({ ...finished, endedAt: at + 60, sides: [untouched, untouched] })),
    );
    expect(page.querySelectorAll('[data-mark="label"]')).toHaveLength(2);
    expect(complained).not.toHaveBeenCalled();
    await close();
  });

  it('tells labels apart even when two have to share a spot', async () => {
    const complained = vi.spyOn(console, 'error');
    giveSize(226, 568);
    const at = finished.startedAt;
    // More drops in one second than there are places to label them.
    const drops = Array.from({ length: 15 }, () => ({ at: at + 30, percent: 0 }));
    const side = { points: [[at, 0]], knockouts: drops, lastSeenAt: at + 60 } as const;
    const { page, close } = await mount(chart(storyOf({ ...finished, endSeen: false, sides: [side, side] })));
    const spots = [...page.querySelectorAll('[data-mark="label"] text')].map((t) => `${t.getAttribute('x')} ${t.getAttribute('y')}`);
    expect(new Set(spots).size).toBeLessThan(spots.length);
    expect(complained).not.toHaveBeenCalled();
    await close();
  });

  it('draws a lower plot on a phone on its side', async () => {
    const heightOn = async (width: number, screen: number) => {
      giveSize(width, screen);
      const { page, close } = await mount(chart(storyOf(finished)));
      const height = Number(page.querySelector('svg')?.getAttribute('height'));
      await close();
      vi.restoreAllMocks();
      return height;
    };
    expect(await heightOn(752, 900)).toBe(330);
    expect(await heightOn(752, 390)).toBe(plotHeight(752, 390));
    expect(plotHeight(752, 390)).toBeLessThan(330);
  });

  it('follows the screen when it turns', async () => {
    giveSize(752, 390);
    const { page, close } = await mount(chart(storyOf(finished)));
    const height = () => Number(page.querySelector('svg')?.getAttribute('height'));
    const low = height();
    giveSize(752, 900);
    await act(async () => window.dispatchEvent(new Event('resize')));
    expect(height()).toBeGreaterThan(low);
    await close();
  });
});

// Worked out from the stored timeline alone, so that a line, colour or figure
// given to the wrong player shows up.
describe.each(['left', 'right'] as const)('whose is whose, with Matt on the %s', (mattSide) => {
  const WIDTH = 600;
  const HEIGHT = plotHeight(WIDTH);
  const story = storyOf(finished, mattSide);
  const sideOf = (player: Player) => finished.sides[(player === 'Matt') === (mattSide === 'left') ? 0 : 1];
  const since = (at: number) => at - finished.startedAt;
  const top = percentTop(finished.sides.flatMap(({ points }) => points.map(([, percent]) => percent)));
  const xAt = (sec: number) =>
    MARGIN.left + (sec / since(finished.endedAt)) * (WIDTH - MARGIN.left - MARGIN.right);
  const yAt = (percent: number) =>
    HEIGHT - MARGIN.bottom - (percent / top) * (HEIGHT - MARGIN.top - MARGIN.bottom);
  const heldAt = (player: Player, sec: number) =>
    sideOf(player).points.filter(([at]) => since(at) <= sec).reduce((_, [, percent]) => percent, 0);
  const PLAYERS: readonly Player[] = ['Matt', 'Shayne'];
  const marksOf = (at: number | null, what: string) => {
    const page = document.createElement('div');
    page.innerHTML = plot(story, at);
    return [...page.querySelectorAll(what)];
  };

  it.each(PLAYERS)('draws %s’s reads in their colour, up to their last read', (player) => {
    const [line, ...others] = marksOf(null, `[data-mark="line"][stroke="${PLAYER_FILL[player]}"]`);
    expect(others).toEqual([]);
    // One stretch per stock, each from its own M.
    const corners = (line.getAttribute('d') ?? '').slice(1).split(/[ML]/).map((corner) => corner.split(' ').map(Number));
    const { points, lastSeenAt } = sideOf(player);
    const percents = points.map(([, percent]) => percent);
    const [lastX, lastY] = corners[corners.length - 1];
    expect(lastX).toBeCloseTo(xAt(since(lastSeenAt)), 0);
    expect(lastY).toBeCloseTo(yAt(percents[percents.length - 1]), 0);
    expect(Math.min(...corners.map(([, y]) => y))).toBeCloseTo(yAt(Math.max(...percents)), 0);
  });

  it('crosses each lost stock in its player’s colour, and dots the line still in', () => {
    const winner: Player = mattSide === 'left' ? 'Matt' : 'Shayne';
    const crosses = marksOf(null, '[data-mark="lost"]').map((cross) => [...cross.querySelectorAll('path')].pop()?.getAttribute('stroke'));
    const lost = (player: Player) => crosses.filter((stroke) => stroke === PLAYER_FILL[player]).length;
    expect(PLAYERS.map(lost)).toEqual(PLAYERS.map((player) => (player === winner ? 2 : 3)));
    expect(marksOf(null, '[data-mark="in"]').map((dot) => dot.getAttribute('fill'))).toEqual([PLAYER_FILL[winner]]);
  });

  it.each(PLAYERS)('puts %s’s dot on their own line', (player) => {
    const [dot] = marksOf(60, `[data-mark="moment"][fill="${PLAYER_FILL[player]}"]`);
    expect(Number(dot.getAttribute('cy'))).toBeCloseTo(yAt(heldAt(player, 60)), 0);
  });

  it('puts each number by its player’s own mark, or dots it in their colour, and keeps it in ink', () => {
    const ends = marksOf(null, '[data-mark="lost"], [data-mark="in"]').map((mark) => ({
      fill: [...mark.querySelectorAll('path')].pop()?.getAttribute('stroke') ?? mark.getAttribute('fill'),
      x: Number(mark.getAttribute('data-x')),
      y: Number(mark.getAttribute('data-y')),
    }));
    const labels = marksOf(null, '[data-mark="label"]').map((label) => {
      const text = label.querySelector('text');
      // Its middle: a figure is about 8 px wide.
      const x = Number(text?.getAttribute('x')) + 4 * (text?.textContent?.length ?? 0);
      const y = Number(text?.getAttribute('y'));
      const near = [...ends].sort((a, b) => Math.hypot(a.x - x, a.y - y) - Math.hypot(b.x - x, b.y - y))[0];
      const owner = label.querySelector('[data-mark="owner"]')?.getAttribute('fill') ?? near.fill;
      return [owner, text?.getAttribute('fill'), label.textContent];
    });
    const wanted = PLAYERS.flatMap((player) => {
      const { points, knockouts } = sideOf(player);
      const percents = [...knockouts.map(({ percent }) => percent), points[points.length - 1][1]];
      return percents.map((percent) => [PLAYER_FILL[player], INK.strong, `${Math.round(percent)}%`]);
    });
    expect([...labels].sort()).toEqual([...wanted].sort());
  });

  it.each([true, false])('keys each name with its line’s colour, compact: %s', (compact) => {
    const page = document.createElement('div');
    page.innerHTML = renderToStaticMarkup(
      <DamagePanels story={story} order={['Matt', 'Shayne']} fighters={FIGHTERS} at={null} compact={compact} />,
    );
    const keys = [...page.querySelectorAll<HTMLElement>('[data-mark="key"]')];
    expect(keys.map((key) => [key.nextElementSibling?.textContent, key.style.background])).toEqual(
      PLAYERS.map((player) => [player, PLAYER_FILL[player]]),
    );
  });

  it('reads out each player’s own percent', async () => {
    giveSize(600, 900);
    const { page, close } = await mount(chart(story));
    const slider = page.querySelector('[role="slider"]');
    const press = (key: string) =>
      act(async () => slider?.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true })));
    for (let i = 0; i < 6; i++) await press('PageUp');
    const [matt, shayne] = PLAYERS.map((player) => `${Math.round(heldAt(player, 60))}%`);
    expect(matt).not.toBe(shayne);
    expect(slider?.getAttribute('aria-valuetext')).toBe(`1:00, Matt ${matt}, Shayne ${shayne}`);
    expect(page.querySelector('[data-mark="clock"]')?.textContent).toBe('1:00');
    expect(page.querySelector('[data-mark="panels"]')?.textContent).toMatch(new RegExp(`^${matt}Matt.*${shayne}Shayne`));
    await close();
  });
});
