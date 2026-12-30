import { describe, expect, it } from 'vitest';
import { matches, percents } from './fixtures/dec23';
import { many, mattWins, statsOf } from './fixtures/madeUpNights';
import { touches, type Box } from './damageLayout';
import {
  columnsLayout, dotsLayout, halvesLayout, marksLayout, matchupGroups, pairsLayout, pairsScale, runsOf, sharesLayout, textBox,
  type PlacedText,
} from './timelineLayout';
import { timelineStats, type MatchSummary, type StockStat } from './timelineStats';

const night = timelineStats(percents, matches);
const ORDER = ['Matt', 'Shayne'] as const;
const stockStat = (name: 'lastRead' | 'stockLength'): StockStat => {
  const stat = night[name];
  if (!stat.enough) throw new Error('Needs more stocks');
  return stat;
};

/** Windows, and the room a chart has inside a card on each: 258 of 320 px at
 *  the least, as measured on the page. */
const WIDTHS = [320, 390, 844, 1440].flatMap((window) => [window - 66, window]);

function expectClear(boxes: readonly Box[], width: number, height: number): void {
  for (const [i, box] of boxes.entries()) {
    expect(box.left).toBeGreaterThanOrEqual(0);
    expect(box.right).toBeLessThanOrEqual(width);
    expect(box.top).toBeGreaterThanOrEqual(0);
    expect(box.bottom).toBeLessThanOrEqual(height);
    expect(boxes.slice(i + 1).filter((other) => touches(box, other))).toEqual([]);
  }
}
const boxesOf = (texts: readonly PlacedText[]) => texts.map(textBox);

describe('textBox', () => {
  it('sits where the anchor says', () => {
    const at = (anchor: PlacedText['anchor']) => textBox({ text: '3:00', x: 100, y: 50, size: 12, anchor });
    expect(at('start').left).toBe(100);
    expect(at('end').right).toBe(100);
    expect((at('middle').left + at('middle').right) / 2).toBeCloseTo(100);
    expect(at('start').top).toBeLessThan(50);
    expect(at('start').bottom).toBeGreaterThan(50);
  });
});

describe('the columns, one for each match', () => {
  const layoutAt = (width: number, rows: readonly MatchSummary[] = night.matches) => columnsLayout(rows, ORDER, width, { plot: 250, axis: true });

  it.each(WIDTHS)('keep every label and icon clear at %i px', (width) => {
    const { texts, strips, height } = layoutAt(width);
    expect(texts.map(({ text }) => text)).toEqual(expect.arrayContaining(['0:00', '3:00', '9:53pm', '11:50pm', 'Matt’s fighter']));
    const icons = strips.flatMap(({ runs }) => runs.flatMap(({ icon }) => (icon ? [icon] : [])))
      .map(({ x, y, size }): Box => ({ left: x, right: x + size, top: y, bottom: y + size }));
    expectClear([...boxesOf(texts), ...icons], width, height);
  });

  it.each(WIDTHS)('give every run of a fighter an icon of a size to see at %i px', (width) => {
    for (const { runs } of layoutAt(width).strips) {
      for (const { icon } of runs) expect(icon?.size).toBeGreaterThanOrEqual(13);
    }
  });

  it('are as tall as the matches were long, in the colour of who was ahead', () => {
    const { columns } = layoutAt(1000);
    expect(columns).toHaveLength(38);
    const [first] = columns;
    const { from, to } = night.matches[0].lead!.spans[1];
    expect(first.parts.map(({ ahead }) => ahead)).toEqual(['level', 'Shayne', 'level', 'Shayne', 'level']);
    const whole = first.parts.reduce((sum, part) => sum + part.height, 0);
    expect(first.parts[1].height / whole).toBeCloseTo((to - from) / 126.9, 1);
    expect(first.outline).toBeNull();
    expect(Math.max(...columns.flatMap(({ parts }) => parts.map(({ y, height }) => y + height)))).toBeLessThanOrEqual(260);
  });

  it('are an outline where the match was not seen whole', () => {
    const { columns } = layoutAt(1000);
    const outlined = columns.flatMap(({ outline }, i) => (outline ? [i] : []));
    expect(outlined).toEqual([3, 37]);
    expect(columns[3].parts).toEqual([]);
  });

  it('stay narrow in a short session, with one time when there is no room for two', () => {
    const { matches: few } = statsOf(many(4, (i) => mattWins(i)));
    const layout = layoutAt(1000, few);
    expect(Math.max(...layout.columns.map(({ width }) => width))).toBeLessThan(60);
    expectClear(boxesOf(layout.texts), 1000, layout.height);
    const alone = layoutAt(1000, few.slice(0, 1));
    expect(alone.texts.filter(({ text }) => text.endsWith('pm'))).toHaveLength(1);
    expect(layoutAt(300, []).columns).toEqual([]);
  });

  it('can stand alone, without axis, strips or times', () => {
    const { texts, strips, columns, height } = columnsLayout(night.matches, ORDER, 300, { plot: 64, axis: false });
    expect([texts, strips, columns.length]).toEqual([[], [], 38]);
    expect(height).toBeLessThan(80);
  });
});

describe('runsOf', () => {
  it('joins the matches a fighter played in a row', () => {
    expect(runsOf(night.matches, 'Matt').map(({ name, from, to }) => [name, from, to])).toEqual([
      ['Captain Falcon', 0, 24], ['Jigglypuff', 25, 27], ['Captain Falcon', 28, 36], ['Ganondorf', 37, 37],
    ]);
  });
});

