// Each player's lost stocks in figures: the last read before each, which can be
// a hit short of the percent the stock was lost at. The chart below only backs these up, and
// the line beside each name is its key.
import type { Player } from '../types';
import { lastReadLabel, type DamageStory } from './damage';
import { INK, MONO, PLAYER_FILL, SANS, pct } from './theme';

interface DamageNumbersProps {
  story: DamageStory;
  /** Who reads first. */
  order: readonly Player[];
  fighters: Readonly<Record<Player, string>>;
}

export function LineKey({ player }: { player: Player }) {
  return <span aria-hidden style={{ display: 'inline-block', flex: '0 0 auto', width: 14, height: 3, borderRadius: 2, background: PLAYER_FILL[player] }} />;
}

const countLabel = (n: number) => (n === 0 ? 'No stocks lost' : `${n} stock${n === 1 ? '' : 's'} lost`);

const figure = { fontFamily: MONO, fontSize: 18, fontWeight: 700, color: INK.strong } as const;

function PlayerNumbers({ story, player, fighter }: { story: DamageStory; player: Player; fighter: string }) {
  const { lost, end, out } = story.lines[player];
  return (
    <div style={{ minWidth: 0 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
        <LineKey player={player} />
        <span style={{ fontWeight: 600, fontSize: 14, color: INK.strong }}>{player}</span>{' '}
        <span style={{ minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{fighter}</span>{' '}
        {story.stocksLost && (
          <span style={{ marginLeft: 'auto', whiteSpace: 'nowrap' }}>{countLabel(story.stocksLost[player])}</span>
        )}
      </div>
      {lost.length > 0 && (
        <div style={{ ...figure, marginTop: 2 }}>{lost.map(([, percent]) => pct(percent)).join(', ')}</div>
      )}
      {!out && (
        <div style={{ marginTop: 2 }}>
          {`${lastReadLabel(story)} `}
          <span style={{ fontFamily: MONO, color: INK.strong }}>{pct(end[1])}</span>
        </div>
      )}
    </div>
  );
}

export function DamageNumbers({ story, order, fighters }: DamageNumbersProps) {
  return (
    <div style={{ fontFamily: SANS, fontSize: 13, color: INK.text }}>
      <div style={{ marginBottom: 10 }}>Last read before each lost stock</div>{' '}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 230px), 1fr))', gap: '14px 28px' }}>
        {order.map((player) => (
          <PlayerNumbers key={player} story={story} player={player} fighter={fighters[player]} />
        ))}
      </div>
    </div>
  );
}
