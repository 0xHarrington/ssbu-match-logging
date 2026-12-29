// @vitest-environment happy-dom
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
    <MatchRow match={match} onEdit={() => undefined} charts={ids && { ids: new Set(ids), open: () => undefined }} />,
  );

describe('MatchRow', () => {
  it('offers the damage chart only for a match that has one', () => {
    expect(row([match.match_id])).toContain('aria-label="Damage chart"');
    expect(row(['another'])).not.toContain('Damage chart');
    expect(row([])).not.toContain('Damage chart');
    expect(row()).not.toContain('Damage chart');
  });

  // Heights at real widths are measured in a browser; these are the rules behind them.
  describe('with a chart button', () => {
    const page = document.createElement('div');
    page.innerHTML = row([match.match_id]);
    const saying = (text: string) =>
      [...page.querySelectorAll<HTMLElement>('span')].filter((span) => span.textContent === text).pop() as HTMLElement;

    it('keeps each name on one line and breaks only before "vs"', () => {
      for (const name of ['Captain Falcon', 'Snake']) {
        expect(saying(name).style.whiteSpace).toBe('nowrap');
        expect(saying(name).style.textOverflow).toBe('ellipsis');
      }
      const second = saying('Snake').parentElement as HTMLElement;
      expect(second.textContent).toBe('vsSnake');
      expect(second.style.flexWrap).toBe('');
      expect(second.parentElement?.style.flexWrap).toBe('wrap');
      expect(second.parentElement?.children).toHaveLength(2);
    });

    it('cuts the stage short before the time', () => {
      expect(saying('Hollow Bastion').style.textOverflow).toBe('ellipsis');
      const time = saying(' · 21:53');
      expect(time.style.flex).toBe('0 0 auto');
      expect(time.style.whiteSpace).toBe('pre');
    });
  });

  it('leaves a row without a chart as it was', () => {
    const page = document.createElement('div');
    page.innerHTML = row([]);
    const [fighters, place] = [...(page.firstElementChild?.children[1].children ?? [])] as HTMLElement[];
    expect([...fighters.children].map((child) => child.textContent)).toEqual(['Captain Falcon', 'vs', 'Snake']);
    expect(fighters.style.flexWrap).toBe('nowrap');
    expect(place.children).toHaveLength(0);
    expect(place.textContent).toBe('Hollow Bastion · 21:53');
  });
});
