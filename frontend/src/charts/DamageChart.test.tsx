import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { LinkedPercents } from '../types';
import { damageStory } from './damage';
import { DamageChart } from './DamageChart';
import { DamageNumbers } from './DamageNumbers';
import { DamagePlot } from './DamagePlot';
import fixture from './fixtures/timelines.json';

const { finished, bothOut } = fixture as unknown as Record<'finished' | 'bothOut', LinkedPercents['timeline']>;
const storyOf = (timeline: LinkedPercents['timeline'], mattSide: 'left' | 'right' = 'right') =>
  damageStory({ matchId: 'm', mattSide, sidesSure: true, timeline });
const FIGHTERS = { Matt: 'Captain Falcon', Shayne: 'Snake' };

const textOf = (markup: string) => markup.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
const numbers = (story: ReturnType<typeof storyOf>) =>
  textOf(renderToStaticMarkup(<DamageNumbers story={story} order={['Matt', 'Shayne']} fighters={FIGHTERS} />));
const plot = (story: ReturnType<typeof storyOf>, at: number | null = null) =>
  renderToStaticMarkup(<svg><DamagePlot story={story} order={['Matt', 'Shayne']} width={600} at={at} /></svg>);
const count = (markup: string, what: string) => markup.split(what).length - 1;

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
  // A third of the reads before a knockout miss the hit that took the stock, so
  // none of them may be called the percent of the knockout.
  it('never calls a last read the percent a stock was lost at', () => {
    for (const story of [storyOf(finished), storyOf(bothOut, 'left'), storyOf({ ...finished, interrupted: true })]) {
      const chart = renderToStaticMarkup(
        <DamageChart story={story} order={['Matt', 'Shayne']} fighters={FIGHTERS} notes={[]} />,
      );
      expect(chart).not.toMatch(/lost at|out at|KO at|knocked out|knockout percent|ended on/i);
      expect(chart).toContain('the last read is a floor');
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
