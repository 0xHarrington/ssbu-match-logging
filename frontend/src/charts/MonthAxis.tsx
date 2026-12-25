// A calendar axis that keeps the months without a game.
import { Label } from './frame';
import { emptyRuns } from './overTime';
import { INK, monthName } from './theme';

const LABEL_WIDTH = 34;

export function MonthAxis({ months, x, step, y }: {
  months: Array<{ key: string }>;
  x: (i: number) => number;
  step: number;
  y: number;
}) {
  const every = Math.max(1, Math.ceil(LABEL_WIDTH / step));
  return (
    <g>
      {months.map((m, i) => (
        <g key={m.key}>
          {i % every === 0 && <Label x={x(i)} y={y} textAnchor="middle">{monthName(m.key)}</Label>}
          {(i === 0 || m.key.endsWith('-01')) && (
            <Label x={x(i)} y={y + 15} textAnchor="middle">{m.key.slice(0, 4)}</Label>
          )}
        </g>
      ))}
    </g>
  );
}

/** Shades stretches of two or more empty months, and names them if they fit. */
export function EmptyMonths({ months, x, step, top, bottom }: {
  months: Array<{ key: string; games: number }>;
  x: (i: number) => number;
  step: number;
  top: number;
  bottom: number;
}) {
  return (
    <g>
      {emptyRuns(months).filter((run) => run.to > run.from).map((run) => {
        const left = x(run.from) - step / 2;
        const width = step * (run.to - run.from + 1);
        const middle = left + width / 2;
        return (
          <g key={run.from}>
            <rect x={left} y={top} width={width} height={bottom - top} rx={4} fill={INK.note} fillOpacity={0.08} />
            {width > 66 && (
              <>
                <Label tone="note" x={middle} y={top + 20} textAnchor="middle">no games</Label>
                <Label tone="note" x={middle} y={top + 37} textAnchor="middle">
                  {monthName(months[run.from].key)}–{monthName(months[run.to].key)}
                </Label>
              </>
            )}
          </g>
        );
      })}
    </g>
  );
}
