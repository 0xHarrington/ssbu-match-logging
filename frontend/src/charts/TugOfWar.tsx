// Who's ahead, as a marker pulled either side of even.
import type { Player } from '../types';
import { useViewer } from '../viewer';
import { ChartFrame, Label } from './frame';
import { INK, PLAYER_FILL, linear } from './theme';

export interface Pull {
  label: string;
  /** The home player's win rate, 0-100. */
  rate: number;
}

/** `main` is the filled marker, labelled above; `other` the open one, below. */
export function TugOfWar({ main, other }: { main: Pull; other?: Pull }) {
  const { home, away } = useViewer();
  const reach = Math.max(12, ...[main, ...(other ? [other] : [])].map((p) => Math.abs(p.rate - 50) + 4));
  const color = (rate: number): string => PLAYER_FILL[(rate >= 50 ? home : away) as Player];
  const say = (p: Pull) => `${p.label} ${p.rate.toFixed(1).replace(/\.0$/, '')}%`;
  return (
    <ChartFrame height={92} label={`${home}'s win rate: ${say(main)}${other ? `, ${say(other)}` : ''}.`}>
      {(w) => {
        const x = linear([50 - reach, 50 + reach], [10, w - 10]);
        const y = 42;
        // Keep a label inside the drawing however far the marker is pulled.
        const anchor = (rate: number) => {
          const at = x(rate);
          if (at < 80) return { x: 0, textAnchor: 'start' as const };
          if (at > w - 80) return { x: w, textAnchor: 'end' as const };
          return { x: at, textAnchor: 'middle' as const };
        };
        const [from, to] = [Math.min(x(50), x(main.rate)), Math.max(x(50), x(main.rate))];
        return (
          <>
            <rect x={10} y={y - 5} width={w - 20} height={10} rx={5} fill={INK.grid} />
            <rect x={from} y={y - 5} width={to - from} height={10} fill={color(main.rate)} />
            <line x1={x(50)} x2={x(50)} y1={y - 15} y2={y + 15} stroke={INK.tied} strokeWidth={2} />
            {Math.abs(x(main.rate) - x(50)) > 90 && (
              <Label tone="strong" x={x(50)} y={y - 21} textAnchor="middle">even</Label>
            )}
            <circle cx={x(main.rate)} cy={y} r={10} fill={color(main.rate)} />
            <Label tone="strong" bold {...anchor(main.rate)} y={y - 21}>{say(main)}</Label>
            {other && (
              <>
                <circle cx={x(other.rate)} cy={y} r={8} fill={INK.surface} stroke={color(other.rate)} strokeWidth={3} />
                <Label tone="strong" bold {...anchor(other.rate)} y={y + 27}>{say(other)}</Label>
              </>
            )}
            <Label x={0} y={88}>← {away} ahead</Label>
            <Label x={w} y={88} textAnchor="end">{home} ahead →</Label>
          </>
        );
      }}
    </ChartFrame>
  );
}
