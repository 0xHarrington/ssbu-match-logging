// @vitest-environment happy-dom
import { act } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { giveSize, mount } from '../testing/mount';
import type { LinkedPercents, Player } from '../types';
import { damageStory } from './damage';
import { DamageChart } from './DamageChart';
import { DamageNumbers } from './DamageNumbers';
import { MARGIN, percentTop, plotHeight } from './damageLayout';
import { DamagePlot } from './DamagePlot';
import fixture from './fixtures/timelines.json';
import { INK, PLAYER_FILL } from './theme';

const { finished, bothOut } = fixture as unknown as Record<'finished' | 'bothOut', LinkedPercents['timeline']>;
const storyOf = (timeline: LinkedPercents['timeline'], mattSide: 'left' | 'right' = 'right') =>
  damageStory({ matchId: 'm', mattSide, sidesSure: true, timeline });
const FIGHTERS = { Matt: 'Captain Falcon', Shayne: 'Snake' };

const textOf = (markup: string) => markup.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
const numbers = (story: ReturnType<typeof storyOf>) =>
  textOf(renderToStaticMarkup(<DamageNumbers story={story} order={['Matt', 'Shayne']} fighters={FIGHTERS} />));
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

describe('DamageNumbers', () => {
  it('gives the last read before every lost stock, and the last one of a player still in', () => {
    expect(numbers(storyOf(finished))).toBe(
      'Last read before each lost stock Matt Captain Falcon 3 stocks lost 73%, 99%, 146% Shayne Snake 2 stocks lost 178%, 102% Still in, last read at 77%',
    );
  });

  it('gives a player with no lost stock a line too', () => {
    const [a, b] = finished.sides;
    const clean = { ...finished, sides: [{ ...a, knockouts: [] }, b] as const };
    expect(numbers(storyOf(clean))).toContain('Shayne Snake No stocks lost Still in, last read at 77%');
  });

  it('counts no stocks when some may be missing', () => {
    for (const flag of [{ joinedLate: true }, { interrupted: true }, { endSeen: false }]) {
      expect(numbers(storyOf({ ...finished, ...flag }))).not.toMatch(/\d stocks? lost|no stocks/i);
    }
  });

  it('does not say a player was still in when the end was not seen', () => {
    const text = numbers(storyOf({ ...finished, endSeen: false }));
    expect(text).toContain('73%, 99% Last read at 146%');
    expect(text).not.toMatch(/still in/i);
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
      expect(page.innerHTML).toContain('a last read can be low: 6 of the 48 checked');
      expect(page.innerHTML).toContain('A misread can put one high');
      expect(page.innerHTML).not.toMatch(/floor|at least|one in eight/i);
      await close();
    }
  });
});

describe('DamagePlot', () => {
  it('draws one line each and a cross only on a last knockout that was seen', () => {
    expect(count(plot(storyOf(finished)), 'data-mark="line"')).toBe(2);
    expect(count(plot(storyOf(finished)), 'data-mark="out"')).toBe(1);
    expect(count(plot(storyOf(bothOut, 'left')), 'data-mark="out"')).toBe(2);
    expect(count(plot(storyOf({ ...finished, endSeen: false })), 'data-mark="out"')).toBe(0);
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
    const corners = (line.getAttribute('d') ?? '').slice(1).split('L').map((corner) => corner.split(' ').map(Number));
    const { points, lastSeenAt } = sideOf(player);
    const percents = points.map(([, percent]) => percent);
    const [lastX, lastY] = corners[corners.length - 1];
    expect(lastX).toBeCloseTo(xAt(since(lastSeenAt)), 0);
    expect(lastY).toBeCloseTo(yAt(percents[percents.length - 1]), 0);
    expect(Math.min(...corners.map(([, y]) => y))).toBeCloseTo(yAt(Math.max(...percents)), 0);
  });

  it('puts the cross on the player who went out, in their colour', () => {
    const out: Player = mattSide === 'left' ? 'Shayne' : 'Matt';
    const strokes = marksOf(null, '[data-mark="out"] path').map((path) => path.getAttribute('stroke'));
    expect(strokes[strokes.length - 1]).toBe(PLAYER_FILL[out]);
  });

  it.each(PLAYERS)('puts %s’s dot on their own line', (player) => {
    const [dot] = marksOf(60, `[data-mark="moment"][fill="${PLAYER_FILL[player]}"]`);
    expect(Number(dot.getAttribute('cy'))).toBeCloseTo(yAt(heldAt(player, 60)), 0);
  });

  it('dots each number on the plot in its player’s colour, and keeps the number in ink', () => {
    const labels = marksOf(null, '[data-mark="label"]').map((label) => [
      label.querySelector('[data-mark="owner"]')?.getAttribute('fill'),
      label.querySelector('text')?.getAttribute('fill'),
      label.textContent,
    ]);
    const wanted = PLAYERS.flatMap((player) => {
      const { points, knockouts } = sideOf(player);
      const percents = [...knockouts.map(({ percent }) => percent), points[points.length - 1][1]];
      return percents.map((percent) => [PLAYER_FILL[player], INK.strong, `${Math.round(percent)}%`]);
    });
    expect([...labels].sort()).toEqual([...wanted].sort());
  });

  it('keys each name with its line’s colour', () => {
    const page = document.createElement('div');
    page.innerHTML = renderToStaticMarkup(
      <DamageNumbers story={story} order={['Matt', 'Shayne']} fighters={FIGHTERS} />,
    );
    const keys = [...page.querySelectorAll<HTMLElement>('[aria-hidden]')];
    expect(keys.map((key) => [key.nextElementSibling?.textContent, key.style.background])).toEqual(
      PLAYERS.map((player) => [player, PLAYER_FILL[player]]),
    );
  });

  it('reads out each player’s own percent', async () => {
    const { page, close } = await mount(chart(story));
    const slider = page.querySelector('[role="slider"]');
    const press = (key: string) =>
      act(async () => slider?.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true })));
    for (let i = 0; i < 6; i++) await press('PageUp');
    const [matt, shayne] = PLAYERS.map((player) => `${Math.round(heldAt(player, 60))}%`);
    expect(matt).not.toBe(shayne);
    expect(slider?.getAttribute('aria-valuetext')).toBe(`1:00, Matt ${matt}, Shayne ${shayne}`);
    expect(page.textContent).toContain(`1:00${matt}Matt${shayne}Shayne`);
    await close();
  });
});
