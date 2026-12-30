// What the percent timelines of one session add up to. Every sentence comes from
// `pageWords`; the cards add labels, numbers and charts.
import { useMemo, type CSSProperties, type ReactNode } from 'react';
import { Link, useParams } from 'react-router-dom';
import { DamageDots } from './charts/DamageDots';
import { ComebacksCard, FirstDamageCard, FirstLeadCard, LeadChangesCard, TimeAheadCard } from './charts/MatchCards';
import { ColumnsKey, MatchColumns } from './charts/MatchColumns';
import { SpreadCard } from './charts/SpreadCard';
import { SANS, dayName } from './charts/theme';
import { Card, Panel, Say, StatName } from './charts/timelineParts';
import type { MatchSummary, StatName as Name, StatsByName, TimelineStats } from './charts/timelineStats';
import { pageWords, type NeedsWords, type PageWords, type StatWords } from './charts/timelineWords';
import { ErrorState, LoadingState } from './components/Feedback';
import StageArt from './components/StageArt';
import { PageColumn } from './components/ui';
import { useDamageStats, type DamageStats } from './hooks/useDamageStats';
import { useColumnsHeight, useStatsWidth, type StatsWidth } from './hooks/useStatsWidth';
import { stageImages } from './lib/stages';
import { sessionDisplayName } from './session/format';
import type { Player } from './types';
import { useViewer } from './viewer';

type Order = readonly [Player, Player];

const quiet: CSSProperties = { fontFamily: 'var(--font-mono)', fontSize: 12 };

function Top({ sessionId, startedOn }: { sessionId: string; startedOn: string }) {
  return (
    <div>
      <BackLink sessionId={sessionId} />
      <h2 style={{ fontSize: 26, fontWeight: 700, color: 'var(--fg-light)', letterSpacing: '-0.5px', margin: '16px 0 0', fontFamily: 'var(--font-display)' }}>Damage stats</h2>
      <div style={{ ...quiet, color: 'var(--gray)', marginTop: 6 }}>{sessionDisplayName(startedOn)} · {dayName(startedOn)}</div>
    </div>
  );
}

const BackLink = ({ sessionId }: { sessionId: string }) => (
  <Link to={`/sessions/${encodeURIComponent(sessionId)}`} style={{ ...quiet, color: 'var(--blue)', textDecoration: 'none' }}>← Back to the session</Link>
);

/** Over the stage of the first match filmed. */
function WhoWasAhead({ matches, filmed, order, phone }: { matches: readonly MatchSummary[]; filmed: number; order: Order; phone: boolean }) {
  const plot = useColumnsHeight();
  const art = stageImages[matches[0].stage];
  return (
    <Panel style={{ overflow: 'hidden', borderColor: 'var(--line)', borderRadius: 20 }}>
      {art && <StageArt src={art} height="82%" opacity={0.42} />}
      <div style={{ position: 'relative', padding: phone ? '16px 14px' : '24px 28px 26px' }}>
        <StatName size={phone ? 18 : 20}>Who was ahead, match by match</StatName>
        <ColumnsKey matches={matches} order={order} />
        <MatchColumns matches={matches} filmed={filmed} order={order} plot={plot} />
      </div>
    </Panel>
  );
}

function SaidOnce({ said, room: { phone, two } }: { said: readonly string[]; room: StatsWidth }) {
  return (
    <Panel style={{ padding: phone ? '16px 16px 6px' : '22px 26px 12px' }}>
      <div style={{ columnCount: two && said.length > 1 ? 2 : 1, columnGap: 44 }}>
        {said.map((text) => <Say key={text} strong style={{ breakInside: 'avoid', paddingBottom: 10 }}>{text}</Say>)}
      </div>
    </Panel>
  );
}

const Needs = ({ words, phone }: { words: NeedsWords; phone: boolean }) => (
  <Card phone={phone}>
    <StatName>{words.name}</StatName>
    <Say style={{ marginTop: 8 }}>{words.needs}</Say>
  </Card>
);

type StatsWords = Extract<PageWords, { kind: 'stats' }>;

function StatCards({ stats, words, order, room }: { stats: TimelineStats; words: StatsWords; order: Order; room: StatsWidth }) {
  const { phone, two } = room;
  const { matches } = stats;
  /** The stat's card, or what it still needs. */
  function card<K extends Name>(name: K, draw: (stat: Extract<StatsByName[K], { enough: true }>, said: StatWords) => ReactNode): ReactNode {
    const [stat, said] = [stats[name], words.stats[name]];
    if (!said.enough) return <Needs words={said} phone={phone} />;
    return draw(stat as Extract<StatsByName[K], { enough: true }>, said);
  }
  const common = { matches, order, phone };
  return (
    <>
      {card('lastRead', (stat, said) => <SpreadCard stat={stat} words={said} matches={matches} order={order} unit="%" room={room} />)}
      {card('stockLength', (stat, said) => <SpreadCard stat={stat} words={said} matches={matches} order={order} unit="s" room={room} />)}
      {card('damagePerMatch', (stat, said) => <DamageDots stat={stat} words={said} matches={matches} order={order} room={room} />)}
      <div style={{ display: 'grid', gridTemplateColumns: two ? 'repeat(2, minmax(0, 1fr))' : 'minmax(0, 1fr)', gap: phone ? 14 : 18 }}>
        {card('firstLead', (stat, said) => <FirstLeadCard stat={stat} words={said} {...common} />)}
        {card('timeAhead', (stat, said) => <TimeAheadCard stat={stat} words={said} {...common} />)}
        {card('leadChanges', (stat, said) => <LeadChangesCard stat={stat} words={said} {...common} />)}
        {card('comebacks', (stat, said) => <ComebacksCard stat={stat} words={said} {...common} />)}
      </div>
      {card('firstDamage', (stat, said) => <FirstDamageCard stat={stat} words={said} {...common} />)}
    </>
  );
}

function Stats({ sessionId, stats, startedOn }: DamageStats & { sessionId: string }) {
  const { home, away } = useViewer();
  const room = useStatsWidth();
  const order = useMemo(() => [home, away] as const, [home, away]);
  const words = useMemo(() => pageWords(stats, { sessionId, startedOn }, order), [stats, sessionId, startedOn, order]);
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: room.phone ? 14 : 18, fontFamily: SANS }}>
      <Top sessionId={sessionId} startedOn={startedOn} />
      {words.kind === 'none'
        ? words.said.map((text) => <Say key={text} strong>{text}</Say>)
        : (
          <>
            <WhoWasAhead matches={stats.matches} filmed={stats.facts.filmed} order={order} phone={room.phone} />
            <SaidOnce said={words.said} room={room} />
          </>
        )}
      {words.kind === 'stats' && <StatCards stats={stats} words={words} order={order} room={room} />}
    </div>
  );
}

export default function DamageStatsPage() {
  const { session_id: sessionId = '' } = useParams<{ session_id: string }>();
  const { loaded, retry } = useDamageStats(sessionId);
  return (
    <PageColumn>
      {loaded.state === 'ready' ? (
        <Stats sessionId={sessionId} stats={loaded.stats} startedOn={loaded.startedOn} />
      ) : (
        <>
          <BackLink sessionId={sessionId} />
          {loaded.state === 'loading' ? <LoadingState label="Loading damage stats…" /> : <ErrorState message={loaded.message} onRetry={retry} />}
        </>
      )}
    </PageColumn>
  );
}
