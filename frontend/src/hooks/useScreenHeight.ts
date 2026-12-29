// The height of the browser's viewport, kept up to date as a phone turns.
import { useSyncExternalStore } from 'react';

const onResize = (changed: () => void) => {
  window.addEventListener('resize', changed);
  return () => window.removeEventListener('resize', changed);
};

/** Infinite where there is no screen, as when rendering to a string. */
export const useScreenHeight = (): number =>
  useSyncExternalStore(
    onResize,
    () => document.documentElement.clientHeight,
    () => Infinity,
  );
