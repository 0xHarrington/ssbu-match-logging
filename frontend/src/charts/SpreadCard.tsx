// One stat counted in lost stocks: each player's median and middle half, then
// the matchups with enough stocks, in the order they were played.
import type { Player } from '../types';
import type { StatsWidth } from '../hooks/useStatsWidth';
import { ChartFrame } from './frame';
import { INK, PLAYER_FILL, shortName } from './theme';
import { PAIRS_ACROSS, PAIRS_LEFT, halvesLayout, matchupGroups, pairsLayout, pairsScale, type MatchupGroup, type PairsScale, type Unit } from './timelineLayout';
import { Big, Card, Fighter, Say, Small, StatName, Texts, Who } from './timelineParts';
import { halfText, halvesSpoken, matchupName, pairsSpoken } from './timelineSpoken';
import type { MatchSummary, MatchupRow, StockStat } from './timelineStats';
import { calledName, one, type StatWords } from './timelineWords';

type Order = readonly [Player, Player];

const figure = (value: number, unit: Unit) => ({ value: one(value), unit: unit === '%' ? '%' : ' s', hot: unit === '%' });

/** Both middle halves on one scale, with a line at each median. */
function Halves({ stat, order, unit }: { stat: StockStat; order: Order; unit: Unit }) {
  return (
    <ChartFrame height={(width) => halvesLayout(stat.players, order, width, unit).height} label={halvesSpoken(stat.players, order, unit)}>
      {(width) => {
        const { lines, bars, texts } = halvesLayout(stat.players, order, width, unit);
        return (
          <>
            {lines.map((x) => <line key={x} x1={x} x2={x} y1={0} y2={58} stroke={INK.grid} />)}
            {bars.map(({ player, x, width: long, median, y }) => (
              <g key={player}>
                <rect x={x} y={y - 8} width={long} height={16} rx={5} fill={PLAYER_FILL[player]} fillOpacity={0.36} />
                <line x1={median} x2={median} y1={y - 11} y2={y + 11} stroke={PLAYER_FILL[player]} strokeWidth={4} strokeLinecap="round" />
              </g>
            ))}
            <Texts texts={texts} />
          </>
        );
      }}
    </ChartFrame>
  );
}

interface LineProps {
  groups: readonly MatchupGroup[];
  order: Order;
  unit: Unit;
  /** Matchups there is room for, so that every line has the same columns. */
  across: number;
  room: StatsWidth;
}

function PairsChart({ groups, order, unit, across, scale }: Omit<LineProps, 'room'> & { scale: PairsScale }) {
  const layoutAt = (width: number) => pairsLayout(groups, order, width, scale, unit, across);
  return (
    <ChartFrame height={(width) => layoutAt(width).height} label={pairsSpoken(groups, order, unit)}>
      {(width) => {
        const { height, x0, lines, dividers, marks, texts } = layoutAt(width);
        return (
          <>
            {lines.map((y) => <line key={y} x1={x0} x2={width} y1={y} y2={y} stroke={INK.grid} />)}
            {dividers.map((x) => <line key={x} x1={x} x2={x} y1={6} y2={height - 8} stroke={INK.line} />)}
            {marks.map(({ player, x, y, y0, y1 }) => (
              <g key={`${player} ${x}`}>
                <line x1={x} x2={x} y1={y0} y2={y1} stroke={PLAYER_FILL[player]} strokeOpacity={0.5} strokeWidth={4} strokeLinecap="round" />
                <circle cx={x} cy={y} r={7} fill={PLAYER_FILL[player]} stroke={INK.surface} strokeWidth={2} />
              </g>
            ))}
            <Texts texts={texts} />
          </>
        );
      }}
    </ChartFrame>
  );
}

function RowFigures({ row: { player, median, lo, hi, stocks, matches }, unit, room: { phone, tiny } }: { row: MatchupRow; unit: Unit; room: StatsWidth }) {
  return (
    <>
      <Who fill={PLAYER_FILL[player]} size={12}>{player}’s</Who>
      <div style={{ margin: '5px 0 4px' }}><Big {...figure(median, unit)} size={phone ? 'clamp(17px, 5.3vw, 21px)' : 26} /></div>
      <div style={{ whiteSpace: 'nowrap' }}><Small strong size={tiny ? 11 : 12.5}>{one(lo)} to {one(hi)}</Small></div>
      <Small>{stocks} stocks<br />{matches} matches</Small>
    </>
  );
}

/** Names longer than this don't fit under a phone's columns. */
const LONG_NAME = 11;

/** "Falcon v Snake", over two lines on a phone. */
function Matchup({ fighters, faces, room: { phone, tiny } }: { fighters: MatchupGroup['fighters']; faces: readonly Player[]; room: StatsWidth }) {
  const fit = (name: string) => (tiny || (phone && name.length > LONG_NAME) ? shortName(name) : calledName(name));
  return (
    <span aria-label={matchupName(fighters)} style={{ display: 'flex', flexDirection: phone ? 'column' : 'row', alignItems: 'center', textAlign: 'center', gap: phone ? 3 : 7, fontSize: phone ? 12.5 : 14, lineHeight: 1.2, fontWeight: 600, color: INK.strong }}>
      <span style={{ display: 'flex', gap: 3 }}>{faces.map((player) => <Fighter key={player} name={fighters[player]} size={24} />)}</span>
      <span>{fit(fighters.Matt)} v {phone && <br />}{fit(fighters.Shayne)}</span>
    </span>
  );
}

