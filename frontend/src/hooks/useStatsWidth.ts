// How much room the damage stats have, going by the window.
import { useMediaQuery } from './useMediaQuery';
import { useScreenHeight } from './useScreenHeight';

export interface StatsWidth {
  readonly phone: boolean;
  /** Too narrow for three ranges like "134.4 to 154.2" at full size. */
  readonly tiny: boolean;
  /** Two cards fit side by side. */
  readonly two: boolean;
  /** So do a card's totals and six columns of figures. */
  readonly beside: boolean;
}

export const useStatsWidth = (): StatsWidth => ({
  phone: useMediaQuery('(max-width: 767px)'),
  tiny: useMediaQuery('(max-width: 384px)'),
  two: useMediaQuery('(min-width: 1100px)'),
  beside: useMediaQuery('(min-width: 1320px)'),
});

/** Leaves room on a short screen for the key above the columns and the fighters
 *  under them. */
const AROUND_COLUMNS = 180;
const LOWEST = 150;

/** Of the columns that say who was ahead. */
export function useColumnsHeight(): number {
  const { phone } = useStatsWidth();
  const room = useScreenHeight() - AROUND_COLUMNS;
  return Math.min(phone ? 250 : 330, Math.max(LOWEST, room));
}
