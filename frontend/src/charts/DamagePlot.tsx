// The drawing itself: two stepped lines on one percent axis.
import { formatClock } from '../capture/replay';
import type { Player } from '../types';
import { percentAt, type DamageStory } from './damage';
import { CROSS, MARGIN, damagePlot, plotHeight } from './damageLayout';
import { Label, YAxis } from './frame';
import { INK, PLAYER_FILL } from './theme';

interface DamagePlotProps {
  story: DamageStory;
  order: readonly Player[];
  width: number;
  /** The moment pointed at, in seconds. */
  at: number | null;
}

/** A last knockout: the reads stop here, with no return to zero. */
function Cross({ x, y, fill }: { x: number; y: number; fill: string }) {
  const d = `M${x - CROSS} ${y - CROSS}l${2 * CROSS} ${2 * CROSS}m0 ${-2 * CROSS}l${-2 * CROSS} ${2 * CROSS}`;
  return (
    <g data-mark="out" fill="none" strokeLinecap="round">
      <path d={d} stroke={INK.surface} strokeWidth={6.5} />
      <path d={d} stroke={fill} strokeWidth={2.5} />
    </g>
  );
}

export function DamagePlot({ story, order, width, at }: DamagePlotProps) {
  const { x, y, percentTicks, timeTicks, paths, labels } = damagePlot(story, width);
  const height = plotHeight(width);
  const bottom = height - MARGIN.bottom;
  // Whoever reads first is drawn last, on top.
  const backToFront = [...order].reverse();
  return (
    <>
      <YAxis y={y} ticks={[...percentTicks]} x0={MARGIN.left} x1={width - MARGIN.right} base={0} />
      {timeTicks.map((sec) => (
        <Label key={sec} x={x(sec)} y={height - 6} textAnchor="middle">{formatClock(sec)}</Label>
      ))}
      {at !== null && <line x1={x(at)} x2={x(at)} y1={MARGIN.top} y2={bottom} stroke={INK.axis} strokeWidth={1} />}
      {backToFront.map((player) => (
        <path
          key={player}
          data-mark="line"
          d={`M${paths[player].map(([px, py]) => `${px.toFixed(1)} ${py.toFixed(1)}`).join('L')}`}
          fill="none" stroke={PLAYER_FILL[player]} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round"
        />
      ))}
      {backToFront.map((player) => {
        const { out, end } = story.lines[player];
        return out && <Cross key={player} x={x(end[0])} y={y(end[1])} fill={PLAYER_FILL[player]} />;
      })}
      {labels.map(({ text, cx, cy }) => (
        <Label key={`${cx} ${cy}`} tone="strong" bold x={cx} y={cy + 4} textAnchor="middle" stroke={INK.surface} strokeWidth={4} strokeLinejoin="round" paintOrder="stroke">
          {text}
        </Label>
      ))}
      {at !== null && backToFront.map((player) => {
        const percent = percentAt(story.lines[player], at);
        return percent !== null && (
          <circle key={player} data-mark="moment" cx={x(at)} cy={y(percent)} r={4.5} fill={PLAYER_FILL[player]} stroke={INK.surface} strokeWidth={2} />
        );
      })}
    </>
  );
}
