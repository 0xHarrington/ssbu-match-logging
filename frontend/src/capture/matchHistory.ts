import type { VisionMatchState } from '../types';

export interface SeenMatch extends VisionMatchState {
  /** Seconds into the recording, or wall-clock seconds when live. */
  readonly firstSeen: number;
  readonly lastSeen: number;
}

/** Folds one server reading into the list of matches seen so far. */
export function recordMatch(
  seen: readonly SeenMatch[],
  match: VisionMatchState,
  at: number,
): readonly SeenMatch[] {
  if (match.number === 0) return seen;
  const known = seen.find((m) => m.number === match.number);
  if (!known) return [...seen, { ...match, firstSeen: at, lastSeen: at }];
  return seen.map((m) =>
    m === known
      ? { ...match, firstSeen: m.firstSeen, lastSeen: match.inMatch ? at : m.lastSeen }
      : m,
  );
}
