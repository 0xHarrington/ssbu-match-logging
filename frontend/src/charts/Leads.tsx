// Who's ahead, game by game: all time, this session, and one session retold.
import { useId } from 'react';
import type { Player } from '../types';
import { useViewer } from '../viewer';
import { getCharacterIconUrl } from '../components/CharacterDisplay';
import { BreakLines, ChartEmpty, ChartFrame, ChartNote, Hit, Label, Trace, YAxis } from './frame';
import { opponentOf, type Game } from './gameLog';
import { breaks, leadDomain, longestStall, monthStarts, runningScore } from './overTime';
import { thinLabels } from './scales';
import { INK, PLAYER_FILL, linear, monthName, signed } from './theme';

/** A stall shorter than this isn't worth pointing out. */
const NOTABLE_STALL = 50;

/** The home player's lead after every game ever logged. */
export function RunningScore({ games }: { games: Game[] }) {
  const { home, away } = useViewer();
  if (games.length < 2) return <ChartEmpty>Needs two games.</ChartEmpty>;
  const points = [{ n: 0, lead: 0 }, ...runningScore(games, home)];
  const end = points[points.length - 1];
  const leader: Player = end.lead >= 0 ? home : away;
  const stall = longestStall(games, leader);
  const pauses = breaks(games);
  const height = 270;
  return (
    <>
      <ChartFrame height={height} label={`${home}'s lead over ${away} after every game, now ${signed(end.lead)}.`}>
        {(w) => {
          const [x0, x1, top, bottom] = [46, w - 50, 12, height - 26];
          const x = linear([0, end.n], [x0, x1]);
          const y = linear(leadDomain(points.map((p) => p.lead)), [bottom, top]);
          const months = thinLabels(monthStarts(games).map((m) => ({ ...m, x: x(m.n) })), 64, w);
          const noteY = end.lead >= 0 ? bottom - 10 : top + 14;
          return (
            <>
              {stall && stall.games >= NOTABLE_STALL && (
                <rect x={x(stall.from)} y={top} width={x(stall.to) - x(stall.from)} height={bottom - top} fill={INK.note} fillOpacity={0.14} />
              )}
              <YAxis y={y} ticks={y.ticks(5)} x0={x0} x1={x1} format={(v) => signed(v)} base={0} />
              <line x1={x0} y1={y(0)} x2={x1} y2={y(end.lead)} stroke={INK.axis} strokeWidth={1.5} strokeDasharray="4 4" />
              <BreakLines marks={pauses.map((b) => ({ x: x(b.n), label: b.label }))} top={top} bottom={bottom} labelY={noteY} step={end.lead >= 0 ? -15 : 15} />
              <path
                d={`M${points.map((p) => `${x(p.n).toFixed(1)} ${y(p.lead).toFixed(1)}`).join('L')}`}
                fill="none" stroke={PLAYER_FILL[leader]} strokeWidth={2.5} strokeLinejoin="round"
              />
              <circle cx={x1} cy={y(end.lead)} r={5} fill={PLAYER_FILL[leader]} />
              <Label tone="strong" bold x={x1 + 9} y={y(end.lead) + 4}>{signed(end.lead)}</Label>
              {months.map((m, i) => (
                <Label key={m.key} x={m.x} y={height - 8} textAnchor={i === 0 ? 'start' : 'middle'}>
                  {monthName(m.key, i === 0 || m.key.slice(0, 4) !== months[i - 1].key.slice(0, 4))}
                </Label>
              ))}
              <Trace
                x0={x0} x1={x1} y0={top} y1={bottom} count={points.length}
                at={(i) => ({
                  x: x(points[i].n),
                  y: y(points[i].lead),
                  tip: [points[i].lead === 0 ? 'Level' : `${points[i].lead > 0 ? home : away} +${Math.abs(points[i].lead)}`, `After game ${points[i].n.toLocaleString('en-US')}`],
                })}
              />
            </>
          );
        }}
      </ChartFrame>
      <ChartNote>
        The dashed line is a steady pace to today’s score.
        {stall && stall.games >= NOTABLE_STALL &&
          ` Shaded: ${leader}’s longest wait for a new high, ${stall.games} games after reaching +${stall.lead}.`}
      </ChartNote>
    </>
  );
}

