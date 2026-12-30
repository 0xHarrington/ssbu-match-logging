// Who was ahead on stocks, match by match: one column for each match that counts.
import { getCharacterIconUrl } from '../components/CharacterDisplay';
import type { Player } from '../types';
import { ChartFrame, Hit } from './frame';
import { INK, LEVEL_FILL, PLAYER_FILL } from './theme';
import { STRIP_HEIGHT, columnsLayout, type Ahead, type ColumnsLayout } from './timelineLayout';
import { Texts, Who } from './timelineParts';
import { columnsSpoken, outlineLabel } from './timelineSpoken';
import type { MatchSummary } from './timelineStats';

const FILL: Readonly<Record<Ahead, string>> = { ...PLAYER_FILL, level: LEVEL_FILL };
const OUTLINE = { fill: 'none', stroke: INK.text, strokeWidth: 1.25, strokeDasharray: '3 3' } as const;

function Columns({ columns }: Pick<ColumnsLayout, 'columns'>) {
  return columns.map(({ x, width, parts, outline }, i) => (
    <g key={i} data-mark="column">
      {outline && <rect x={x + 0.75} y={outline.y} width={Math.max(1, width - 1.5)} height={outline.height} rx={2} {...OUTLINE} />}
      {parts.map(({ y, height, ahead }) => (
        <rect key={y} x={x} y={y} width={width} height={height} rx={Math.min(2.5, width / 4)} fill={FILL[ahead]} />
      ))}
    </g>
  ));
}

function Strips({ strips }: Pick<ColumnsLayout, 'strips'>) {
  return strips.map(({ player, y, runs }) => (
    <g key={player}>
      {runs.map(({ name, from, to, x, width, icon }) => (
        <g key={from}>
          <rect data-mark="strip" x={x} y={y} width={width} height={STRIP_HEIGHT} rx={Math.min(4, width / 3)} fill={INK.line} fillOpacity={0.9} />
          {icon && <image data-mark="fighter" href={getCharacterIconUrl(name)} x={icon.x} y={icon.y} width={icon.size} height={icon.size} />}
          <Hit x={x} y={y} width={width} height={STRIP_HEIGHT} tip={[name, from === to ? `Match ${from + 1}` : `Matches ${from + 1}–${to + 1}`]} />
        </g>
      ))}
    </g>
  ));
}

interface MatchColumnsProps {
  matches: readonly MatchSummary[];
  /** How many matches were filmed, those not drawn included. */
  filmed: number;
  /** Who reads first. */
  order: readonly Player[];
  /** The height of the columns, in pixels. */
  plot: number;
  /** Also the times, and the fighters played. */
  axis?: boolean;
}

export function MatchColumns({ matches, filmed, order, plot, axis = true }: MatchColumnsProps) {
  const layoutAt = (width: number) => columnsLayout(matches, order, width, { plot, axis });
  return (
    <ChartFrame height={(width) => layoutAt(width).height} label={columnsSpoken(matches, order, filmed)}>
      {(width) => {
        const { x0, x1, lines, columns, strips, texts } = layoutAt(width);
        return (
          <>
            {lines.map((y) => <line key={y} x1={x0} x2={x1} y1={y} y2={y} stroke={INK.grid} />)}
            <Columns columns={columns} />
            <Strips strips={strips} />
            <Texts texts={texts} />
          </>
        );
      }}
    </ChartFrame>
  );
}

export function ColumnsKey({ matches, order }: Pick<MatchColumnsProps, 'matches' | 'order'>) {
  const outlined = outlineLabel(matches);
  return (
    <div style={{ display: 'flex', flexWrap: 'wrap', gap: '4px 18px', margin: '8px 0 14px' }}>
      {order.map((player) => <Who key={player} fill={PLAYER_FILL[player]} size={13}>{player} ahead</Who>)}
      <Who fill={LEVEL_FILL} size={13}>Level</Who>
      {outlined && (
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 7, fontSize: 13, fontWeight: 600, color: INK.strong }}>
          <svg width={10} height={14} aria-hidden><rect x={0.75} y={0.75} width={8.5} height={12.5} rx={2} {...OUTLINE} strokeDasharray="3 2.5" /></svg>
          {outlined}
        </span>
      )}
    </div>
  );
}
