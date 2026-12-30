// Each player under the plot as the game shows them: a big percent, and the
// stocks they have left. Follows the cursor, and stands at the end without one.
import { getCharacterIconUrl } from '../components/CharacterDisplay';
import { STOCKS_PER_PLAYER } from '../capture/percentTimeline';
import type { Player } from '../types';
import { standingAt, stocksText, type DamageStory, type Standing } from './damage';
import { INK, PLAYER_FILL, SANS, heat } from './theme';

interface DamagePanelsProps {
  story: DamageStory;
  /** Who reads first. */
  order: readonly Player[];
  fighters: Readonly<Record<Player, string>>;
  /** The moment pointed at, in seconds. */
  at: number | null;
  /** Smaller, for a phone either way up. */
  compact: boolean;
}

const Hidden = ({ children }: { children: string }) => (
  <span style={{ position: 'absolute', width: 1, height: 1, overflow: 'hidden', clipPath: 'inset(50%)', whiteSpace: 'nowrap' }}>{children}</span>
);

function Icon({ fighter, size, lost = false }: { fighter: string; size: number; lost?: boolean }) {
  const url = getCharacterIconUrl(fighter);
  const faded = lost ? { filter: 'grayscale(1)', opacity: 0.35 } : {};
  // A fighter with no picture still has stocks to count.
  if (!url) return <span style={{ width: size, height: size, borderRadius: '50%', background: INK.text, flex: '0 0 auto', ...faded }} />;
  return <img src={url} alt="" style={{ width: size, height: size, objectFit: 'contain', display: 'block', flex: '0 0 auto', ...faded }} />;
}

/** Slanted like the game's. The page turns off made-up italics, and the font has
 *  none of its own. */
function Percent({ standing: { percent, out }, size }: { standing: Standing; size: number }) {
  const known = percent !== null;
  return (
    <div style={{ fontSize: size, lineHeight: 1, fontWeight: 700, letterSpacing: '-0.03em', transform: 'skewX(-10deg)', transformOrigin: '0 100%', fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap', color: known ? heat(percent) : INK.axis }}>
      {known ? Math.round(percent) : out ? 'KO' : '–'}
      {known && <span style={{ fontSize: '0.55em' }}>%</span>}
    </div>
  );
}

function Stocks({ left, fighter, size }: { left: number; fighter: string; size: number }) {
  return (
    <span style={{ display: 'inline-flex', gap: 3 }}>
      {Array.from({ length: STOCKS_PER_PLAYER }, (_, i) => (
        <span key={i} data-mark="stock" data-lost={i >= left}><Icon fighter={fighter} size={size} lost={i >= left} /></span>
      ))}
      <Hidden>{` ${stocksText(left)} left `}</Hidden>
    </span>
  );
}

function Panel({ story, player, fighter, at, compact }: Omit<DamagePanelsProps, 'order' | 'fighters'> & { player: Player; fighter: string }) {
  const standing = standingAt(story, player, at);
  const who = (
    <div style={{ display: 'flex', alignItems: 'center', gap: compact ? 6 : 8 }}>
      <span aria-hidden data-mark="key" style={{ flex: '0 0 auto', width: compact ? 10 : 14, height: 3, borderRadius: 2, background: PLAYER_FILL[player] }} />
      <span style={{ fontWeight: 600, fontSize: compact ? 12 : 14, color: INK.strong }}>{player}</span>{' '}
      {standing.stocksLeft !== null && <Stocks left={standing.stocksLeft} fighter={fighter} size={compact ? 14 : 18} />}
    </div>
  );
  const box = { minWidth: 0, background: 'var(--card)', border: '1px solid var(--line-2)', borderRadius: 14, position: 'relative' } as const;
  if (compact) {
    return (
      // On one row where there is room, as on a phone on its side.
      <div style={{ ...box, padding: '9px 10px', display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '6px 16px' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 9 }}>
          <Icon fighter={fighter} size={30} />
          <Percent standing={standing} size={32} />
        </div>
        {who}
      </div>
    );
  }
  return (
    <div style={{ ...box, padding: '14px 20px', display: 'flex', alignItems: 'center', gap: 18 }}>
      <Icon fighter={fighter} size={56} />
      <div>
        <Percent standing={standing} size={48} />
        <div style={{ marginTop: 7 }}>{who}</div>
      </div>
    </div>
  );
}

export function DamagePanels({ order, fighters, ...rest }: DamagePanelsProps) {
  return (
    <div
      data-mark="panels"
      style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 140px), 1fr))', gap: rest.compact ? 8 : 14, marginTop: 12, fontFamily: SANS }}
    >
      {order.map((player) => <Panel key={player} player={player} fighter={fighters[player]} {...rest} />)}
    </div>
  );
}
