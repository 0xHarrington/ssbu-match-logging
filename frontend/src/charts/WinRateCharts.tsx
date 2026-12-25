// Win rate over time, two ways: a rolling 100 games, and month by month.
import { useId } from 'react';
import type { Player } from '../types';
import { BreakLines, ChartEmpty, ChartFrame, ChartNote, Hit, Label, RangeMark, Trace, YAxis } from './frame';
import { opponentOf, type Game } from './gameLog';
import { MonthAxis, EmptyMonths } from './MonthAxis';
import { hasEnough } from './minGames';
import { ROLLING_WINDOW, breaks, byMonth, monthStarts, rollingRate } from './overTime';
import { rateDomain, rateTicks, thinLabels } from './scales';
import { outsideRange, rateFor } from './stats';
import { INK, PLAYER_FILL, linear, monthName, pct } from './theme';

interface Props {
  games: Game[];
  player: Player;
  /** Phone cards: shorter, with fewer marks. */
  compact?: boolean;
}

const line = (points: Array<[number, number]>) =>
  `M${points.map(([x, y]) => `${x.toFixed(1)} ${y.toFixed(1)}`).join('L')}`;

export function RollingWinRate({ games, player, compact = false }: Props) {
  const id = useId().replace(/:/g, '');
  const points = rollingRate(games, player);
  if (points.length < 2) {
    return <ChartEmpty>Needs more than {ROLLING_WINDOW} games.</ChartEmpty>;
  }

  const height = compact ? 165 : 240;
  const rates = points.map((p) => p.rate);
  const high = points[rates.indexOf(Math.max(...rates))];
  const low = points[rates.indexOf(Math.min(...rates))];
  const end = points[points.length - 1];
  const domain = rateDomain([], [50, high.rate, low.rate], 4);
  const pauses = breaks(games).filter((b) => b.n > points[0].n);
  const above = PLAYER_FILL[player];
  const below = PLAYER_FILL[opponentOf(player)];

  return (
    <ChartFrame
      height={height}
      label={`${player}'s win rate over the last ${ROLLING_WINDOW} games, now ${pct(end.rate)}. High ${pct(high.rate)}, low ${pct(low.rate)}.`}
    >
      {(w) => {
        const [x0, x1, top, bottom] = [38, w - 44, 34, height - 26];
        const x = linear([points[0].n, end.n], [x0, x1]);
        const y = linear(domain, [bottom, top]);
        // Split at long breaks, so the line never runs across one.
        const starts = [points[0].n, ...pauses.map((b) => b.n), Infinity];
        const parts = starts
          .slice(0, -1)
          .map((from, i) => points.filter((p) => p.n >= from && p.n < starts[i + 1]))
          .filter((part) => part.length > 1)
          .map((part) => part.map((p): [number, number] => [x(p.n), y(p.rate)]));
        const months = thinLabels(
          monthStarts(games).filter((m) => m.n >= points[0].n).map((m) => ({ ...m, x: x(m.n) })),
          64,
          w,
        );
        const mark = (p: { n: number; rate: number }, dy: number) => (
          <g>
            <circle cx={x(p.n)} cy={y(p.rate)} r={4} fill={INK.note} />
            <Label tone="note" x={Math.min(x1 - 20, Math.max(x0 + 20, x(p.n)))} y={y(p.rate) + dy} textAnchor="middle">
              {pct(p.rate)}
            </Label>
          </g>
        );
        return (
          <>
            <defs>
              <clipPath id={`${id}a`}><rect x={0} y={0} width={w} height={y(50)} /></clipPath>
              <clipPath id={`${id}b`}><rect x={0} y={y(50)} width={w} height={height} /></clipPath>
            </defs>
            <YAxis y={y} ticks={rateTicks(domain)} x0={x0} x1={x1} base={50} />
            {parts.map((part) => {
              const area = `${line(part)}L${part[part.length - 1][0]} ${y(50)}L${part[0][0]} ${y(50)}Z`;
              return (
                <g key={part[0][0]}>
                  <path d={area} fill={above} fillOpacity={0.13} clipPath={`url(#${id}a)`} />
                  <path d={area} fill={below} fillOpacity={0.35} clipPath={`url(#${id}b)`} />
                  <path d={line(part)} fill="none" stroke={above} strokeWidth={2} strokeLinejoin="round" />
                </g>
              );
            })}
            <BreakLines marks={pauses.map((b) => ({ x: x(b.n), label: b.label }))} top={top - 24} bottom={bottom} labelY={top - 21} />
            {!compact && mark(high, -9)}
            {!compact && mark(low, 18)}
            <circle cx={x1} cy={y(end.rate)} r={4.5} fill={above} />
            <Label tone="strong" bold x={x1 + 8} y={y(end.rate) + 4}>{pct(end.rate)}</Label>
            {months.map((m, i) => (
              <Label key={m.key} x={m.x} y={height - 8} textAnchor={i === 0 ? 'start' : 'middle'}>
                {monthName(m.key, i === 0 || m.key.slice(0, 4) !== months[i - 1].key.slice(0, 4))}
              </Label>
            ))}
            <Trace
              x0={x0} x1={x1} y0={top} y1={bottom} count={points.length}
              at={(i) => ({
                x: x(points[i].n),
                y: y(points[i].rate),
                tip: [`${pct(points[i].rate)} for ${player}`, `Games ${(points[i].n - ROLLING_WINDOW + 1).toLocaleString('en-US')}–${points[i].n.toLocaleString('en-US')}`],
              })}
            />
          </>
        );
      }}
    </ChartFrame>
  );
}

