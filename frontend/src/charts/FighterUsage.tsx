// How much one player has used one fighter: by session, and as a monthly share.
import type { Player } from '../types';
import { ChartFrame, ChartNote, Hit, Label, YAxis } from './frame';
import { clock, type Game } from './gameLog';
import { EmptyMonths, MonthAxis } from './MonthAxis';
import { monthlyShare, sessionUsage } from './overTime';
import { thinLabels } from './scales';
import { INK, PLAYER_FILL, dayName, linear, monthName, pct } from './theme';

interface Props {
  games: Game[];
  player: Player;
  fighter: string;
}

const HEIGHT = 230;

export function UsageBySession({ games, player, fighter }: Props) {
  const rows = sessionUsage(games, player, fighter).map((r) => ({ ...r, date: clock(r.t).toISOString().slice(0, 10) }));
  const most = Math.max(1, ...rows.map((r) => r.games));
  return (
    <>
      <ChartFrame height={HEIGHT} label={`Games ${player} played on ${fighter} in each of ${rows.length} sessions.`}>
        {(w) => {
          const [x0, x1, top, bottom] = [34, w - 4, 10, HEIGHT - 26];
          const step = (x1 - x0) / rows.length;
          const x = (i: number) => x0 + step * (i + 0.5);
          const y = linear([0, most], [bottom, top]);
          const bar = Math.max(1.5, Math.min(18, step * 0.65));
          const labels = thinLabels(
            rows.flatMap((r, i) => (i === 0 || r.date.slice(0, 7) !== rows[i - 1].date.slice(0, 7) ? [{ x: x(i), key: r.date.slice(0, 7) }] : [])),
            58,
            w,
          );
          return (
            <>
              <YAxis y={y} ticks={y.ticks(4)} x0={x0} x1={x1} format={String} base={0} />
              {rows.map((r, i) => (
                <rect key={r.session} x={x(i) - bar / 2} y={y(r.games)} width={bar} height={bottom - y(r.games)} fill={INK.axis} />
              ))}
              <path
                d={`M${rows.map((r, i) => `${x(i).toFixed(1)} ${y(r.average).toFixed(1)}`).join('L')}`}
                fill="none" stroke={PLAYER_FILL[player]} strokeWidth={2.5} strokeLinejoin="round"
              />
              {labels.map((l, i) => (
                <Label key={l.key} x={l.x} y={HEIGHT - 8} textAnchor={i === 0 ? 'start' : 'middle'}>
                  {monthName(l.key, i === 0 || l.key.slice(0, 4) !== labels[i - 1].key.slice(0, 4))}
                </Label>
              ))}
              {rows.map((r, i) => (
                <Hit
                  key={r.session} x={x(i) - step / 2} y={top} width={step} height={bottom - top}
                  tip={[dayName(r.date), `${r.games} game${r.games === 1 ? '' : 's'}`, `5-session average ${r.average.toFixed(1)}`]}
                />
              ))}
            </>
          );
        }}
      </ChartFrame>
      <ChartNote>Bars are sessions; the line is a 5-session average. Longer sessions make taller bars.</ChartNote>
    </>
  );
}

export function UsageShare({ games, player, fighter }: Props) {
  const months = monthlyShare(games, player, fighter);
  const most = Math.max(5, ...months.map((m) => m.share ?? 0));
  return (
    <>
      <ChartFrame height={HEIGHT} label={`Share of ${player}'s games played on ${fighter}, by month.`}>
        {(w) => {
          const [x0, x1, top, bottom] = [38, w - 4, 18, HEIGHT - 40];
          const step = (x1 - x0) / months.length;
          const x = (i: number) => x0 + step * (i + 0.5);
          const y = linear([0, most], [bottom, top]);
          const bar = Math.min(28, step * 0.68);
          const last = months.length - 1;
          return (
            <>
              <YAxis y={y} ticks={y.ticks(4)} x0={x0} x1={x1} base={0} />
              <EmptyMonths months={months} x={x} step={step} top={top} bottom={bottom} />
              {months.map((m, i) =>
                m.share === null ? null : (
                  <g key={m.key}>
                    <rect x={x(i) - bar / 2} y={y(m.share)} width={bar} height={bottom - y(m.share)} rx={2} fill={PLAYER_FILL[player]} />
                    {(i === 0 || i === last) && (
                      <Label tone="strong" bold x={x(i)} y={y(m.share) - 5} textAnchor="middle">{pct(m.share)}</Label>
                    )}
                    <Hit
                      x={x(i) - step / 2} y={top} width={step} height={bottom - top}
                      tip={[monthName(m.key, true), `${pct(m.share)} of ${player}’s ${m.games} games`]}
                    />
                  </g>
                ),
              )}
              <MonthAxis months={months} x={x} step={step} y={bottom + 18} />
            </>
          );
        }}
      </ChartFrame>
      <ChartNote>How often {player} picked {fighter}, whatever the number of games that month.</ChartNote>
    </>
  );
}