/** The session lead as a line that crosses zero: home ahead above, away below. */
export function SessionLead({ leads, height = 120 }: { leads: number[]; height?: number }) {
  const { home, away } = useViewer();
  const id = useId().replace(/:/g, '');
  const values = [0, ...leads];
  const end = values[values.length - 1];
  const ahead = end === 0 ? 'Level' : `${end > 0 ? home : away} leads by ${Math.abs(end)}`;
  return (
    <ChartFrame height={height} label={`Session lead after each game. ${ahead}.`}>
      {(w) => {
        const [x0, x1, top, bottom] = [2, w - 34, 20, height - 20];
        const x = linear([0, values.length - 1], [x0, x1]);
        const y = linear(leadDomain(values), [bottom, top]);
        const path = `M${values.map((v, i) => `${x(i).toFixed(1)} ${y(v).toFixed(1)}`).join('L')}`;
        const side = (player: Player, clip: string, opacity: number) => (
          <g clipPath={`url(#${id}${clip})`}>
            <path d={`${path}L${x1} ${y(0)}L${x0} ${y(0)}Z`} fill={PLAYER_FILL[player]} fillOpacity={opacity} />
            <path d={path} fill="none" stroke={PLAYER_FILL[player]} strokeWidth={2.5} strokeLinejoin="round" />
          </g>
        );
        return (
          <>
            <defs>
              <clipPath id={`${id}a`}><rect x={0} y={0} width={w} height={y(0)} /></clipPath>
              <clipPath id={`${id}b`}><rect x={0} y={y(0)} width={w} height={height} /></clipPath>
            </defs>
            {side(home, 'a', 0.18)}
            {side(away, 'b', 0.3)}
            <line x1={x0} x2={x1} y1={y(0)} y2={y(0)} stroke={INK.axis} strokeWidth={1.5} />
            <circle cx={x1} cy={y(end)} r={5} fill={end === 0 ? INK.tied : PLAYER_FILL[end > 0 ? home : away]} />
            <Label tone="strong" bold x={x1 + 10} y={y(end) + 4}>{signed(end)}</Label>
            <Label fontSize={11} x={0} y={11}>{home} ahead</Label>
            <Label fontSize={11} x={0} y={height - 4}>{away} ahead</Label>
            <Trace
              x0={x0} x1={x1} y0={top} y1={bottom} count={values.length}
              at={(i) => ({
                x: x(i),
                y: y(values[i]),
                tip: [values[i] === 0 ? 'Level' : `${values[i] > 0 ? home : away} +${Math.abs(values[i])}`, i === 0 ? 'Start' : `After game ${i}`],
              })}
            />
          </>
        );
      }}
    </ChartFrame>
  );
}

export interface StoryGame {
  winner: Player;
  matt: string;
  shayne: string;
  stocks: number | null;
  /** "9:05pm" */
  time: string;
}

const STRIP = 26;

