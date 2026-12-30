// The drawing itself: two stepped lines on one percent axis, a cross on every
// lost stock, and the cursor with its time on top.
import { useId } from 'react';
import { formatClock } from '../capture/replay';
import type { Player } from '../types';
import { percentAt, type DamageStory } from './damage';
import { CLOCK, CROSS, DOT, FIGURES, MARGIN, clockWidth, damagePlot, labelParts, plotHeight, type LineEnd, type PlacedLabel } from './damageLayout';
import { Label, YAxis } from './frame';
import { INK, PLAYER_FILL, SANS } from './theme';

interface DamagePlotProps {
  story: DamageStory;
  order: readonly Player[];
  width: number;
  height?: number;
  /** The moment pointed at, in seconds. */
  at: number | null;
}

/** Keeps a mark or number clear of the lines and the stage behind them. */
const HALO = INK.onFill;

const figures = {
  fontFamily: SANS,
  fontSize: FIGURES.size,
  fontWeight: 700,
  style: { fontVariantNumeric: 'tabular-nums' },
} as const;

const d = (path: ReadonlyArray<readonly [number, number]>) =>
  `M${path.map(([x, y]) => `${x.toFixed(1)} ${y.toFixed(1)}`).join('L')}`;

/** A cross where a stock was lost, a dot where a line was still in. */
function End({ end: { at: [x, y], lost }, fill }: { end: LineEnd; fill: string }) {
  if (!lost) return <circle data-mark="in" data-x={x} data-y={y} cx={x} cy={y} r={4.5} fill={fill} stroke={HALO} strokeWidth={2} />;
  const cross = `M${x - CROSS} ${y - CROSS}l${2 * CROSS} ${2 * CROSS}m0 ${-2 * CROSS}l${-2 * CROSS} ${2 * CROSS}`;
  return (
    <g data-mark="lost" data-x={x} data-y={y} fill="none" strokeLinecap="round">
      <path d={cross} stroke={HALO} strokeWidth={5.5} />
      <path d={cross} stroke={fill} strokeWidth={2.5} />
    </g>
  );
}

function PlotLabel({ label }: { label: PlacedLabel }) {
  const { dot, text } = labelParts(label);
  return (
    <g data-mark="label">
      <Label tone="strong" {...figures} x={text} y={label.cy + 4.5} stroke={HALO} strokeWidth={4} strokeLinejoin="round" paintOrder="stroke">
        {label.text}
      </Label>
      {dot !== null && <circle cx={dot} cy={label.cy} r={DOT.radius + DOT.ring} fill={HALO} />}
      {dot !== null && <circle data-mark="owner" cx={dot} cy={label.cy} r={DOT.radius} fill={PLAYER_FILL[label.player]} />}
    </g>
  );
}

/** The time, sat on top of the cursor. */
function Clock({ x, sec }: { x: number; sec: number }) {
  const text = formatClock(sec);
  const width = clockWidth(text);
  return (
    <g data-mark="clock">
      <rect x={x - width / 2} y={0} width={width} height={CLOCK.height} rx={6} fill={INK.strong} />
      <Label tone="onFill" {...figures} x={x} y={CLOCK.height / 2 + 4.5} textAnchor="middle">{text}</Label>
    </g>
  );
}

export function DamagePlot({ story, order, width, height = plotHeight(width), at }: DamagePlotProps) {
  const wash = useId();
  const { x, y, percentTicks, timeTicks, paths, ends, labels } = damagePlot(story, width, height);
  const bottom = height - MARGIN.bottom;
  // Whoever reads first is drawn last, on top.
  const backToFront = [...order].reverse();
  return (
    <>
      <defs>
        {order.map((player) => (
          <linearGradient key={player} id={`${wash}${player}`} gradientUnits="userSpaceOnUse" x1={0} x2={0} y1={MARGIN.top} y2={bottom}>
            <stop offset={0} stopColor={PLAYER_FILL[player]} stopOpacity={0.24} />
            <stop offset={1} stopColor={PLAYER_FILL[player]} stopOpacity={0.03} />
          </linearGradient>
        ))}
      </defs>
      <YAxis y={y} ticks={[...percentTicks]} x0={MARGIN.left} x1={width - MARGIN.right} fontFamily={SANS} />
      {timeTicks.map((sec) => (
        <Label key={sec} x={x(sec)} y={height - 6} fontFamily={SANS} textAnchor="middle">{formatClock(sec)}</Label>
      ))}
      {backToFront.map((player) => (
        <path
          key={player}
          data-mark="wash"
          d={paths[player].map((path) => `${d([...path, [path[path.length - 1][0], bottom], [path[0][0], bottom]])}Z`).join('')}
          fill={`url(#${wash}${player})`}
        />
      ))}
      {backToFront.map((player) => (
        <g key={player} fill="none" stroke={PLAYER_FILL[player]} strokeLinejoin="round" strokeLinecap="round">
          <path data-mark="drop" d={ends[player].slice(0, -1).map(({ at: [px, py] }) => d([[px, py], [px, bottom]])).join('')} strokeOpacity={0.35} strokeWidth={1.5} />
          <path data-mark="line" d={paths[player].map(d).join('')} stroke={PLAYER_FILL[player]} strokeWidth={2.25} />
        </g>
      ))}
      {at !== null && <line data-mark="cursor" x1={x(at)} x2={x(at)} y1={CLOCK.height} y2={bottom} stroke={INK.text} strokeWidth={1} />}
      {backToFront.map((player) => ends[player].map((end, i) => <End key={`${player}${i}`} end={end} fill={PLAYER_FILL[player]} />))}
      {/* Always in the same order, and two can land on the same spot. */}
      {labels.map((label, i) => <PlotLabel key={i} label={label} />)}
      {at !== null && backToFront.map((player) => {
        const percent = percentAt(story.lines[player], at);
        return percent !== null && (
          <circle key={player} data-mark="moment" cx={x(at)} cy={y(percent)} r={5} fill={PLAYER_FILL[player]} stroke={HALO} strokeWidth={2} />
        );
      })}
      {at !== null && <Clock x={x(at)} sec={at} />}
    </>
  );
}
