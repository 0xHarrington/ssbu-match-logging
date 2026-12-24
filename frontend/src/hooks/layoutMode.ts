// The app's window-size modes, in one place. Sizes are the browser window's,
// not the device's: an iPad in Split View reports only its share of the screen.
//
//   compact  < 720    slim top bar, log card above the details
//   medium   < 1048   icon ribbon, log card beside a tabbed details column
//   wide     >= 1048  log card beside the full dashboard
//
// 1048 is ribbon (68) + log card (360) + the 620 the dashboard needs.
export type LayoutMode = 'compact' | 'medium' | 'wide';

export const MEDIUM_MIN = 720;
export const WIDE_MIN = 1048;
/** Below this the sidebar is always the icon ribbon, whatever the saved choice. */
export const FULL_SIDEBAR_MIN = 1220;

export function layoutModeFor(width: number): LayoutMode {
  if (width >= WIDE_MIN) return 'wide';
  if (width >= MEDIUM_MIN) return 'medium';
  return 'compact';
}
