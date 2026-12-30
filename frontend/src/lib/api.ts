// Typed API client: response shapes live in src/types.ts and errors surface the
// same way everywhere. Put new calls here. Some pages still call `fetch` with
// types of their own.
// Paths are relative: Vite proxies /api to Flask in dev, and Flask serves the
// built app itself in production.

import type {
  AllTimeStats,
  CurrentSession,
  HeadToHeadStats,
  LinkedPercents,
  LogGamePayload,
  Match,
  MatchupStats,
  MatchUpdatePayload,
  SessionStats,
  SessionSummary,
  VisionKeyframeResult,
  VisionPendingMatch,
} from '../types';
import type { MatchPercents, StockSummary } from '../capture/percentTimeline';
import { decodeGameLog, type GameLogPayload } from '../charts/gameLog';

/** Thrown for any non-2xx response or network failure. */
export class ApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
  }
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  let res: Response;
  try {
    res = await fetch(path, {
      ...init,
      headers: { 'Content-Type': 'application/json', ...(init?.headers ?? {}) },
    });
  } catch (err) {
    // Network-level failure (server down, offline, CORS).
    throw new ApiError(
      err instanceof Error ? err.message : 'Network request failed',
      0,
    );
  }
  if (!res.ok) {
    // Prefer a server-supplied message when the body is JSON.
    let detail = `Request failed (${res.status})`;
    try {
      const body = await res.json();
      if (body && typeof body.message === 'string') detail = body.message;
      else if (body && typeof body.error === 'string') detail = body.error;
    } catch {
      /* non-JSON error body — keep the generic message */
    }
    throw new ApiError(detail, res.status);
  }
  return (await res.json()) as T;
}

// --- Live session ---------------------------------------------------------

export const getCurrentSession = () =>
  request<CurrentSession>('/api/sessions/current');

export const getSession = (sessionId: string) =>
  request<SessionStats>(`/api/sessions/${encodeURIComponent(sessionId)}`);

export const getSessions = () =>
  request<{ success: boolean; sessions: SessionSummary[] }>('/api/sessions').then(
    (r) => r.sessions,
  );

export const getMatches = (params: {
  sessionId?: string;
  limit?: number;
  offset?: number;
}) => {
  const q = new URLSearchParams();
  if (params.sessionId) q.set('session_id', params.sessionId);
  if (params.limit != null) q.set('limit', String(params.limit));
  if (params.offset != null) q.set('offset', String(params.offset));
  const qs = q.toString();
  return request<{ success: boolean; matches: Match[]; total: number }>(
    `/api/matches${qs ? `?${qs}` : ''}`,
  );
};

// --- Matchup / stats ------------------------------------------------------

/** All-time head-to-head for one char-vs-char pairing. Pass `recentN` to also
 *  get a windowed record (e.g. last 50). */
export const getMatchupStats = (
  shayneCharacter: string,
  mattCharacter: string,
  recentN?: number,
) => {
  const q = new URLSearchParams({
    shayne_character: shayneCharacter,
    matt_character: mattCharacter,
  });
  if (recentN != null) q.set('recent_n', String(recentN));
  return request<MatchupStats>(`/api/matchup_stats?${q.toString()}`);
};

export const getAllTimeStats = () =>
  request<{ success: boolean; stats: AllTimeStats }>('/api/stats').then(
    (r) => r.stats,
  );

export const getHeadToHead = () => request<HeadToHeadStats>('/api/head_to_head_stats');

/** Every logged game, oldest first: the data behind the charts. */
export const getGameLog = () => request<GameLogPayload>('/api/game_log').then(decodeGameLog);

// --- Mutations ------------------------------------------------------------

export const logGame = (payload: LogGamePayload) =>
  request<{ success: boolean; message: string }>('/api/log_game', {
    method: 'POST',
    body: JSON.stringify(payload),
  });

export const undoLastGame = () =>
  request<{ success: boolean; removed?: Match; message?: string }>(
    '/api/undo_last_game',
    { method: 'POST' },
  );

