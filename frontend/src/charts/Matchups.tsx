// The matchup grid, and how games end.
import { useViewer } from '../viewer';
import { getCharacterIconUrl } from '../components/CharacterDisplay';
import { ChartEmpty, ChartFrame, ChartNote, Hit, Label } from './frame';
import type { Game } from './gameLog';
import { MIN_GAMES, hasEnough } from './minGames';
import { matchupGrid, stockEndings, type Endings } from './stats';
import { INK, PLAYER_FILL, diverging, linear, mix, pct, shortName } from './theme';

/** Points off even at which a cell reaches full colour. */
const REACH = 22;

export function MatchupGrid({ games }: { games: Game[] }) {
  const { home, away } = useViewer();
  const { rows, columns, cells } = matchupGrid(games, home, away);
  if (rows.length === 0 || columns.length === 0) {
    return <ChartEmpty>Needs a fighter with {MIN_GAMES} games on each side.</ChartEmpty>;
  }
  const [side, top, rowHeight] = [84, 48, 42];
  return (
    <>
      <ChartFrame
        height={top + rows.length * rowHeight}
        minWidth={side + columns.length * 56}
        label={`${home}'s win rate for each pairing of fighters.`}
      >
        {(w) => {
          const step = (w - side) / columns.length;
          return (
            <>
              {columns.map((name, j) => (
                <g key={name}>
                  <image href={getCharacterIconUrl(name)} x={side + step * (j + 0.5) - 11} y={2} width={22} height={22} />
                  <Label name tone="strong" fontSize={12} x={side + step * (j + 0.5)} y={40} textAnchor="middle">{shortName(name)}</Label>
                </g>
              ))}
              {rows.map((name, i) => (
                <g key={name}>
                  <image href={getCharacterIconUrl(name)} x={0} y={top + i * rowHeight + 10} width={22} height={22} />
                  <Label name tone="strong" fontSize={12} x={26} y={top + i * rowHeight + 25}>{shortName(name)}</Label>
                </g>
              ))}
              {rows.flatMap((row, i) =>
                columns.map((column, j) => {
                  const cell = cells.find((c) => c.row === row && c.column === column);
                  const [x, y, cw, ch] = [side + j * step + 1, top + i * rowHeight + 1, step - 2, rowHeight - 2];
                  const middle = x + cw / 2;
                  if (!cell) return <rect key={`${row}-${column}`} x={x} y={y} width={cw} height={ch} rx={5} fill="none" stroke={INK.empty} />;
                  const enough = hasEnough(cell.games);
                  const off = cell.rate - 50;
                  const dark = enough && Math.abs(off) > REACH * 0.5;
                  return (
                    <g key={`${row}-${column}`}>
                      <rect
                        x={x} y={y} width={cw} height={ch} rx={5}
                        fill={enough ? diverging(off, REACH, PLAYER_FILL[home], PLAYER_FILL[away]) : 'none'}
                        stroke={enough ? 'none' : INK.outline}
                      />
                      {enough ? (
                        <>
                          <Label tone={dark ? 'onFill' : 'strong'} bold fontSize={14} x={middle} y={y + 18} textAnchor="middle">{pct(cell.rate)}</Label>
                          <Label tone={dark ? 'onFill' : 'strong'} fontSize={11} x={middle} y={y + 33} textAnchor="middle">{cell.games}g</Label>
                        </>
                      ) : (
                        <Label x={middle} y={y + 25} textAnchor="middle">{cell.games}g</Label>
                      )}
                      <Hit
                        x={x} y={y} width={cw} height={ch}
                        tip={[`${row} vs ${column}`, `${home} ${cell.wins}, ${away} ${cell.games - cell.wins}`, ...(enough ? [`${pct(cell.rate)}, range ${pct(cell.lo)}–${pct(cell.hi)}`] : [`Under ${MIN_GAMES}, so no win rate`])]}
                      />
                    </g>
                  );
                }),
              )}
            </>
          );
        }}
      </ChartFrame>
      <ChartNote>
        Rows are {home}’s fighters, columns are {away}’s, each with {MIN_GAMES}+ games. Numbers are {home}’s win rate.
        Outlined pairings have under {MIN_GAMES} games, so only the count is shown.
      </ChartNote>
    </>
  );
}

