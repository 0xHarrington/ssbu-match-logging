// Lists of win rates drawn as a dot on its range, one row each.
import type { Player } from '../types';
import { useViewer } from '../viewer';
import { getCharacterIconUrl } from '../components/CharacterDisplay';
import { ChartEmpty, ChartFrame, ChartNote, Hit, Label, RangeMark } from './frame';
import { fighterOf, opponentOf, type Game } from './gameLog';
import { MIN_GAMES, hasEnough } from './minGames';
import { leftOut, rateDomain } from './scales';
import { fighterRates, matchupRates, outsideRange, rateFor, situations, stageEdge, type NamedRate, type Rate } from './stats';
import { INK, PLAYER_FILL, linear, pct, shortName, signed } from './theme';

const ROW = 30;
/** Full fighter names fit from this width. */
const WIDE = 520;

function FighterName({ name, y, wide }: { name: string; y: number; wide: boolean }) {
  return (
    <g>
      <image href={getCharacterIconUrl(name)} x={0} y={y - 11} width={22} height={22} />
      <Label name tone="strong" x={28} y={y + 5}>{wide ? name : shortName(name)}</Label>
    </g>
  );
}

const rateTip = (name: string, r: Rate, player: string): string[] => [
  name,
  `${player} ${r.wins}–${r.games - r.wins}`,
  `${r.rate.toFixed(1)}%, range ${pct(r.lo)}–${pct(r.hi)}`,
];

interface GuideProps {
  x: number;
  y0: number;
  y1: number;
  label: string;
  average?: boolean;
}

/** A labelled vertical line behind the rows. */
function Guide({ x, y0, y1, label, average = false }: GuideProps) {
  return (
    <g>
      <line x1={x} x2={x} y1={y0} y2={y1} stroke={average ? INK.note : INK.axis} strokeWidth={1.5} strokeDasharray={average ? '4 4' : undefined} />
      <Label tone={average ? 'note' : 'strong'} x={x} y={y1 + 16} textAnchor="middle">{label}</Label>
    </g>
  );
}

/** A player's fighters: how much each is played, then how it does. */
export function FighterList({ games, player, limit = 15 }: { games: Game[]; player: Player; limit?: number }) {
  const { rows: all, left } = fighterRates(games, player);
  const rows = all.slice(0, limit);
  if (rows.length === 0) return <ChartEmpty>No fighter has {MIN_GAMES} games yet.</ChartEmpty>;
  const domain = rateDomain(rows);
  const bottom = 20 + rows.length * ROW;
  return (
    <>
      <ChartFrame height={bottom + 22} label={`${player}'s fighters by games played, with win rates.`}>
        {(w) => {
          const wide = w >= WIDE;
          const names = wide ? 160 : 92;
          const split = names + (w - names - 44) * 0.42;
          const count = linear([0, rows[0].games], [names, split - 46]);
          const x = linear(domain, [split + 6, w - 48]);
          return (
            <>
              <Label x={names} y={12}>games</Label>
              <Label x={split + 6} y={12}>{wide ? 'win rate, 95% range' : 'win rate'}</Label>
              <Guide x={x(50)} y0={20} y1={bottom} label="50%" />
              {rows.map((r, i) => {
                const y = 20 + (i + 0.5) * ROW;
                return (
                  <g key={r.name}>
                    <FighterName name={r.name} y={y} wide={wide} />
                    <rect x={names} y={y - 7} width={Math.max(3, count(r.games) - names)} height={14} rx={3} fill={INK.neutral} />
                    <Label tone="strong" x={Math.max(names + 3, count(r.games)) + 5} y={y + 4}>{r.games.toLocaleString('en-US')}</Label>
                    <RangeMark rate={r} at={x} cross={y} fill={PLAYER_FILL[player]} clamp={domain} />
                    <Label tone="strong" bold x={w} y={y + 4} textAnchor="end">{pct(r.rate)}</Label>
                    <Hit x={0} y={y - ROW / 2} width={w} height={ROW} tip={rateTip(r.name, r, player)} />
                  </g>
                );
              })}
            </>
          );
        }}
      </ChartFrame>
      {left.count > 0 && <ChartNote>{leftOut(left, 'fighter')}</ChartNote>}
    </>
  );
}

