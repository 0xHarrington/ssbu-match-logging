// The damage read in each match, one dot a match, on each player's own meter.
import type { StatsWidth } from '../hooks/useStatsWidth';
import type { Player } from '../types';
import { ChartFrame } from './frame';
import { INK, PLAYER_FILL } from './theme';
import { dotsLayout, type DotsLayout } from './timelineLayout';
import { Card, Say, Small, StatName, Texts } from './timelineParts';
import { dotsSpoken } from './timelineSpoken';
import type { DamagePerMatch, MatchSummary } from './timelineStats';
import type { StatWords } from './timelineWords';

function Row({ row: { player, y, radius, dots, line }, lines }: { row: DotsLayout['rows'][number]; lines: readonly number[] }) {
  const average = { x1: line.x, x2: line.x, y1: line.top, y2: line.bottom, strokeLinecap: 'round' } as const;
  return (
    <g>
      {lines.map((x) => <line key={x} x1={x} x2={x} y1={line.top} y2={line.bottom} stroke={INK.grid} />)}
      <rect x={0} y={y + 12} width={14} height={3} rx={1.5} fill={PLAYER_FILL[player]} />
      {dots.map((dot, i) => <circle key={i} data-mark="dot" cx={dot.x} cy={dot.y} r={radius} fill={PLAYER_FILL[player]} fillOpacity={0.8} />)}
      {/* Thin, so that a dot it crosses still shows on both sides. */}
      <line {...average} stroke={INK.onFill} strokeWidth={3.5} />
      <line {...average} stroke={INK.strong} strokeWidth={2} />
    </g>
  );
}

interface DamageDotsProps {
  stat: DamagePerMatch;
  words: StatWords;
  matches: readonly MatchSummary[];
  order: readonly Player[];
  room: StatsWidth;
}

export function DamageDots({ stat, words, matches, order, room: { phone, two } }: DamageDotsProps) {
  const whole = matches.filter((match) => match.whole);
  const layoutAt = (width: number) => dotsLayout(whole, stat.onMeter, order, width);
  return (
    <Card phone={phone}>
      <div style={{ display: 'grid', gridTemplateColumns: two ? 'minmax(0, 310px) minmax(0, 1fr)' : 'minmax(0, 1fr)', gap: two ? 44 : 16 }}>
        <div>
          <StatName>{words.name}</StatName>
          {words.count && <Small>{words.count}</Small>}
          {words.notes.map((note, i) => <Say key={note} strong={i > 0} style={{ marginTop: i === 0 ? 14 : 6 }}>{note}</Say>)}
        </div>
        <ChartFrame height={(width) => layoutAt(width).height} label={dotsSpoken(whole, stat.onMeter, order)}>
          {(width) => {
            const { lines, rows, texts } = layoutAt(width);
            return (
              <>
                {rows.map((row) => <Row key={row.player} row={row} lines={lines} />)}
                <Texts texts={texts} />
              </>
            );
          }}
        </ChartFrame>
      </div>
    </Card>
  );
}