export function StockEndings({ games }: { games: Game[] }) {
  const { home, away } = useViewer();
  const { all, matchups } = stockEndings(games, home, away);
  if (all.games === 0) return <ChartEmpty>No games have stocks logged.</ChartEmpty>;
  const fade = (fill: string, t: number) => mix(fill, INK.surface, t);
  const fills = [0, 0.35, 0.62].map((t) => fade(PLAYER_FILL[away], t)).concat([0.62, 0.35, 0].map((t) => fade(PLAYER_FILL[home], t)));
  const rows: Array<Endings & { label: string }> = [
    { ...all, label: all.name },
    ...matchups.map((m) => ({ ...m, label: `${shortName(m.fighter)} v ${shortName(m.against)}` })),
  ];
  const share = (r: Endings, from: number, to: number) => (100 * r.counts.slice(from, to).reduce((a, b) => a + b, 0)) / r.games;
  const reach = [Math.max(...rows.map((r) => share(r, 0, 3))), Math.max(...rows.map((r) => share(r, 3, 6)))];
  const rowHeight = 30;
  const bottom = 26 + rows.length * rowHeight + 8;
  const names = ['won by 3', 'won by 2', 'won by 1'];
  const big = (from: number) => Math.round(share(all, from, from + 2));
  return (
    <>
      <ChartFrame height={bottom + 42} label={`Stocks the winner had left, overall and in the ${matchups.length} most played matchups.`}>
        {(w) => {
          const x = linear([-reach[0], reach[1]], [128, w]);
          const key = Math.min(46, (w - 90) / 6.4);
          return (
            <>
              <Label tone="strong" x={x(0) - 8} y={13} textAnchor="end">← {away} wins</Label>
              <Label tone="strong" x={x(0) + 8} y={13}>{home} wins →</Label>
              {rows.map((r, i) => {
                const y = 26 + i * rowHeight + (i > 0 ? 8 : 0);
                let at = -share(r, 0, 3);
                return (
                  <g key={r.name}>
                    <Label name bold={i === 0} tone="strong" x={0} y={y + 16}>{r.label}</Label>
                    {r.counts.map((n, j) => {
                      const from = at;
                      at += (100 * n) / r.games;
                      return (
                        <g key={j}>
                          <rect x={x(from) + 0.7} y={y + 1} width={Math.max(0, x(at) - x(from) - 1.4)} height={rowHeight - 9} rx={2} fill={fills[j]} />
                          <Hit
                            x={x(from)} y={y} width={x(at) - x(from)} height={rowHeight - 7}
                            tip={[r.label, `${j < 3 ? away : home} ${names[j < 3 ? j : 5 - j]}`, `${n} of ${r.games} games (${pct((100 * n) / r.games)})`]}
                          />
                        </g>
                      );
                    })}
                  </g>
                );
              })}
              <line x1={x(0)} x2={x(0)} y1={20} y2={bottom} stroke={INK.tied} strokeWidth={1.5} />
              <Label x={0} y={bottom + 22}>stocks left</Label>
              {fills.map((fill, j) => {
                const left = 90 + j * key + (j > 2 ? 10 : 0);
                return (
                  <g key={fill}>
                    <rect x={left} y={bottom + 10} width={key - 4} height={12} rx={2} fill={fill} />
                    <Label x={left + key / 2 - 2} y={bottom + 38} textAnchor="middle">{j < 3 ? 3 - j : j - 2}</Label>
                  </g>
                );
              })}
            </>
          );
        }}
      </ChartFrame>
      <ChartNote>
        Brighter is a bigger win. {home} wins by 2 or 3 stocks in {big(4)}% of games, {away} in {big(0)}%. Matchups are
        the most played with {MIN_GAMES}+ games.
      </ChartNote>
    </>
  );
}
