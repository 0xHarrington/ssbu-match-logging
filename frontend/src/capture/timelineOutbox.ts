// Sends finished percent timelines to the server, once each, and tries again
// when the connection drops.
import { ApiError, type PercentTimelinePayload } from '../lib/api';
import { summarise, type MatchPercents } from './percentTimeline';

const FIRST_RETRY_MS = 5000;
const LONGEST_RETRY_MS = 60_000;
const MAX_TRIES = 20;

type Post = (payload: PercentTimelinePayload) => Promise<unknown>;
type Label = Pick<PercentTimelinePayload, 'captureSessionId' | 'matchNumber'>;

/** The server refused the timeline itself, so sending it again cannot help. */
const isRefused = (err: unknown) =>
  err instanceof ApiError && [400, 413, 422].includes(err.status);

export class TimelineOutbox {
  /** Latest version of each match handed in, by when the match started. */
  private readonly latest = new Map<number, MatchPercents>();
  private readonly post: Post;
  private readonly onProblem: (problem: string | null) => void;

  constructor(post: Post, onProblem: (problem: string | null) => void) {
    this.post = post;
    this.onProblem = onProblem;
  }

  /** Sends matches not sent before, and those that have grown since. */
  offer(matches: readonly MatchPercents[], label: () => Label): void {
    for (const match of matches) {
      if (this.latest.get(match.startedAt)?.endedAt === match.endedAt) continue;
      this.latest.set(match.startedAt, match);
      void this.deliver(match, { ...match, ...summarise(match), ...label() }, 1);
    }
  }

  private async deliver(
    match: MatchPercents,
    payload: PercentTimelinePayload,
    attempt: number,
  ): Promise<void> {
    if (this.latest.get(match.startedAt) !== match) return; // a longer version followed
    try {
      await this.post(payload);
      this.onProblem(null);
    } catch (err) {
      const reason = err instanceof Error ? err.message : 'unknown error';
      const givingUp = isRefused(err) || attempt >= MAX_TRIES;
      this.onProblem(
        `Percents for the last match were not saved${givingUp ? '' : ' yet'}: ${reason}`,
      );
      if (givingUp) return;
      const wait = Math.min(FIRST_RETRY_MS * 2 ** (attempt - 1), LONGEST_RETRY_MS);
      setTimeout(() => void this.deliver(match, payload, attempt + 1), wait);
    }
  }
}