export const updateMatch = (matchId: string, payload: MatchUpdatePayload) =>
  request<{ success: boolean; match: Match }>(
    `/api/matches/${encodeURIComponent(matchId)}`,
    { method: 'PUT', body: JSON.stringify(payload) },
  );

export const deleteMatch = (matchId: string) =>
  request<{ success: boolean; removed: Match }>(
    `/api/matches/${encodeURIComponent(matchId)}`,
    { method: 'DELETE' },
  );

export const getCharacters = () =>
  request<{
    shayne: Record<string, number>;
    matt: Record<string, number>;
    all_characters: string[];
  }>('/api/characters');

// --- Auto capture ---------------------------------------------------------

/** Multipart keyframe upload — bypasses request() so the browser sets the
 *  multipart boundary itself. */
export async function postVisionKeyframe(
  frame: Blob,
  opts: {
    captureSessionId: string;
    mattSide: 'left' | 'right';
    /** Percents on screen, left then right; they date the white digits that
     *  the colours of saved frames are corrected by. */
    percents: readonly [number | null, number | null];
    /** Read and track only: nothing is queued, saved or logged. */
    dryRun?: boolean;
  },
): Promise<VisionKeyframeResult> {
  const form = new FormData();
  form.append('frame', frame, 'frame.jpg');
  form.append('captureSessionId', opts.captureSessionId);
  form.append('mattSide', opts.mattSide);
  form.append('percents', JSON.stringify(opts.percents));
  if (opts.dryRun) form.append('dryRun', '1');
  let res: Response;
  try {
    res = await fetch('/api/vision/keyframe', { method: 'POST', body: form });
  } catch (err) {
    throw new ApiError(
      err instanceof Error ? err.message : 'Network request failed',
      0,
    );
  }
  if (!res.ok) {
    let detail = `Request failed (${res.status})`;
    try {
      const body = await res.json();
      if (body && typeof body.message === 'string') detail = body.message;
    } catch {
      /* non-JSON error body */
    }
    throw new ApiError(detail, res.status);
  }
  return (await res.json()) as VisionKeyframeResult;
}

export interface PercentTimelinePayload extends MatchPercents, StockSummary {
  captureSessionId: string;
  /** The server's number for this match, or null before it has seen one. */
  matchNumber: number | null;
}

/** Stores one match's percent timeline. Safe to send again. */
export const postPercentTimeline = (timeline: PercentTimelinePayload) =>
  request<{ success: boolean }>('/api/percents', {
    method: 'POST',
    body: JSON.stringify(timeline),
  });

/** Ids of the logged matches that have a percent timeline. */
export const getLinkedMatches = () =>
  request<{ success: boolean; matchIds: string[] }>('/api/percents/linked').then((r) => r.matchIds);

export const getMatchPercents = (matchId: string) =>
  request<{ success: boolean; percents?: LinkedPercents }>(
    `/api/matches/${encodeURIComponent(matchId)}/percents`,
  ).then((r) => {
    if (!r.percents) throw new Error('The server’s answer had no percents in it');
    return r.percents;
  });

/** The percent timelines of a session's matches, in the order they were logged.
 *  Matches without one are left out, so the list can be empty. */
export const getSessionPercents = (sessionId: string) =>
  request<{ success: boolean; percents: LinkedPercents[] }>(
    `/api/sessions/${encodeURIComponent(sessionId)}/percents`,
  ).then((r) => r.percents);

export const getVisionPending = () =>
  request<{ success: boolean; pending: VisionPendingMatch[] }>(
    '/api/vision/pending',
  ).then((r) => r.pending);

export const confirmVisionPending = (id: string, payload: LogGamePayload) =>
  request<{ success: boolean; message: string }>(
    `/api/vision/pending/${encodeURIComponent(id)}/confirm`,
    { method: 'POST', body: JSON.stringify(payload) },
  );

export const discardVisionPending = (id: string) =>
  request<{ success: boolean }>(
    `/api/vision/pending/${encodeURIComponent(id)}/discard`,
    { method: 'POST' },
  );
