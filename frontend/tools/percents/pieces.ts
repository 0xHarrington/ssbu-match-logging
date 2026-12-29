// Splits a recording into pieces that can be read side by side.

export interface Span {
  readonly startS: number;
  readonly endS: number;
}

/** One stretch of the recording. Reading covers `fromS` to `toS`, but only what
 *  begins between `ownFromS` and `ownToS` counts: the rest belongs to a
 *  neighbour. */
export interface Piece {
  readonly fromS: number;
  readonly toS: number;
  readonly ownFromS: number;
  readonly ownToS: number;
}

/** Each piece starts this long before a match ends, so that the meters are found
 *  by the time its own first match begins, as they would be in one long run. */
export const WARM_UP_SEC = 60;

/** At most `count` pieces of similar length, cut halfway between matches. */
export function planPieces(
  matches: readonly Span[],
  durationS: number,
  count: number,
): Piece[] {
  const gaps = matches.slice(1).flatMap((next, i) => {
    const before = matches[i];
    return before.endS - before.startS >= WARM_UP_SEC
      ? [{ at: (before.endS + next.startS) / 2, before, next }]
      : [];
  });
  const wanted = Array.from({ length: Math.max(count - 1, 0) }, (_, i) => ((i + 1) * durationS) / count);
  const nearest = wanted.map((at) =>
    gaps.reduce<(typeof gaps)[number] | null>(
      (best, gap) => (best && Math.abs(best.at - at) <= Math.abs(gap.at - at) ? best : gap),
      null,
    ),
  );
  const cuts = gaps.filter((gap) => nearest.includes(gap));
  return Array.from({ length: cuts.length + 1 }, (_, i) => {
    const [cut, nextCut] = [cuts[i - 1], cuts[i]];
    return {
      fromS: cut ? cut.before.endS - WARM_UP_SEC : 0,
      toS: nextCut ? nextCut.next.startS : durationS,
      ownFromS: cut ? cut.at : 0,
      ownToS: nextCut ? nextCut.at : durationS,
    };
  });
}
