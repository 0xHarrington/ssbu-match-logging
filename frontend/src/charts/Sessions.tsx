// Every session at once: the margin of each, and a calendar of nights.
import { useNavigate } from 'react-router-dom';
import { useViewer } from '../viewer';
import type { Player } from '../types';
import { BreakLines, ChartFrame, ChartNote, Hit, Label, Legend, YAxis } from './frame';
import { BREAK_DAYS, leadDomain, monthsOff, nights, type Night, type SessionScore } from './overTime';
import { thinLabels } from './scales';
import { INK, PLAYER_FILL, dayName, linear, monthName, signed } from './theme';

const winsOf = (s: { matt_wins: number; shayne_wins: number }, p: Player) => (p === 'Matt' ? s.matt_wins : s.shayne_wins);
const sessionPath = (id: string) => `/sessions/${encodeURIComponent(id)}`;

const HEIGHT = 250;
const DAY_MS = 86400000;

export function SessionMargins({ sessions }: { sessions: SessionScore[] }) {
  const { home, away } = useViewer();
  const navigate = useNavigate();
  const rows = [...sessions]
    .sort((a, b) => a.start_time.localeCompare(b.start_time))
    .map((s) => ({ ...s, margin: winsOf(s, home) - winsOf(s, away), at: Date.parse(s.start_time.replace(' ', 'T')) }));
  const domain = leadDomain(rows.map((r) => r.margin));
  const count = (keep: (margin: number) => boolean) => rows.filter((r) => keep(r.margin)).length;
  return (
    <>
      <ChartFrame height={HEIGHT} label={`${home}'s margin in each of ${rows.length} sessions.`}>
        {(w) => {
          const [x0, x1, top, bottom] = [38, w - 4, 34, HEIGHT - 26];
          const step = (x1 - x0) / rows.length;
          const x = (i: number) => x0 + step * (i + 0.5);
          const y = linear(domain, [bottom, top]);
          const bar = Math.max(1.5, Math.min(18, step * 0.7));
          const labels = thinLabels(
            rows.flatMap((r, i) => {
              const key = r.start_time.slice(0, 7);
              return i === 0 || key !== rows[i - 1].start_time.slice(0, 7) ? [{ x: x(i), key }] : [];
            }),
            58,
            w,
          );
          return (
            <>
              <YAxis y={y} ticks={y.ticks(5)} x0={x0} x1={x1} format={(v) => signed(v)} base={0} />
              <BreakLines
                marks={rows.flatMap((r, i) => {
                  const days = i === 0 ? 0 : (r.at - rows[i - 1].at) / DAY_MS;
                  return days < BREAK_DAYS ? [] : [{ x: x(i) - step / 2, label: monthsOff(days) }];
                })}
                top={0} bottom={bottom} labelY={13}
              />
              {rows.map((r, i) => {
                return (
                  <g key={r.session_id}>
                    {r.margin === 0 ? (
                      <rect x={x(i) - bar / 2} y={y(0) - 2} width={bar} height={4} fill={INK.tied} />
                    ) : (
                      <rect
                        x={x(i) - bar / 2} y={Math.min(y(0), y(r.margin))} width={bar} height={Math.abs(y(r.margin) - y(0))}
                        fill={PLAYER_FILL[r.margin > 0 ? home : away]}
                      />
                    )}
                  </g>
                );
              })}
              {labels.map((l, i) => (
                <Label key={l.key} x={l.x} y={HEIGHT - 8} textAnchor={i === 0 ? 'start' : 'middle'}>
                  {monthName(l.key, i === 0 || l.key.slice(0, 4) !== labels[i - 1].key.slice(0, 4))}
                </Label>
              ))}
              {rows.map((r, i) => (
                <Hit
                  key={r.session_id} x={x(i) - step / 2} y={top} width={step} height={bottom - top}
                  tip={[dayName(r.start_time), `${home} ${winsOf(r, home)}, ${away} ${winsOf(r, away)}`]}
                  onClick={() => navigate(sessionPath(r.session_id))}
                />
              ))}
            </>
          );
        }}
      </ChartFrame>
      <ChartNote>
        Up means {home} won the session, down means {away} did. Sessions won: {home} {count((m) => m > 0)}, {away}{' '}
        {count((m) => m < 0)}, tied {count((m) => m === 0)}.
      </ChartNote>
    </>
  );
}