function PairsLine({ groups, order, unit, across, room, faces, scale }: LineProps & { faces: readonly Player[]; scale: PairsScale }) {
  const { phone, tiny } = room;
  // On a phone each player has a line, so that a player's figures line up.
  const inner = phone
    ? { gridTemplateColumns: 'minmax(0, 1fr)', gridTemplateRows: 'repeat(2, minmax(112px, auto))', gap: 12 }
    : { gridTemplateColumns: 'repeat(2, minmax(0, 1fr))' };
  return (
    <div>
      <PairsChart groups={groups} order={order} unit={unit} across={across} scale={scale} />
      <div style={{ display: 'grid', gridTemplateColumns: `repeat(${across}, minmax(0, 1fr))`, marginLeft: tiny ? 0 : PAIRS_LEFT, marginTop: 8 }}>
        {groups.map(({ fighters, rows }) => (
          <div key={matchupName(fighters)} style={{ minWidth: 0, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 10 }}>
            <Matchup fighters={fighters} faces={faces} room={room} />
            <div style={{ width: '100%', display: 'grid', ...inner }}>
              {order.map((player) => {
                const row = rows[player];
                return <div key={player} style={{ minWidth: 0, justifySelf: 'center' }}>{row && <RowFigures row={row} unit={unit} room={room} />}</div>;
              })}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

/** Whose fighter tells the matchups apart: Shayne's when Matt's never changed. */
function facesOf(groups: readonly MatchupGroup[]): Player[] {
  const varies = (player: Player) => new Set(groups.map(({ fighters }) => fighters[player])).size > 1;
  const faces = (['Matt', 'Shayne'] as const).filter(varies);
  return faces.length > 0 ? faces : ['Matt', 'Shayne'];
}

function Pairs({ stat, matches, order, unit, room }: { stat: StockStat; matches: readonly MatchSummary[]; order: Order; unit: Unit; room: StatsWidth }) {
  const groups = matchupGroups(stat.rows, matches);
  const scale = pairsScale(stat.rows);
  const across = Math.min(PAIRS_ACROSS, groups.length);
  const lines = Array.from({ length: Math.ceil(groups.length / across) }, (_, i) => groups.slice(i * across, (i + 1) * across));
  return (
    <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gap: 26 }}>
      {lines.map((line) => (
        <PairsLine key={matchupName(line[0].fighters)} groups={line} order={order} unit={unit} across={across} room={room} faces={facesOf(groups)} scale={scale} />
      ))}
    </div>
  );
}

interface SpreadCardProps {
  stat: StockStat;
  words: StatWords;
  matches: readonly MatchSummary[];
  order: Order;
  unit: Unit;
  room: StatsWidth;
}

function Totals({ stat, words, order, unit, room: { phone, tiny } }: Omit<SpreadCardProps, 'matches'>) {
  return (
    <div>
      <StatName>{words.name}</StatName>
      {words.count && <Small>{words.count}</Small>}
      <div style={{ display: 'flex', gap: phone ? 14 : 28, margin: '16px 0' }}>
        {order.map((player) => {
          const spread = stat.players[player];
          return (
            <div key={player} style={{ flex: 1, minWidth: 0 }}>
              <Who fill={PLAYER_FILL[player]} size={tiny ? 12.5 : 14}>{player}’s stocks</Who>
              <div style={{ margin: '9px 0 8px' }}><Big {...figure(spread.median, unit)} size={tiny ? 34 : 40} /></div>
              <Small>Median of {spread.stocks} lost</Small>
              <Small>Middle half</Small>
              <Small strong>{halfText(spread, unit)}</Small>
            </div>
          );
        })}
      </div>
      <Halves stat={stat} order={order} unit={unit} />
      {words.notes.map((note, i) => <Say key={note} strong={i > 0} style={{ marginTop: i === 0 ? 14 : 6 }}>{note}</Say>)}
    </div>
  );
}

export function SpreadCard({ matches, ...rest }: SpreadCardProps) {
  const { stat, words, order, unit, room } = rest;
  const beside = room.beside && stat.rows.length > 0;
  return (
    <Card phone={room.phone}>
      <div style={{ display: 'grid', gridTemplateColumns: beside ? 'minmax(0, 310px) minmax(0, 1fr)' : 'minmax(0, 1fr)', gap: beside ? 44 : 22 }}>
        <Totals {...rest} />
        {stat.rows.length > 0 && (
          <div style={{ minWidth: 0 }}>
            <Pairs stat={stat} matches={matches} order={order} unit={unit} room={room} />
            {words.underRows.map((text, i) => <Say key={text} strong={i > 0} style={i === 0 ? { marginTop: 16, fontSize: 13 } : { marginTop: 6 }}>{text}</Say>)}
          </div>
        )}
      </div>
    </Card>
  );
}
