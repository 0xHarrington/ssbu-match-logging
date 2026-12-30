// The parts every chart is made of: a measured SVG with a tooltip, text, axes,
// and a rate drawn with its range.
import {
  createContext,
  useContext,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
  type SVGProps,
} from 'react';
import type { Rate } from './stats';
import { INK, MONO, SANS, pct } from './theme';

interface Tip {
  x: number;
  y: number;
  /** The first line is the heading. */
  lines: string[];
}

const TipContext = createContext<(tip: Tip | null) => void>(() => {});

interface ChartFrameProps {
  /** Fixed, or worked out from the width. */
  height: number | ((width: number) => number);
  /** Read out in place of the drawing. */
  label: string;
  /** Scroll sideways instead of squeezing below this width. */
  minWidth?: number;
  children: (width: number) => ReactNode;
}

const TIP_WIDTH = 190;
const BREAK_LABEL_WIDTH = 100;

export function ChartFrame({ height: wanted, label, minWidth = 0, children }: ChartFrameProps) {
  const box = useRef<HTMLDivElement>(null);
  const [measured, setMeasured] = useState(0);
  const [tip, setTip] = useState<Tip | null>(null);

  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    const measure = () => setMeasured(el.clientWidth);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const width = measured === 0 ? 0 : Math.max(measured, minWidth);
  const height = typeof wanted === 'function' ? wanted(width) : wanted;
  return (
    <div ref={box} style={{ width: '100%', minWidth: 0, overflowX: width > measured ? 'auto' : 'visible' }}>
      {/* The SVG is out of flow so its width never holds a shrinking card open. */}
      <div style={{ position: 'relative', height, width: width > measured ? width : '100%' }}>
        {width > 0 && (
          <svg
            role="img"
            aria-label={label}
            width={width}
            height={height}
            viewBox={`0 0 ${width} ${height}`}
            style={{ position: 'absolute', inset: 0, display: 'block' }}
            onPointerLeave={() => setTip(null)}
          >
            <TipContext.Provider value={setTip}>{children(width)}</TipContext.Provider>
          </svg>
        )}
        {tip && <TipBox tip={tip} width={width} />}
      </div>
    </div>
  );
}

function TipBox({ tip, width }: { tip: Tip; width: number }) {
  const [heading, ...rest] = tip.lines;
  const left = Math.min(Math.max(0, tip.x - TIP_WIDTH / 2), Math.max(0, width - TIP_WIDTH));
  return (
    <div
      role="status"
      style={{
        position: 'absolute',
        left,
        top: tip.y,
        transform: `translateY(${tip.y > 70 ? 'calc(-100% - 10px)' : '14px'})`,
        width: TIP_WIDTH,
        background: '#0c0a09',
        border: `1px solid ${INK.outline}`,
        borderRadius: 8,
        padding: '7px 10px',
        fontSize: 12,
        lineHeight: 1.45,
        color: INK.text,
        fontFamily: MONO,
        pointerEvents: 'none',
        zIndex: 5,
      }}
    >
      <div style={{ color: INK.strong, fontWeight: 600 }}>{heading}</div>
      {rest.map((line) => (
        <div key={line}>{line}</div>
      ))}
    </div>
  );
}

interface HitProps {
  x: number;
  y: number;
  width: number;
  height: number;
  tip: string[];
  onClick?: () => void;
}

/** An invisible target, usually bigger than the mark it describes. */
export function Hit({ x, y, width, height, tip, onClick }: HitProps) {
  const show = useContext(TipContext);
  const open = () => show({ x: x + width / 2, y, lines: tip });
  return (
    <rect
      x={x}
      y={y}
      width={Math.max(0, width)}
      height={Math.max(0, height)}
      fill="transparent"
      onPointerEnter={open}
      onPointerDown={open}
      onClick={onClick}
      style={onClick ? { cursor: 'pointer' } : undefined}
    />
  );
}

interface TraceProps {
  x0: number;
  x1: number;
  y0: number;
  y1: number;
  count: number;
  /** What to say, and where the line is, at one of `count` evenly spaced points. */
  at: (index: number) => { x: number; y: number; tip: string[] };
}

/** Follows the pointer along a line with a crosshair. */
export function Trace({ x0, x1, y0, y1, count, at }: TraceProps) {
  const show = useContext(TipContext);
  const [index, setIndex] = useState<number | null>(null);
  const point = index === null || index >= count ? null : at(index);
  return (
    <g onPointerLeave={() => setIndex(null)}>
      {point && (
        <>
          <line x1={point.x} x2={point.x} y1={y0} y2={y1} stroke={INK.axis} strokeWidth={1} />
          <circle cx={point.x} cy={point.y} r={4.5} fill={INK.strong} stroke={INK.surface} strokeWidth={2} />
        </>
      )}
      <rect
        x={x0}
        y={y0}
        width={Math.max(0, x1 - x0)}
        height={y1 - y0}
        fill="transparent"
        style={{ touchAction: 'pan-y' }}
        onPointerMove={(e) => {
          const left = e.currentTarget.getBoundingClientRect().left;
          const share = (e.clientX - left) / Math.max(1, x1 - x0);
          const next = Math.min(count - 1, Math.max(0, Math.round(share * (count - 1))));
          const target = at(next);
          setIndex(next);
          show({ x: target.x, y: target.y, lines: target.tip });
        }}
      />
    </g>
  );
}

