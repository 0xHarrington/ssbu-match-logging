import type { VisionCard, VisionMatchState } from '../types';

export interface SeenMatch extends VisionMatchState {
  /** Seconds into the recording, or wall-clock seconds when live. */
  readonly firstSeen: number;
  readonly lastSeen: number;
  /** How it ended, once that is settled. */
  readonly card: VisionCard | null;
}

/** Folds one server reading into the list of matches seen so far. */
export function recordMatch(
  seen: readonly SeenMatch[],
  match: VisionMatchState,
  card: VisionCard | null,
  at: number,
): readonly SeenMatch[] {
  if (match.number === 0) return seen;
  const known = seen.some((m) => m.number === match.number);
  const all = known ? seen : [...seen, { ...match, firstSeen: at, lastSeen: at, card: null }];
  return all.map((m) => ({
    ...m,
    ...(m.number === match.number
      ? { ...match, lastSeen: match.inMatch ? at : m.lastSeen }
      : {}),
    // A card can arrive with the first read of the next match.
    card: card?.matchNumber === m.number ? card : m.card,
  }));
}

/** The server's number for the match in play, or for the last one between
 *  matches. The server counts from 1 again after a restart, so this is the match
 *  seen last, not the one that was added last or has the highest number. */
export function numberInPlay(seen: readonly SeenMatch[]): number | null {
  const latest = seen.reduce<SeenMatch | null>(
    (last, m) => (last === null || m.lastSeen >= last.lastSeen ? m : last),
    null,
  );
  return latest?.number ?? null;
}

/** One line saying how a match ended, or null while that is open. */
export function resultLabel({ card }: SeenMatch): string | null {
  if (!card) return null;
  if (!card.winner) return 'winner not clear';
  if (card.stocksRemaining === null) return `${card.winner} won`;
  const stocks = card.stocksRemaining === 1 ? 'stock' : 'stocks';
  return `${card.winner} won, ${card.stocksRemaining} ${stocks} left`;
}
