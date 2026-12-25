// When you play and how it goes: a day-by-time grid, and hour by hour.
import type { Player } from '../types';
import { ChartEmpty, ChartFrame, ChartNote, Hit, Label, RangeMark, YAxis } from './frame';
import { opponentOf, type Game } from './gameLog';
import { MIN_GAMES, hasEnough } from './minGames';
import { rateDomain, rateTicks } from './scales';
import { byDayAndTime, byHour, outsideRange, rateFor } from './stats';
import { INK, PLAYER_FILL, diverging, hourName, linear, pct } from './theme';

interface Props {
  games: Game[];
  player: Player;
}

const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const NEEDS = `Needs a time slot with ${MIN_GAMES} games.`;
/** Points off average at which a cell reaches full colour. */
const REACH = 14;

export function DayTimeGrid({ games, player }: Props) {
  const { bins, cells, outside } = byDayAndTime(games, player);
  if (bins.length === 0) return <ChartEmpty>{NEEDS}</ChartEmpty>;
  const average = rateFor(games, player).rate;
  const rowHeight = 30;
  const height = 24 + DAYS.length * rowHeight;
  return (
    <>
      <ChartFrame height={height} minWidth={32 + bins.length * 37} label={`${player}'s win rate by night and time, against an average of ${average.toFixed(1)}%.`}>
        {(w) => {
          const x0 = w < 420 ? 32 : 44;
          const step = (w - x0) / bins.length;
          return (
            <>
              {bins.map((b, i) => (
                <Label key={b.label} x={x0 + step * (i + 0.5)} y={14} textAnchor="middle" fontSize={step < 44 ? 10 : step < 52 ? 11 : 12}>{b.label}</Label>
              ))}
              {DAYS.map((d, i) => (
                <Label key={d} x={0} y={24 + i * rowHeight + 19}>{d}</Label>
              ))}
              {cells.map((c) => {
                const [x, y] = [x0 + c.bin * step + 1, 24 + c.day * rowHeight + 1];
                const [cw, ch] = [step - 2, rowHeight - 2];
                const enough = hasEnough(c.games);
                const off = c.rate - average;
                return (
                  <g key={`${c.day}-${c.bin}`}>
                    <rect
                      x={x} y={y} width={cw} height={ch} rx={4}
                      fill={enough ? diverging(off, REACH, PLAYER_FILL[player], PLAYER_FILL[opponentOf(player)]) : 'none'}
                      stroke={enough ? 'none' : INK.outline}
                    />
                    <Label
                      x={x + cw / 2} y={y + 18} textAnchor="middle" bold={enough}
                      tone={!enough ? 'text' : Math.abs(off) > REACH * 0.55 ? 'onFill' : 'strong'}
                    >
                      {enough ? pct(c.rate) : `${c.games}g`}
                    </Label>
                    <Hit
                      x={x} y={y} width={cw} height={ch}
                      tip={[`${DAYS[c.day]} night, ${bins[c.bin].label}`, `${c.games} game${c.games === 1 ? '' : 's'}`, ...(enough ? [`${pct(c.rate)}, range ${pct(c.lo)}–${pct(c.hi)}`] : [`Under ${MIN_GAMES}, so no win rate`])]}
                    />
                  </g>
                );
              })}
            </>
          );
        }}
      </ChartFrame>
      <ChartNote>
        Colour is distance from {player}’s {average.toFixed(1)}% average. Games after midnight count as the same night.
        Outlined slots have under {MIN_GAMES} games.
        {outside > 0 && ` ${outside} game${outside === 1 ? '' : 's'} at quieter hours not shown.`}
      </ChartNote>
    </>
  );
}

export function HourlyRates({ games, player }: Props) {
  const hours = byHour(games, player);
  if (hours.length === 0) return <ChartEmpty>{NEEDS}</ChartEmpty>;
  const average = rateFor(games, player).rate;
  const shown = hours.filter((h) => hasEnough(h.games));
  const domain = rateDomain(shown, [50, average]);
  const most = Math.max(...hours.map((h) => h.games));
  const apart = outsideRange(hours, average);
  return (
    <>
      <ChartFrame height={262} label={`Games and ${player}'s win rate by hour, against an average of ${average.toFixed(1)}%.`}>
        {(w) => {
          const [x0, x1] = [38, w - 4];
          const step = (x1 - x0) / hours.length;
          const x = (i: number) => x0 + step * (i + 0.5);
          const count = linear([0, most], [94, 22]);
          const y = linear(domain, [236, 132]);
          const bar = Math.min(24, step * 0.68);
          const every = Math.ceil(38 / step);
          return (
            <>
              <Label tone="strong" x={0} y={12}>games</Label>
              <YAxis y={count} ticks={count.ticks(2)} x0={x0} x1={x1} format={String} base={0} />
              <Label tone="strong" x={0} y={120}>win rate</Label>
              <YAxis y={y} ticks={rateTicks(domain)} x0={x0} x1={x1} base={50} />
              <line x1={x0} x2={x1} y1={y(average)} y2={y(average)} stroke={INK.note} strokeWidth={1.5} strokeDasharray="4 4" />
              {hours.map((h, i) => (
                <g key={h.hour}>
                  <rect x={x(i) - bar / 2} y={count(h.games)} width={bar} height={94 - count(h.games)} rx={2} fill={INK.neutral} />
                  {hasEnough(h.games) && <RangeMark rate={h} at={y} cross={x(i)} fill={PLAYER_FILL[player]} vertical clamp={domain} />}
                  {i % every === 0 && <Label x={x(i)} y={258} textAnchor="middle">{hourName(h.hour)}</Label>}
                  <Hit
                    x={x(i) - step / 2} y={16} width={step} height={224}
                    tip={[`${hourName(h.hour)} hour`, `${h.games} games`, ...(hasEnough(h.games) ? [`${pct(h.rate)}, range ${pct(h.lo)}–${pct(h.hi)}`] : [])]}
                  />
                </g>
              ))}
            </>
          );
        }}
      </ChartFrame>
      <ChartNote>
        {apart.length === 0
          ? `Every hour’s range includes the ${average.toFixed(1)}% average (dashed), so no hour is clearly better or worse.`
          : `Dashed line: the ${average.toFixed(1)}% average. Clearly off it: ${apart.map((h) => hourName(h.hour)).join(', ')}.`}
      </ChartNote>
    </>
  );
}
