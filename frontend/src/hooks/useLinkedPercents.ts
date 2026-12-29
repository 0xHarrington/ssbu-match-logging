// The matches that have a damage chart: asked for once per page, not per row.
import { useEffect, useState } from 'react';
import { getLinkedMatches } from '../lib/api';

const NONE: ReadonlySet<string> = new Set();

/** Asks again whenever `loaded`, the page's own match data, is replaced, as it is
 *  after a match is logged, edited or deleted. Null while there is none yet. */
export function useLinkedPercents(loaded: object | null): ReadonlySet<string> {
  const [ids, setIds] = useState(NONE);

  useEffect(() => {
    if (!loaded) return;
    let active = true;
    getLinkedMatches()
      .then((matchIds) => active && setIds(new Set(matchIds)))
      // Rows do without the button; the last known ids still hold.
      .catch((err) => console.error('Error fetching which matches have percents:', err));
    return () => {
      active = false;
    };
  }, [loaded]);

  return ids;
}
