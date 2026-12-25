// Games played each month, split by who won them.
import { useViewer } from '../viewer';
import { ChartFrame, Hit, Legend, YAxis } from './frame';
import type { Game } from './gameLog';
import { EmptyMonths, MonthAxis } from './MonthAxis';
import { byMonth } from './overTime';
import { shownRate } from './scales';
import { PLAYER_FILL, linear, monthName } from './theme';

const HEIGHT = 260;

export function GamesByMonth({ games }: { games: Game[] }) {
  const { home, away } = useViewer();
  const months = byMonth(games, home);
  const most = Math.max(...months.map((m) => m.games));
  return (
    <>
      <Legend items={[{ label: `${home} wins`, fill: PLAYER_FILL[home] }, { label: `${away} wins`, fill: PLAYER_FILL[away] }]} />
      <ChartFrame height={HEIGHT} label={`Games per month, split by winner. The busiest month had ${most}.`}>
        {(w) => {
          const [x0, x1, top, bottom] = [38, w - 4, 10, HEIGHT - 40];
          const step = (x1 - x0) / months.length;
          const x = (i: number) => x0 + step * (i + 0.5);
          const y = linear([0, most], [bottom, top]);
          const bar = Math.min(28, step * 0.68);
          return (
            <>
              <YAxis y={y} ticks={y.ticks(4)} x0={x0} x1={x1} format={String} base={0} />
              <EmptyMonths months={months} x={x} step={step} top={top} bottom={bottom} />
              {months.map((m, i) => {
                if (m.games === 0) return null;
                const share = shownRate(m.wins, m.games);
                return (
                  <g key={m.key}>
                    <rect x={x(i) - bar / 2} y={y(m.wins)} width={bar} height={bottom - y(m.wins)} fill={PLAYER_FILL[home]} />
                    <rect x={x(i) - bar / 2} y={y(m.games)} width={bar} height={Math.max(0, y(m.wins) - y(m.games) - 2)} rx={3} fill={PLAYER_FILL[away]} />
                    <Hit
                      x={x(i) - step / 2} y={top} width={step} height={bottom - top}
                      tip={[monthName(m.key, true), `${m.games} games`, `${home} ${m.wins}, ${away} ${m.games - m.wins}`, ...(share ? [`${home} won ${share}`] : [])]}
                    />
                  </g>
                );
              })}
              <MonthAxis months={months} x={x} step={step} y={bottom + 18} />
            </>
          );
        }}
      </ChartFrame>
    </>
  );
}