interface LabelProps extends Omit<SVGProps<SVGTextElement>, 'children' | 'name'> {
  children: ReactNode;
  tone?: 'text' | 'strong' | 'note' | 'onFill';
  /** Names use the display face, numbers the mono one. */
  name?: boolean;
  bold?: boolean;
}

export function Label({ children, tone = 'text', name = false, bold = false, ...rest }: LabelProps) {
  return (
    <text
      fill={INK[tone]}
      fontFamily={name || tone === 'note' ? SANS : MONO}
      fontSize={name || tone === 'note' ? 13 : 12}
      fontWeight={bold ? 700 : 400}
      {...rest}
      style={{ pointerEvents: 'none', ...rest.style }}
    >
      {children}
    </text>
  );
}

interface YAxisProps {
  y: (v: number) => number;
  ticks: number[];
  x0: number;
  x1: number;
  format?: (v: number) => string;
  /** Drawn heavier: 50% on a rate, zero on a lead. */
  base?: number;
  fontFamily?: string;
}

export function YAxis({ y, ticks, x0, x1, format = pct, base, fontFamily = MONO }: YAxisProps) {
  return (
    <g>
      {ticks.map((v) => (
        <g key={v}>
          <line x1={x0} x2={x1} y1={y(v)} y2={y(v)} stroke={v === base ? INK.axis : INK.grid} strokeWidth={v === base ? 1.5 : 1} />
          <Label x={x0 - 6} y={y(v) + 4} fontFamily={fontFamily} textAnchor="end" tone={v === base ? 'strong' : 'text'}>
            {format(v)}
          </Label>
        </g>
      ))}
    </g>
  );
}

/** A rate as a dot on a bar that spans its 95% range. */
export function RangeMark({ rate, at, cross, fill, vertical = false, clamp }: {
  rate: Rate;
  at: (v: number) => number;
  /** Position on the other axis. */
  cross: number;
  fill: string;
  vertical?: boolean;
  clamp: [number, number];
}) {
  const lo = at(Math.max(clamp[0], rate.lo));
  const hi = at(Math.min(clamp[1], rate.hi));
  const p = at(rate.rate);
  const ends = vertical ? { x1: cross, x2: cross, y1: lo, y2: hi } : { x1: lo, x2: hi, y1: cross, y2: cross };
  return (
    <g>
      <line {...ends} stroke={fill} strokeWidth={3} strokeOpacity={0.45} strokeLinecap="round" />
      <circle cx={vertical ? cross : p} cy={vertical ? p : cross} r={5.5} fill={fill} />
    </g>
  );
}

/** Dashed lines where play stopped for months. Labels sit left of their line and
 *  drop a row when the one before is in the way. */
export function BreakLines({ marks, top, bottom, labelY, step = 15 }: {
  marks: Array<{ x: number; label: string }>;
  top: number;
  bottom: number;
  labelY: number;
  /** Pixels to move a crowded label by; negative goes up. */
  step?: number;
}) {
  return (
    <g>
      {marks.map((m, i) => {
        const crowded = i > 0 && m.x - marks[i - 1].x < BREAK_LABEL_WIDTH;
        return (
          <g key={m.x}>
            <line x1={m.x} x2={m.x} y1={top} y2={bottom} stroke={INK.axis} strokeDasharray="3 3" />
            <Label tone="note" x={m.x - 5} y={labelY + (crowded ? step : 0)} textAnchor="end" stroke={INK.surface} strokeWidth={4} paintOrder="stroke">{m.label}</Label>
          </g>
        );
      })}
    </g>
  );
}

/** A short plain-words line under a chart. */
export function ChartNote({ children }: { children: ReactNode }) {
  return <div style={{ fontSize: 13, lineHeight: 1.45, color: INK.note, marginTop: 10 }}>{children}</div>;
}

/** Shown in place of a chart that has nothing to draw. */
export function ChartEmpty({ children }: { children: ReactNode }) {
  return <div style={{ fontSize: 13, color: INK.text, padding: '14px 0' }}>{children}</div>;
}

export function Legend({ items }: { items: Array<{ label: string; fill: string }> }) {
  return (
    <div style={{ display: 'flex', flexWrap: 'wrap', gap: '4px 16px', marginBottom: 10 }}>
      {items.map((item) => (
        <span key={item.label} style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 12, color: INK.strong }}>
          <span style={{ width: 10, height: 10, borderRadius: 2, background: item.fill }} />
          {item.label}
        </span>
      ))}
    </div>
  );
}
