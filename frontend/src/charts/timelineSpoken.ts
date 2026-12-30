// The damage stats' charts in words, for a screen reader, and the labels that
// the charts and these words share.
import { formatClock } from '../capture/replay';
import { clockTime } from '../session/format';
import type { Player } from '../types';
import { runsOf, type Ahead, type MatchupGroup, type Unit } from './timelineLayout';
import type { MatchSummary, StockSpread } from './timelineStats';
import { calledName, filmedMatches, one } from './timelineWords';

type Order = readonly Player[];

export const matchupName = ({ Matt, Shayne }: Readonly<Record<Player, string>>): string => `${calledName(Matt)} v ${calledName(Shayne)}`;

const whyOutlined = ({ endSeen }: MatchSummary): string => (endSeen ? 'Result not certain' : 'End not seen');

/** The key to the dashed columns, or null when there are none. */
export function outlineLabel(matches: readonly MatchSummary[]): string | null {
  const reasons = new Set(matches.filter(({ whole }) => !whole).map(whyOutlined));
  if (reasons.size === 0) return null;
  // A match whose end wasn't seen has no certain result either.
  return reasons.size === 1 ? [...reasons][0] : 'Result not certain';
}

/** `matches` are the ones drawn, of the `filmed` ones. */
export function columnsSpoken(matches: readonly MatchSummary[], order: Order, filmed = matches.length): string {
  if (matches.length === 0) return 'No matches.';
  const [first, last] = [matches[0], matches[matches.length - 1]].map(({ datetime }) => clockTime(datetime));
  const each = matches.map((match, i) => {
    const { lead, seconds } = match;
    const length = formatClock(lead ? lead.spans[lead.spans.length - 1].to : seconds);
    const story = lead ? lead.spans.map(({ ahead }) => ahead ?? 'level').join(', ') : whyOutlined(match).toLowerCase();
    return `match ${i + 1}, ${length}: ${story}`;
  });
  const fighters = order.map((player) => {
    const runs = runsOf(matches, player).map(({ name, from, to }) => `${name} in ${from === to ? from + 1 : `${from + 1} to ${to + 1}`}`);
    return `${player}’s fighter: ${runs.join(', ')}.`;
  });
  const drawn = matches.length < filmed ? `${matches.length} of the ` : '';
  const count = `${drawn}${filmedMatches(filmed)} in order, ${first} to ${last}.`;
  return [count, `Who was ahead on stocks, from start to end: ${each.join('; ')}.`, ...fighters].join(' ');
}

/** "86.8% to 144.3%", "33.4 to 71.5 s" */
export const halfText = ({ q1, q3 }: StockSpread, unit: Unit): string =>
  unit === '%' ? `${one(q1)}% to ${one(q3)}%` : `${one(q1)} to ${one(q3)} s`;

const withUnit = (value: number, unit: Unit): string => `${one(value)}${unit === '%' ? '%' : ' s'}`;

export const halvesSpoken = (players: Readonly<Record<Player, StockSpread>>, order: Order, unit: Unit): string =>
  order.map((player) => `${player}’s stocks: median ${withUnit(players[player].median, unit)}, middle half ${halfText(players[player], unit)}.`).join(' ');

export function pairsSpoken(groups: readonly MatchupGroup[], order: Order, unit: Unit): string {
  const each = groups.map(({ fighters, rows }) => {
    const medians = order.flatMap((player) => {
      const row = rows[player];
      return row ? [`${player}’s ${withUnit(row.median, unit)}, ${one(row.lo)} to ${one(row.hi)}`] : [];
    });
    return `${matchupName(fighters)}: ${medians.join('; ')}.`;
  });
  return ['Median and range by matchup.', ...each].join(' ');
}

export function dotsSpoken(matches: readonly MatchSummary[], averages: Readonly<Record<Player, number>>, order: Order): string {
  const each = order.map((player) => {
    const values = matches.map(({ damage }) => damage[player]);
    return `On ${player}’s meter: average ${one(averages[player])}, from ${one(Math.min(...values))} to ${one(Math.max(...values))}.`;
  });
  return [`One dot for each of ${matches.length} matches.`, ...each].join(' ');
}

/** What each match's mark says. Null for a match without one. */
export const marksSpoken = (marks: ReadonlyArray<string | null>): string =>
  `Match by match: ${marks.flatMap((mark, i) => (mark === null ? [] : [`${i + 1} ${mark}`])).join(', ')}.`;

export const sharesSpoken = (percent: Readonly<Record<Ahead, number>>, [home, away]: Order): string =>
  `${home} ${one(percent[home])}%, level ${one(percent.level)}%, ${away} ${one(percent[away])}%.`;