const iso = (ms: number) => new Date(ms).toISOString().slice(0, 10);
const weekday = (ms: number) => (new Date(ms).getUTCDay() + 6) % 7;

/** Whole years on a wide screen; half years, stacked, on a phone. */
function calendarBlocks(all: Night[], monthsPerBlock: number): Array<{ label: string; start: number; end: number }> {
  const [first, last] = [all[0].date, all[all.length - 1].date];
  const blocks = [];
  for (let year = Number(first.slice(0, 4)); year <= Number(last.slice(0, 4)); year += 1) {
    for (let month = 0; month < 12; month += monthsPerBlock) {
      const start = Date.UTC(year, month, 1);
      const end = Date.UTC(year, month + monthsPerBlock, 1) - DAY_MS;
      if (iso(end) >= first && iso(start) <= last) blocks.push({ label: String(year), start, end });
    }
  }
  return blocks;
}

const WEEKDAY_LABELS = 36;
const LARGEST_CELL = 16;

function calendarLayout(all: Night[], width: number) {
  const monthsPerBlock = width < 620 ? 6 : 12;
  const weeks = monthsPerBlock === 6 ? 27.5 : 54;
  const cell = Math.min(LARGEST_CELL, (width - WEEKDAY_LABELS) / weeks);
  const blocks = calendarBlocks(all, monthsPerBlock);
  return { blocks, cell, blockHeight: 34 + 7 * cell + 12 };
}

export function SessionCalendar({ sessions }: { sessions: SessionScore[] }) {
  const { home, away } = useViewer();
  const navigate = useNavigate();
  const all = nights(sessions);
  if (all.length === 0) return null;
  const byDate = new Map(all.map((n) => [n.date, n]));
  const wins = (n: Night, p: Player) => (p === 'Matt' ? n.matt : n.shayne);
  const fillOf = (n: Night) => {
    const margin = wins(n, home) - wins(n, away);
    return margin === 0 ? INK.tied : PLAYER_FILL[margin > 0 ? home : away];
  };
  return (
    <>
      <Legend items={[{ label: `${home} won the night`, fill: PLAYER_FILL[home] }, { label: `${away} won`, fill: PLAYER_FILL[away] }, { label: 'tied', fill: INK.tied }]} />
      <ChartFrame
        height={(w) => {
          const { blocks, blockHeight } = calendarLayout(all, w);
          return blocks.length * blockHeight;
        }}
        label={`Calendar of ${all.length} nights played, coloured by who won.`}
      >
        {(w) => {
          const { blocks, cell, blockHeight } = calendarLayout(all, w);
          return blocks.map((block, b) => {
            const y0 = b * blockHeight + 34;
            const offset = weekday(block.start);
            const days = Math.round((block.end - block.start) / DAY_MS) + 1;
            const place = (i: number) => ({ x: WEEKDAY_LABELS + Math.floor((i + offset) / 7) * cell, y: y0 + ((i + offset) % 7) * cell });
            return (
              <g key={block.start}>
                <Label tone="strong" bold x={0} y={y0 - 19}>{block.label}</Label>
                {['Mon', '', 'Wed', '', 'Fri', '', 'Sun'].map((d, i) => d && <Label key={d} fontSize={11} x={0} y={y0 + i * cell + cell / 2 + 4}>{d}</Label>)}
                {Array.from({ length: days }, (_, i) => {
                  const date = iso(block.start + i * DAY_MS);
                  const night = byDate.get(date);
                  const { x, y } = place(i);
                  return (
                    <g key={date}>
                      {date.endsWith('-01') && <Label fontSize={11} x={x + (weekday(block.start + i * DAY_MS) === 0 ? 0 : cell)} y={y0 - 5}>{monthName(date)}</Label>}
                      <rect x={x} y={y} width={cell - 1.5} height={cell - 1.5} rx={2} fill={night ? fillOf(night) : INK.empty} />
                      {night && (
                        <Hit
                          x={x} y={y} width={cell} height={cell}
                          tip={[dayName(date), `${home} ${wins(night, home)}, ${away} ${wins(night, away)}`]}
                          onClick={() => navigate(sessionPath(night.session))}
                        />
                      )}
                    </g>
                  );
                })}
              </g>
            );
          });
        }}
      </ChartFrame>
      <ChartNote>{all.length} nights played. Select one to open its session.</ChartNote>
    </>
  );
}