/** One player's fighter against each opponent it has met often enough. */
export function MatchupDots({ games, player, fighter }: { games: Game[]; player: Player; fighter: string }) {
  const { rows: faced, left } = matchupRates(games, player, fighter);
  const rows = [...faced].sort((a, b) => b.rate - a.rate);
  if (rows.length === 0) {
    return <ChartEmpty>No opponent has faced {player}’s {fighter} {MIN_GAMES} times yet.</ChartEmpty>;
  }
  const overall = rateFor(games.filter((g) => fighterOf(g, player) === fighter), player);
  const domain = rateDomain(rows, [50, overall.rate]);
  const bottom = 18 + rows.length * ROW;
  return (
    <>
      <ChartFrame height={bottom + 38} label={`${player}'s ${fighter} by opponent, best first.`}>
        {(w) => {
          const wide = w >= WIDE;
          const count = wide ? 210 : 140;
          const x = linear(domain, [count + 14, w - 48]);
          return (
            <>
              <Label x={count} y={12} textAnchor="end">games</Label>
              <Guide x={x(50)} y0={18} y1={bottom} label="50%" />
              <Guide x={x(overall.rate)} y0={18} y1={bottom + (Math.abs(x(overall.rate) - x(50)) < 70 ? 15 : 0)} label="average" average />
              {rows.map((r, i) => {
                const y = 18 + (i + 0.5) * ROW;
                return (
                  <g key={r.name}>
                    <FighterName name={r.name} y={y} wide={wide} />
                    <Label tone="strong" x={count} y={y + 4} textAnchor="end">{r.games}</Label>
                    <RangeMark rate={r} at={x} cross={y} fill={PLAYER_FILL[player]} clamp={domain} />
                    <Label tone="strong" bold x={w} y={y + 4} textAnchor="end">{pct(r.rate)}</Label>
                    <Hit x={0} y={y - ROW / 2} width={w} height={ROW} tip={rateTip(`vs ${r.name}`, r, player)} />
                  </g>
                );
              })}
            </>
          );
        }}
      </ChartFrame>
      {left.count > 0 && <ChartNote>{leftOut(left, 'opponent')}</ChartNote>}
    </>
  );
}

/** Both players on one fighter: games and record as text, win rate drawn. */
export function PlayerRows({ stats }: { stats: Record<Player, Rate> }) {
  const { home, away } = useViewer();
  const players = [home, away];
  const domain = rateDomain(players.map((p) => stats[p]).filter((r) => hasEnough(r.games)), [30, 50, 70]);
  return (
    <ChartFrame height={118} label={players.map((p) => `${p} ${stats[p].wins} of ${stats[p].games}`).join(', ')}>
      {(w) => {
        const x = linear(domain, [w < WIDE ? 210 : 260, w - 60]);
        return (
          <>
            <Label x={76} y={12}>games</Label>
            <Label x={130} y={12}>record</Label>
            <Guide x={x(50)} y0={20} y1={94} label="50%" />
            {players.map((p, i) => {
              const y = 40 + i * 36;
              const r = stats[p];
              const enough = hasEnough(r.games);
              return (
                <g key={p}>
                  <circle cx={6} cy={y} r={6} fill={PLAYER_FILL[p]} />
                  <Label name tone="strong" x={18} y={y + 5}>{p}</Label>
                  <Label tone="strong" x={76} y={y + 4}>{r.games.toLocaleString('en-US')}</Label>
                  <Label tone="strong" x={130} y={y + 4}>{r.wins}–{r.games - r.wins}</Label>
                  {enough && <RangeMark rate={r} at={x} cross={y} fill={PLAYER_FILL[p]} clamp={domain} />}
                  <Label tone={enough ? 'strong' : 'text'} bold={enough} x={w} y={y + 4} textAnchor="end">
                    {enough ? `${r.rate.toFixed(1)}%` : `under ${MIN_GAMES} games`}
                  </Label>
                  {enough && <Hit x={0} y={y - 18} width={w} height={36} tip={rateTip(p, r, p)} />}
                </g>
              );
            })}
          </>
        );
      }}
    </ChartFrame>
  );
}

