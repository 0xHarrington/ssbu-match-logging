// One match's damage: the two lines, and both players at any moment of it.
import { useState, type KeyboardEvent, type PointerEvent } from 'react';
import { formatClock } from '../capture/replay';
import { useMediaQuery } from '../hooks/useMediaQuery';
import { useScreenHeight } from '../hooks/useScreenHeight';
import type { Player } from '../types';
import { READ_LIMITS, percentAt, summaryOf, type DamageStory } from './damage';
import { MARGIN, plotHeight } from './damageLayout';
import { DamagePanels } from './DamagePanels';
import { DamagePlot } from './DamagePlot';
import { ChartFrame } from './frame';
import { INK, SANS, pct } from './theme';

interface DamageChartProps {
  story: DamageStory;
  order: readonly Player[];
  fighters: Readonly<Record<Player, string>>;
  /** What the reads leave open. Sits above the plot it qualifies. */
  notes: readonly string[];
}

function valueAt(story: DamageStory, player: Player, at: number): string {
  const line = story.lines[player];
  const percent = percentAt(line, at);
  if (percent !== null) return pct(percent);
  return line.out && at > line.end[0] ? 'out' : '–';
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

/** Narrower or lower than this and the panels under the plot shrink. */
const SMALL = '(max-width: 519px), (max-height: 519px)';

export function DamageChart({ story, order, fighters, notes }: DamageChartProps) {
  const [at, setAt] = useState<number | null>(null);
  const screen = useScreenHeight();
  const compact = useMediaQuery(SMALL);
  const heightAt = (width: number) => plotHeight(width, screen);
  return (
    <div style={{ fontFamily: SANS }}>
      {notes.map((note) => (
        <div key={note} style={{ marginBottom: 12, fontSize: 13, lineHeight: 1.45, color: INK.strong }}>{note}</div>
      ))}
      <div style={{ position: 'relative' }}>
        <ChartFrame height={heightAt} label={summaryOf(story, order)}>
          {(width) => <DamagePlot story={story} order={order} width={width} height={heightAt(width)} at={at} />}
        </ChartFrame>
        <Scrubber story={story} order={order} at={at} onMove={setAt} />
      </div>
      <DamagePanels story={story} order={order} fighters={fighters} at={at} compact={compact} />
      <div style={{ marginTop: 14, fontSize: 12, lineHeight: 1.5, color: INK.text }}>{READ_LIMITS}</div>
    </div>
  );
}
