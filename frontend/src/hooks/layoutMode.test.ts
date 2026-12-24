import { describe, expect, it } from 'vitest';
import { layoutModeFor } from './layoutMode';

describe('layoutModeFor', () => {
  it.each([
    [375, 'compact'], // one third of an iPad
    [592, 'compact'], // half of an 11" iPad
    [678, 'compact'], // half of a 13" iPad
    [719, 'compact'],
    [720, 'medium'],
    [809, 'medium'], // two thirds of an 11" iPad
    [1047, 'medium'],
    [1048, 'wide'],
    [1194, 'wide'], // full 11" iPad, landscape
    [1366, 'wide'],
  ])('%ipx is %s', (width, mode) => {
    expect(layoutModeFor(width)).toBe(mode);
  });
});