/** Stage win rates with the effect of who was playing taken out. */
export function StageEdges({ games, player }: { games: Game[]; player: Player }) {
  const { rows, left, unlogged } = stageEdge(games, player);
  if (rows.length === 0) return <ChartEmpty>No stage has {MIN_GAMES} games yet.</ChartEmpty>;
  const clear = rows.filter((r) => r.lo > 0 || r.hi < 0);
  const reach = Math.ceil(Math.max(...rows.flatMap((r) => [Math.abs(r.lo), Math.abs(r.hi)]))) + 1;
  const bottom = 8 + rows.length * ROW;
  const notes = [
    'A plain stage win rate mixes in who was playing; this takes that out. Bars show the 95% range.',
    clear.length === 0
      ? `None of the ${rows.length} stages is clearly better or worse than expected.`
      : `Clear of zero: ${clear.map((r) => r.name).join(', ')}. With ${rows.length} stages, one can get there by luck.`,
    leftOut(left, 'stage'),
    unlogged > 0 ? `${unlogged.toLocaleString('en-US')} games have no stage logged.` : null,
  ].filter(Boolean);
  return (
    <>
      <ChartFrame height={bottom + 22} label={`${player}'s win rate on each stage against what the matchups predict, in points.`}>
        {(w) => {
          const wide = w >= WIDE;
          const count = wide ? 230 : 134;
          const x = linear([-reach, reach], [count + 14, w - 48]);
          return (
            <>
              <Guide x={x(0)} y0={8} y1={bottom} label="as expected" />
              <Label x={count + 14} y={bottom + 16}>{wide ? 'worse' : ''}</Label>
              <Label x={w - 48} y={bottom + 16} textAnchor="end">{wide ? 'better' : ''}</Label>
              {rows.map((r, i) => {
                const y = 8 + (i + 0.5) * ROW;
                const fill = clear.includes(r) ? PLAYER_FILL[r.edge > 0 ? player : opponentOf(player)] : INK.neutral;
                return (
                  <g key={r.name}>
                    <Label name tone="strong" x={0} y={y + 5}>{wide ? r.name : shortName(r.name)}</Label>
                    <Label x={count} y={y + 4} textAnchor="end">{r.games}g</Label>
                    <RangeMark rate={{ games: r.games, wins: 0, rate: r.edge, lo: r.lo, hi: r.hi }} at={x} cross={y} fill={fill} clamp={[-reach, reach]} />
                    <Label tone="strong" bold x={w} y={y + 4} textAnchor="end">{signed(r.edge, 1)}</Label>
                    <Hit x={0} y={y - ROW / 2} width={w} height={ROW} tip={[r.name, `${r.games} games`, `${signed(r.edge, 1)} points, range ${signed(r.lo, 1)} to ${signed(r.hi, 1)}`]} />
                  </g>
                );
              })}
            </>
          );
        }}
      </ChartFrame>
      <ChartNote>{notes.join(' ')}</ChartNote>
    </>
  );
}

/** Win rate after recent results and deeper into a session. */
export function TiltCheck({ games, player }: { games: Game[]; player: Player }) {
  const { afterLast, byPoint } = situations(games, player);
  const average = rateFor(games, player).rate;
  const groups: Array<{ title: string; rows: NamedRate[] }> = [
    { title: 'After the last game', rows: afterLast.filter((r) => hasEnough(r.games)) },
    { title: 'By point in the session', rows: byPoint.filter((r) => hasEnough(r.games)) },
  ].filter((g) => g.rows.length > 0);
  if (groups.length === 0) return <ChartEmpty>Needs {MIN_GAMES} games.</ChartEmpty>;
  const rows = groups.flatMap((g) => g.rows);
  const domain = rateDomain(rows, [average]);
  const apart = outsideRange(rows, average);
  const tops = groups.map((_, i) => groups.slice(0, i).reduce((sum, g) => sum + 34 + g.rows.length * ROW, 0));
  const bottom = groups.reduce((sum, g) => sum + 34 + g.rows.length * ROW, 0);
  return (
    <>
      <ChartFrame height={bottom + 20} label={`${player}'s win rate by situation, against an average of ${average.toFixed(1)}%.`}>
        {(w) => {
          const x = linear(domain, [140, w - 48]);
          return (
            <>
              <Guide x={x(average)} y0={24} y1={bottom} label={`average, ${average.toFixed(1)}%`} average />
              {groups.map((g, gi) => (
                <g key={g.title}>
                  <Label tone="strong" bold x={0} y={tops[gi] + 16}>{g.title}</Label>
                  {g.rows.map((r, i) => {
                    const y = tops[gi] + 26 + (i + 0.5) * ROW;
                    return (
                      <g key={r.name}>
                        <Label name tone="strong" x={0} y={y + 5}>{r.name}</Label>
                        <RangeMark rate={r} at={x} cross={y} fill={PLAYER_FILL[player]} clamp={domain} />
                        <Label tone="strong" bold x={w} y={y + 4} textAnchor="end">{pct(r.rate)}</Label>
                        <Hit x={0} y={y - ROW / 2} width={w} height={ROW} tip={rateTip(r.name, r, player)} />
                      </g>
                    );
                  })}
                </g>
              ))}
            </>
          );
        }}
      </ChartFrame>
      <ChartNote>
        {apart.length === 0
          ? 'Every range includes the average, so there’s no clear sign of tilt or fatigue.'
          : `Clearly off the average: ${apart.map((r) => r.name.toLowerCase()).join(', ')}.`}
      </ChartNote>
    </>
  );
}
