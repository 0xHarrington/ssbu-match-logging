import { useEffect, useState } from 'react';
import { MEDIUM_MIN, WIDE_MIN, type LayoutMode } from './layoutMode';

/** Subscribe to a media query; re-renders when it flips. SSR-safe default false. */
export function useMediaQuery(query: string): boolean {
  const [matches, setMatches] = useState(() =>
    typeof window !== 'undefined' ? window.matchMedia(query).matches : false,
  );

  useEffect(() => {
    const mql = window.matchMedia(query);
    const onChange = () => setMatches(mql.matches);
    onChange();
    mql.addEventListener('change', onChange);
    return () => mql.removeEventListener('change', onChange);
  }, [query]);

  return matches;
}

/** The current window-size mode; re-renders only when a boundary is crossed. */
export function useLayoutMode(): LayoutMode {
  const wide = useMediaQuery(`(min-width: ${WIDE_MIN}px)`);
  const medium = useMediaQuery(`(min-width: ${MEDIUM_MIN}px)`);
  if (wide) return 'wide';
  return medium ? 'medium' : 'compact';
}