describe('the matchup rows', () => {
  const stat = stockStat('lastRead');
  const groups = matchupGroups(stat.rows, night.matches);

  it('are grouped by matchup, in the order they were played', () => {
    expect(groups.map(({ fighters, rows }) => [fighters.Shayne, rows.Matt?.stocks, rows.Shayne?.stocks])).toEqual([
      ['Snake', 39, 34], ['Donkey Kong', 30, 27], ['Zero Suit Samus', undefined, 20],
    ]);
    // Matt's rows alone would put the last first.
    const [snake, kong, samus] = groups;
    const mixed = [samus.rows.Shayne!, kong.rows.Matt!, snake.rows.Shayne!];
    expect(matchupGroups(mixed, night.matches).map(({ fighters }) => fighters.Shayne)).toEqual(['Snake', 'Donkey Kong', 'Zero Suit Samus']);
  });

  it.each(['lastRead', 'stockLength'] as const)('fit their scale: %s', (name) => {
    const { rows } = stockStat(name);
    const { domain, ticks } = pairsScale(rows);
    expect(domain[0]).toBeLessThan(Math.min(...rows.map(({ lo }) => lo)));
    expect(domain[1]).toBeGreaterThan(Math.max(...rows.map(({ hi }) => hi)));
    expect(ticks).toEqual(name === 'lastRead' ? [50, 100, 150] : [20, 40, 60]);
  });

  it.each(WIDTHS)('keep their labels clear and their marks in the plot at %i px', (width) => {
    const { texts, marks, height } = pairsLayout(groups, ORDER, width, pairsScale(stat.rows), '%');
    expectClear(boxesOf(texts), width, height);
    expect(marks).toHaveLength(5);
    for (const { x, y, y0, y1 } of marks) {
      expect(x).toBeGreaterThan(42);
      expect(x).toBeLessThan(width);
      expect([y0 < y, y < y1, y0 >= 0, y1 <= height]).toEqual([true, true, true, true]);
    }
  });
});

describe('the middle halves', () => {
  it.each(WIDTHS)('keep their labels clear at %i px', (width) => {
    for (const [name, unit] of [['lastRead', '%'], ['stockLength', 's']] as const) {
      const { texts, bars, height } = halvesLayout(stockStat(name).players, ORDER, width, unit);
      expect(texts.length).toBeGreaterThanOrEqual(3);
      expectClear(boxesOf(texts), width, height);
      for (const { x, width: long, median } of bars) {
        expect(median).toBeGreaterThan(x);
        expect(median).toBeLessThan(x + long);
        expect(x + long).toBeLessThanOrEqual(width);
      }
    }
  });
});

describe('the dots, one for each match', () => {
  const damage = night.damagePerMatch;
  if (!damage.enough) throw new Error('Needs more matches');
  const whole = night.matches.filter((match) => match.whole);

  it.each(WIDTHS)('never overlap, and keep the labels clear, at %i px', (width) => {
    const { rows, texts, height } = dotsLayout(whole, damage.onMeter, ORDER, width);
    expectClear(boxesOf(texts), width, height);
    for (const { dots, radius, line } of rows) {
      expect(dots).toHaveLength(36);
      expect(radius).toBeGreaterThanOrEqual(3.5);
      for (const [i, a] of dots.entries()) {
        expect(a.x - radius).toBeGreaterThanOrEqual(0);
        expect(a.x + radius).toBeLessThanOrEqual(width);
        for (const text of texts) {
          const box = textBox(text);
          const clear = a.x + radius <= box.left || a.x - radius >= box.right || a.y + radius <= box.top || a.y - radius >= box.bottom;
          expect(clear).toBe(true);
        }
        for (const b of dots.slice(i + 1)) expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeGreaterThanOrEqual(2 * radius);
      }
      expect(line.top).toBeLessThan(Math.min(...dots.map(({ y }) => y)));
    }
  });

  it.each(WIDTHS)('run no line of the scale through a label at %i px', (width) => {
    const { lines, rows, texts } = dotsLayout(whole, damage.onMeter, ORDER, width);
    for (const x of lines) {
      for (const { line } of rows) {
        const drawn: Box = { left: x, right: x + 1, top: line.top, bottom: line.bottom };
        expect(texts.filter((text) => touches(textBox(text), drawn))).toEqual([]);
      }
    }
  });

  it('put both rows on one scale, with a line at each average that says so', () => {
    const { rows, texts, x } = dotsLayout(whole, damage.onMeter, ORDER, 600);
    expect(rows.map(({ player, line }) => [player, line.x])).toEqual([['Matt', x(323)], ['Shayne', x(327.1)]]);
    expect(texts.filter(({ text }) => text === 'Average')).toHaveLength(2);
    expect(texts.map(({ text }) => text)).toEqual(expect.arrayContaining(['On Matt’s meter', 'On Shayne’s meter', '323.0', '327.1', '100', '500']));
  });
});

describe('the strips', () => {
  it.each(WIDTHS)('fit one mark for each match and both times at %i px', (width) => {
    const { marks, texts, height } = marksLayout(night.matches, width);
    expect(marks).toHaveLength(38);
    expectClear(marks.map(({ x, width: wide }) => ({ left: x, right: x + wide, top: 0, bottom: 1 })), width, height);
    expect(texts.map(({ text }) => text)).toEqual(['9:53pm', '11:50pm']);
    expectClear(boxesOf(texts), width, height);
  });

  it('share a bar out by its parts', () => {
    const parts = sharesLayout([13.3, 62.1, 24.6], 400);
    expect(parts[0].x).toBe(0);
    expect(parts[2].x + parts[2].width).toBeCloseTo(400);
    expect(parts[1].x).toBeGreaterThan(parts[0].x + parts[0].width);
    expect(sharesLayout([0, 100, 0], 400).map(({ width }) => width)).toEqual([0, 400, 0]);
  });
});