export function MonthlyWinRate({ games, player, compact = false }: Props) {
  const months = byMonth(games, player);
  const shown = months.filter((m) => hasEnough(m.games));
  if (shown.length < 2) return <ChartEmpty>Needs two months with 25 games.</ChartEmpty>;

  const height = compact ? 170 : 250;
  const average = rateFor(games, player);
  const domain = rateDomain(shown, [50, average.rate]);
  const fill = PLAYER_FILL[player];
  const apart = outsideRange(months, average.rate);
  const names = apart.map((m) => monthName(m.key, true));

  return (
    <>
      <ChartFrame height={height} label={`${player}'s win rate by month against an average of ${average.rate.toFixed(1)}%.`}>
        {(w) => {
          const [x0, x1, top, bottom] = [38, w - 4, 12, height - 40];
          const step = (x1 - x0) / months.length;
          const x = (i: number) => x0 + step * (i + 0.5);
          const y = linear(domain, [bottom, top]);
          return (
            <>
              <YAxis y={y} ticks={rateTicks(domain)} x0={x0} x1={x1} base={50} />
              <EmptyMonths months={months} x={x} step={step} top={top} bottom={bottom} />
              <line x1={x0} x2={x1} y1={y(average.rate)} y2={y(average.rate)} stroke={INK.note} strokeWidth={1.5} strokeDasharray="4 4" />
              {months.map((m, i) =>
                hasEnough(m.games) ? (
                  <g key={m.key}>
                    <RangeMark rate={m} at={y} cross={x(i)} fill={fill} vertical clamp={domain} />
                    <Hit
                      x={x(i) - step / 2} y={top} width={step} height={bottom - top}
                      tip={[monthName(m.key, true), `${pct(m.rate)} of ${m.games} games`, `Range ${pct(m.lo)}–${pct(m.hi)}`]}
                    />
                  </g>
                ) : null,
              )}
              <MonthAxis months={months} x={x} step={step} y={bottom + 18} />
            </>
          );
        }}
      </ChartFrame>
      {!compact && (
        <ChartNote>
          Dashed line: the {average.rate.toFixed(1)}% average. Bars show the 95% range.{' '}
          {apart.length === 0
            ? 'Every month’s range includes the average.'
            : `Clearly off the average: ${names.join(', ')}.`}
        </ChartNote>
      )}
    </>
  );
}
