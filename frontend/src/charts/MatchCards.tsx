// The stats counted in matches: who led first, how long, how often it changed,
// comebacks and first damage.
import type { ReactNode } from 'react';
import type { Player } from '../types';
import { ChartFrame } from './frame';
import { INK, LEVEL_FILL, PLAYER_FILL } from './theme';
import { MARK_HEIGHT, marksLayout, sharesLayout } from './timelineLayout';
import { Big, Card, Say, Small, StatName, Texts, Who } from './timelineParts';
import { marksSpoken, sharesSpoken } from './timelineSpoken';
import type { Comebacks, Count, FirstDamage, FirstLead, LeadChanges, MatchSummary, TimeAhead } from './timelineStats';
import { one, type StatWords } from './timelineWords';

interface CardProps<Stat> {
  stat: Stat;
  words: StatWords;
  matches: readonly MatchSummary[];
  order: readonly [Player, Player];
  phone: boolean;
}

function StatCard({ words, phone, children }: { words: StatWords; phone: boolean; children: ReactNode }) {
  return (
    <Card phone={phone}>
      <StatName>{words.name}</StatName>
      {words.count && <Small>{words.count}</Small>}
      {children}
      {words.notes.map((note, i) => <Say key={note} strong={i > 0} style={{ marginTop: i === 0 ? 14 : 6 }}>{note}</Say>)}
    </Card>
  );
}

interface Part {
  readonly value: string;
  readonly unit?: string;
  readonly label: string;
  readonly fill: string;
}

function Tally({ parts, phone }: { parts: readonly Part[]; phone: boolean }) {
  return (
    <div style={{ display: 'flex', flexWrap: 'wrap', gap: phone ? '10px 18px' : '10px 28px', margin: '14px 0' }}>
      {parts.map(({ value, unit, label, fill }) => (
        <div key={label}>
          {/* Three fit on the narrowest phone. */}
          <Big value={value} unit={unit} size="clamp(26px, 8.2vw, 32px)" />
          <div style={{ marginTop: 6 }}><Who fill={fill} size={13}>{label}</Who></div>
        </div>
      ))}
    </div>
  );
}

const OfMatches = ({ count, of }: Count) => (
  <div style={{ margin: '14px 0' }}>
    <Big value={String(count)} size={32} />
    <span style={{ marginLeft: 9, fontSize: 15, color: INK.strong }}>of {of} matches</span>
  </div>
);

interface Mark {
  readonly fill: string;
  /** For a match that went to neither player. */
  readonly hollow?: boolean;
  readonly spoken: string | null;
}

/** One mark for each match, in order. A dash is a match that wasn't seen whole. */
function Strip({ matches, markOf }: { matches: readonly MatchSummary[]; markOf: (match: MatchSummary) => Mark | null }) {
  const marks = matches.map(markOf);
  return (
    <ChartFrame height={(width) => marksLayout(matches, width).height} label={marksSpoken(marks.map((mark) => mark?.spoken ?? null))}>
      {(width) => {
        const layout = marksLayout(matches, width);
        return (
          <>
            {layout.marks.map(({ x, width: wide }, i) => {
              const mark = marks[i];
              if (!mark) return <line key={i} x1={x + wide * 0.2} x2={x + wide * 0.8} y1={MARK_HEIGHT / 2} y2={MARK_HEIGHT / 2} stroke={INK.axis} strokeWidth={1.5} />;
              if (mark.hollow) return <rect key={i} x={x + 0.75} y={0.75} width={Math.max(1, wide - 1.5)} height={MARK_HEIGHT - 1.5} rx={2.5} fill="none" stroke={mark.fill} strokeWidth={1.5} />;
              return <rect key={i} x={x} y={0} width={wide} height={MARK_HEIGHT} rx={2.5} fill={mark.fill} />;
            })}
            <Texts texts={layout.texts} />
          </>
        );
      }}
    </ChartFrame>
  );
}

function Shares({ parts, label }: { parts: ReadonlyArray<{ share: number; fill: string }>; label: string }) {
  return (
    <ChartFrame height={MARK_HEIGHT} label={label}>
      {(width) => sharesLayout(parts.map(({ share }) => share), width).map((part, i) => (
        <rect key={i} x={part.x} y={0} width={part.width} height={MARK_HEIGHT} rx={3} fill={parts[i].fill} />
      ))}
    </ChartFrame>
  );
}

const playerMark = (player: Player): Mark => ({ fill: PLAYER_FILL[player], spoken: player });
const neither = (spoken: string): Mark => ({ fill: INK.text, hollow: true, spoken });

export function FirstLeadCard({ stat, words, matches, order, phone }: CardProps<FirstLead>) {
  const nobody = stat.nobody > 0 ? [{ value: String(stat.nobody), label: 'Nobody', fill: INK.text }] : [];
  return (
    <StatCard words={words} phone={phone}>
      <Tally phone={phone} parts={[...order.map((player) => ({ value: String(stat.players[player]), label: player, fill: PLAYER_FILL[player] })), ...nobody]} />
      <Strip matches={matches} markOf={({ lead }) => lead && (lead.first ? playerMark(lead.first) : neither('nobody'))} />
    </StatCard>
  );
}

export function TimeAheadCard({ stat: { percent }, words, order, phone }: CardProps<TimeAhead>) {
  const [home, away] = order;
  const parts = [...order, 'level' as const].map((who) => ({
    value: one(percent[who]), unit: '%', label: who === 'level' ? 'Level' : who, fill: who === 'level' ? LEVEL_FILL : PLAYER_FILL[who],
  }));
  const bar = [{ share: percent[home], fill: PLAYER_FILL[home] }, { share: percent.level, fill: LEVEL_FILL }, { share: percent[away], fill: PLAYER_FILL[away] }];
  return (
    <StatCard words={words} phone={phone}>
      <Tally phone={phone} parts={parts} />
      <Shares parts={bar} label={sharesSpoken(percent, order)} />
    </StatCard>
  );
}

export function LeadChangesCard({ stat: { changed }, words, matches, phone }: CardProps<LeadChanges>) {
  return (
    <StatCard words={words} phone={phone}>
      <OfMatches {...changed} />
      <Strip matches={matches} markOf={({ lead }) => lead && (lead.changed ? { fill: INK.strong, spoken: 'changed' } : { fill: INK.line, spoken: null })} />
    </StatCard>
  );
}

/** Not match by match: beside the other strips, that would show whose they were. */
export function ComebacksCard({ stat: { won }, words, phone }: CardProps<Comebacks>) {
  return (
    <StatCard words={words} phone={phone}>
      <OfMatches {...won} />
      <Shares parts={[{ share: won.count, fill: INK.strong }, { share: won.of - won.count, fill: INK.line }]} label={`${won.count} of ${won.of} matches`} />
    </StatCard>
  );
}

export function FirstDamageCard({ stat, words, matches, order, phone }: CardProps<FirstDamage>) {
  const parts = [
    ...order.map((player) => ({ value: String(stat.on[player]), label: `On ${player}`, fill: PLAYER_FILL[player] })),
    { value: String(stat.tooClose), label: 'Too close to call', fill: INK.text },
  ];
  return (
    <StatCard words={words} phone={phone}>
      <Tally phone={phone} parts={parts} />
      <Strip matches={matches} markOf={({ firstDamage }) => (firstDamage ? playerMark(firstDamage) : neither('too close to call'))} />
    </StatCard>
  );
}
