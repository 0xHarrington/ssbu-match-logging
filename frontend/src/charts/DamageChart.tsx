// One match's damage: the figures, the two lines, and a readout of any moment.
import { useState, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react';
import { formatClock } from '../capture/replay';
import { useScreenHeight } from '../hooks/useScreenHeight';
import type { Player } from '../types';
import { READ_LIMITS, percentAt, summaryOf, type DamageStory } from './damage';
import { MARGIN, plotHeight } from './damageLayout';
import { DamageNumbers, LineKey } from './DamageNumbers';
import { DamagePlot } from './DamagePlot';
import { ChartFrame, ChartNote } from './frame';
import { INK, MONO, SANS, pct } from './theme';

interface DamageChartProps {
  story: DamageStory;
  order: readonly Player[];
  fighters: Readonly<Record<Player, string>>;
  /** What the reads leave open. Sits by the figures it qualifies. */
  notes: readonly string[];
}

function valueAt(story: DamageStory, player: Player, at: number): string {
  const line = story.lines[player];
  const percent = percentAt(line, at);
  if (percent !== null) return pct(percent);
  return line.out && at > line.end[0] ? 'out' : '–';
}

/** Always takes up its line, so nothing moves when it fills in. A fixed place
 *  keeps the numbers clear of a finger. */
function Readout({ story, order, at }: { story: DamageStory; order: readonly Player[]; at: number | null }) {
  const row = (children: ReactNode) => (
    <div style={{ display: 'flex', alignItems: 'center', gap: 8, minHeight: 20, margin: '16px 0 2px', fontFamily: SANS, fontSize: 12, color: INK.text, whiteSpace: 'nowrap' }}>
      {children}
    </div>
  );
  if (at === null) return row('Tap or point for any moment’s last read.');
  return row(
    <>
      <span style={{ fontFamily: MONO, color: INK.strong }}>{formatClock(at)}</span>
      {order.map((player) => (
        <span key={player} style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
          <LineKey player={player} />
          <span style={{ fontFamily: MONO, fontWeight: 700, color: INK.strong }}>{valueAt(story, player, at)}</span>
          {player}
        </span>
      ))}
    </>,
  );
}

const KEY_STEPS: Record<string, number> = {
  ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1, PageUp: 10, PageDown: -10, Home: -Infinity, End: Infinity,
};

/** Lies over the plot and turns a pointer, a finger or the arrow keys into a moment. */
function Scrubber({ story, order, at, onMove }: {
  story: DamageStory;
  order: readonly Player[];
  at: number | null;
  onMove: (at: number | null) => void;
}) {
  const within = (sec: number) => Math.min(story.seconds, Math.max(0, sec));
  const point = (e: PointerEvent<HTMLDivElement>) => {
    const { left, width } = e.currentTarget.getBoundingClientRect();
    onMove(within(((e.clientX - left) / Math.max(1, width)) * story.seconds));
  };
  const step = (e: KeyboardEvent) => {
    const by = KEY_STEPS[e.key];
    if (by === undefined) return;
    e.preventDefault();
    onMove(within((at ?? 0) + by));
  };
  const moment = at ?? 0;
  return (
    <div
      role="slider"
      tabIndex={0}
      aria-label="Moment in the match"
      aria-valuemin={0}
      aria-valuemax={Math.round(story.seconds)}
      aria-valuenow={Math.round(moment)}
      aria-valuetext={[formatClock(moment), ...order.map((p) => `${p} ${valueAt(story, p, moment)}`)].join(', ')}
      onPointerDown={point}
      onPointerMove={point}
      // A tap leaves the moment showing after the finger lifts.
      onPointerLeave={(e) => e.pointerType !== 'touch' && onMove(null)}
      onFocus={() => at === null && onMove(0)}
      onBlur={() => onMove(null)}
      onKeyDown={step}
      style={{ position: 'absolute', left: MARGIN.left, right: MARGIN.right, top: 0, bottom: 0, touchAction: 'pan-y', cursor: 'crosshair' }}
    />
  );
}

export function DamageChart({ story, order, fighters, notes }: DamageChartProps) {
  const [at, setAt] = useState<number | null>(null);
  const screen = useScreenHeight();
  const heightAt = (width: number) => plotHeight(width, screen);
  return (
    <div>
      <DamageNumbers story={story} order={order} fighters={fighters} />
      {notes.map((note) => (
        <div key={note} style={{ marginTop: 12, fontSize: 13, lineHeight: 1.45, color: INK.strong }}>{note}</div>
      ))}
      <Readout story={story} order={order} at={at} />
      <div style={{ position: 'relative' }}>
        <ChartFrame height={heightAt} label={summaryOf(story, order)}>
          {(width) => <DamagePlot story={story} order={order} width={width} height={heightAt(width)} at={at} />}
        </ChartFrame>
        <Scrubber story={story} order={order} at={at} onMove={setAt} />
      </div>
      <ChartNote>{READ_LIMITS}</ChartNote>
    </div>
  );
}
