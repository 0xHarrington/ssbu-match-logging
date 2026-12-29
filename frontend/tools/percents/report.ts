// Writes up a scored recording: one index row per match, and the scorecard.
import type { MatchPercents } from '../../src/capture/percentTimeline';
import type { Scored, Verdict } from './score';

export interface RunFacts {
  readonly video: string;
  /** When the recording began, in seconds since 1970. */
  readonly startedAt: number;
  readonly command: string;
  readonly wallS: number;
  readonly pieces: number;
}

export function indexRow({ truth, payload, mattSide, winnerName, verdict }: Scored) {
  return {
    n: truth.n,
    startS: truth.startS,
    endS: truth.endS,
    matchId: truth.matchId,
    mattSide,
    joinedLate: payload?.joinedLate ?? null,
    interrupted: payload?.interrupted ?? null,
    endSeen: payload?.endSeen ?? null,
    stocksLost: payload?.stocksLost ?? null,
    winner: payload?.winner ?? null,
    stocksLeft: payload?.stocksLeft ?? null,
    winnerName,
    loggedWinner: truth.loggedWinner,
    loggedStocks: truth.loggedStocks,
    verdict,
  };
}

const show = (value: unknown): string => {
  if (value === null) return '-';
  return typeof value === 'boolean' ? (value ? 'yes' : 'no') : String(value);
};

export function scorecard(
  scored: readonly Scored[],
  extra: readonly MatchPercents[],
  run: RunFacts,
): string {
  const rows = scored.map(indexRow);
  const count = (verdict: Verdict) => rows.filter((row) => row.verdict === verdict).length;
  const flagged = (name: string, test: (row: (typeof rows)[number]) => boolean) => {
    const hits = rows.filter(test).map((row) => row.n);
    return `${name} ${hits.length}${hits.length ? ` (match ${hits.join(', ')})` : ''}`;
  };
  const flags = [
    flagged('joinedLate', (row) => row.joinedLate === true),
    flagged('interrupted', (row) => row.interrupted === true),
    flagged('end not seen', (row) => row.endSeen === false),
  ];
  const seconds = (at: number) => (at - run.startedAt).toFixed(1);
  const cells = scored.map(({ payload }, i) => {
    const row = rows[i];
    return [
      row.n,
      `${row.startS}-${row.endS}`,
      payload && `${seconds(payload.startedAt)}-${seconds(payload.endedAt)}`,
      row.mattSide,
      row.joinedLate,
      row.interrupted,
      row.endSeen,
      row.stocksLost?.join('-') ?? null,
      row.winnerName,
      row.stocksLeft,
      row.loggedWinner,
      row.loggedStocks,
      row.verdict,
    ];
  });
  const head = ['n', 'truth s', 'timeline s', 'Matt on', 'joinedLate', 'interrupted', 'endSeen'];
  head.push('lost L-R', 'winner', 'left', 'logged winner', 'logged left', 'verdict');
  const line = (values: readonly unknown[]) => `| ${values.map(show).join(' | ')} |`;
  const found = scored.filter((s) => s.payload).length;
  return [
    `# Percent timelines of ${run.video}`,
    '',
    `${found} of ${rows.length} matches found, ${extra.length} extra.`,
    `Logged matches: ${count('right')} right, ${count('open')} open, ${count('wrong')} wrong.` +
      ` Not logged: ${count('not logged')}.`,
    `Flags: ${flags.join(', ')}.`,
    ...extra.map((m) => `Extra timeline from ${seconds(m.startedAt)} s to ${seconds(m.endedAt)} s.`),
    '',
    `Read in ${Math.round(run.wallS)} s, pieces side by side: ${run.pieces}. From frontend/:`,
    '',
    '```bash',
    run.command,
    '```',
    '',
    line(head),
    line(head.map(() => '---')),
    ...cells.map(line),
    '',
  ].join('\n');
}
