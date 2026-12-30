// The look the damage stats share with the damage chart: slanted numbers, player
// keys and quiet cards.
import type { CSSProperties, ReactNode } from 'react';
import { getCharacterIconUrl } from '../components/CharacterDisplay';
import { Label } from './frame';
import type { PlacedText } from './timelineLayout';
import { INK, SANS, heat } from './theme';

const FIGURES: CSSProperties = { fontVariantNumeric: 'tabular-nums' };

interface BigProps {
  value: string;
  unit?: string;
  size: number | string;
  /** Takes the game's colours for damage. For percents on a meter only. */
  hot?: boolean;
}

/** Slanted like the game's own percent. */
export function Big({ value, unit = '', size, hot = false }: BigProps) {
  return (
    <span style={{ display: 'inline-block', fontFamily: SANS, fontSize: size, lineHeight: 1, fontWeight: 700, letterSpacing: '-0.03em', transform: 'skewX(-10deg)', transformOrigin: '0 100%', whiteSpace: 'nowrap', color: hot ? heat(Number(value)) : 'var(--fg-light)', ...FIGURES }}>
      {value}{unit && <span style={{ fontSize: '0.55em' }}>{unit}</span>}
    </span>
  );
}

/** A name with the colour that stands for it beside it. */
export function Who({ fill, size = 14, children }: { fill: string; size?: number; children: ReactNode }) {
  return (
    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 7, fontSize: size, fontWeight: 600, color: INK.strong, whiteSpace: 'nowrap' }}>
      <span aria-hidden style={{ flex: '0 0 auto', width: size < 13 ? 10 : 14, height: 3, borderRadius: 2, background: fill }} />
      {children}
    </span>
  );
}

export function Fighter({ name, size }: { name: string; size: number }) {
  const url = getCharacterIconUrl(name);
  return url ? <img src={url} alt="" style={{ width: size, height: size, objectFit: 'contain', display: 'block', flex: '0 0 auto' }} /> : null;
}

export function Say({ children, strong = false, style }: { children: ReactNode; strong?: boolean; style?: CSSProperties }) {
  return <p style={{ margin: 0, fontSize: 14, lineHeight: 1.5, color: strong ? INK.strong : INK.text, ...style }}>{children}</p>;
}

export function StatName({ children, size = 17 }: { children: ReactNode; size?: number }) {
  return <h3 style={{ margin: 0, fontFamily: SANS, fontSize: size, lineHeight: 1.25, fontWeight: 700, color: 'var(--fg-light)' }}>{children}</h3>;
}

export function Small({ children, strong = false, size = 12.5 }: { children: ReactNode; strong?: boolean; size?: number }) {
  return <span style={{ display: 'block', fontSize: size, lineHeight: 1.4, color: strong ? INK.strong : INK.text, ...FIGURES }}>{children}</span>;
}

export function Panel({ children, style }: { children: ReactNode; style?: CSSProperties }) {
  return (
    <section style={{ position: 'relative', minWidth: 0, background: 'var(--panel)', border: '1px solid var(--line-2)', borderRadius: 18, fontFamily: SANS, ...style }}>
      {children}
    </section>
  );
}

/** A card on the page has less padding on a phone. */
export const Card = ({ phone, children }: { phone: boolean; children: ReactNode }) => (
  <Panel style={{ padding: phone ? 16 : 25 }}>{children}</Panel>
);

/** The words of a chart, where its layout put them. */
export function Texts({ texts }: { texts: readonly PlacedText[] }) {
  return texts.map(({ text, x, y, size, anchor, tone = 'text', slanted }) => (slanted ? (
    <text key={`${text} ${x} ${y}`} data-mark="text" transform={`translate(${x - 0.13 * size} ${y}) skewX(-10)`} textAnchor={anchor} fontFamily={SANS} fontSize={size} fontWeight={700} letterSpacing="-0.03em" fill="#fbf1c7" style={{ ...FIGURES, pointerEvents: 'none' }}>
      {text}
    </text>
  ) : (
    <Label key={`${text} ${x} ${y}`} data-mark="text" tone={tone} fontFamily={SANS} fontSize={size} x={x} y={y} textAnchor={anchor} fontWeight={size > 13 ? 600 : 400}>{text}</Label>
  )));
}