/** One session, game by game, with who was playing whom underneath. */
export function NightStory({ games }: { games: StoryGame[] }) {
  const { home, away } = useViewer();
  if (games.length < 2) return <ChartEmpty>Needs two games.</ChartEmpty>;
  const leads = games.reduce<number[]>((all, g, i) => [...all, (all[i - 1] ?? 0) + (g.winner === home ? 1 : -1)], []);
  const values = [0, ...leads];
  const end = values[values.length - 1];
  const fighter = (g: StoryGame, p: Player) => (p === 'Matt' ? g.matt : g.shayne);
  /** Runs of consecutive games on one fighter. */
  const runsOf = (p: Player) =>
    games.reduce<Array<{ name: string; from: number; to: number }>>((runs, g, i) => {
      const last = runs[runs.length - 1];
      return last?.name === fighter(g, p)
        ? [...runs.slice(0, -1), { ...last, to: i }]
        : [...runs, { name: fighter(g, p), from: i, to: i }];
    }, []);
  const plot = { top: 14, bottom: 176 };
  const height = 320;
  return (
    <>
      <ChartFrame height={height} label={`${home}'s lead after each of ${games.length} games, ending ${signed(end)}, with the fighters used.`}>
        {(w) => {
          const [x0, x1] = [34, w - 34];
          const x = linear([0, games.length], [x0, x1]);
          const y = linear(leadDomain(values), [plot.bottom, plot.top]);
          const half = (x(1) - x(0)) / 2;
          const size = Math.min(4.5, Math.max(2.2, half * 0.8));
          return (
            <>
              <YAxis y={y} ticks={y.ticks(5).filter(Number.isInteger)} x0={x0} x1={x1} format={(v) => signed(v)} base={0} />
              <path d={`M${values.map((v, i) => `${x(i).toFixed(1)} ${y(v).toFixed(1)}`).join('L')}`} fill="none" stroke={INK.strong} strokeOpacity={0.5} strokeWidth={1.5} />
              {games.map((g, i) => {
                const [cx, cy] = [x(i + 1), y(leads[i])];
                const ring = (g.stocks ?? 0) >= 2 ? { stroke: INK.tied, strokeWidth: 1.8 } : {};
                return g.winner === home ? (
                  <circle key={i} cx={cx} cy={cy} r={size} fill={PLAYER_FILL[home]} {...ring} />
                ) : (
                  <rect key={i} x={cx - size * 0.9} y={cy - size * 0.9} width={size * 1.8} height={size * 1.8} rx={1} fill={PLAYER_FILL[away]} {...ring} />
                );
              })}
              <Label tone="strong" bold x={x1 + 8} y={y(end) + 4}>{signed(end)}</Label>
              {[home, away].map((p, row) => {
                const y0 = 206 + row * 50;
                return (
                  <g key={p}>
                    <Label tone="strong" x={0} y={y0 - 5}>{p} played</Label>
                    {runsOf(p).map((run) => {
                      const left = x(run.from + 1) - half;
                      const width = (run.to - run.from + 1) * half * 2 - 1.5;
                      const icon = Math.min(20, width - 1);
                      return (
                        <g key={run.from}>
                          <rect x={left} y={y0} width={Math.max(1, width)} height={STRIP} rx={3} fill={INK.line} />
                          {icon > 8 && <image href={getCharacterIconUrl(run.name)} x={left + width / 2 - icon / 2} y={y0 + STRIP / 2 - icon / 2} width={icon} height={icon} />}
                          <Hit
                            x={left} y={y0} width={width} height={STRIP}
                            tip={[run.name, run.from === run.to ? `Game ${run.from + 1}` : `Games ${run.from + 1}–${run.to + 1}`]}
                          />
                        </g>
                      );
                    })}
                  </g>
                );
              })}
              <Label x={x0} y={height - 8}>{games[0].time}</Label>
              <Label x={x1} y={height - 8} textAnchor="end">{games[games.length - 1].time}</Label>
              {games.map((g, i) => (
                <Hit
                  key={i} x={x(i + 1) - half} y={plot.top - 8} width={half * 2} height={plot.bottom - plot.top + 16}
                  tip={[
                    `Game ${i + 1}: ${g.winner}${g.stocks ? ` by ${g.stocks}` : ''}`,
                    `${fighter(g, home)} vs ${fighter(g, away)}`,
                    `${leads[i] === 0 ? 'Level' : `${leads[i] > 0 ? home : opponentOf(home)} +${Math.abs(leads[i])}`} · ${g.time}`,
                  ]}
                />
              ))}
            </>
          );
        }}
      </ChartFrame>
      <ChartNote>
        Circles are {home}’s wins, squares {away}’s, and a white ring means the winner had 2 or 3 stocks left. The strips
        show fighter changes.
      </ChartNote>
    </>
  );
}
