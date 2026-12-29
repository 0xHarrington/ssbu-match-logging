// @vitest-environment happy-dom
import { act } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import CapturePage from './CapturePage';
import { usePercentMonitor } from './capture/usePercentMonitor';
import { mount } from './testing/mount';

// No camera or WebGL here. The page's own state and its server calls are real.
vi.mock('./capture/rectifier', () => ({
  Rectifier: class {
    readonly lost = false;
    readonly toJpeg = async () => new Blob(['frame']);
  },
}));
vi.mock('./capture/usePercentMonitor', () => {
  const handle = {
    status: null,
    problem: null,
    sampleAt: () => undefined,
    percentsNow: () => [null, null],
    finish: () => [],
    reset: () => undefined,
  };
  return { usePercentMonitor: vi.fn(() => handle) };
});

const READ_EVERY_MS = 5000;
const read = (number: number, inMatch = number > 0) => ({
  success: true,
  screenType: inMatch ? 'gameplay' : 'menu',
  match: { number, inMatch, stage: null, stageConfirmed: false, stageVotes: {}, skipped: null },
  card: null,
  pendingCount: 0,
  callsToday: 1,
});

/** Starts live monitoring; the server gives one of `reads` to each frame sent. */
async function monitor(reads: ReturnType<typeof read>[]) {
  vi.useFakeTimers();
  vi.stubGlobal('fetch', vi.fn(async (url: string) => {
    if (url === '/api/vision/keyframe') return Response.json(reads.shift());
    if (url === '/api/vision/pending') return Response.json({ success: true, pending: [] });
    return Response.json({ success: true, all_characters: [] });
  }));
  vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue(undefined);
  vi.stubGlobal('navigator', { mediaDevices: { getUserMedia: async () => new MediaStream() } });
  const { page, close } = await mount(<CapturePage />);
  const press = (label: string) =>
    act(async () => {
      [...page.querySelectorAll('button')].find((button) => button.textContent === label)?.click();
      await vi.advanceTimersByTimeAsync(0);
    });
  await press('Open camera');
  await press('Start monitoring');
  return { close, nextRead: () => act(async () => void (await vi.advanceTimersByTimeAsync(READ_EVERY_MS))) };
}

const matchNumber = () => vi.mocked(usePercentMonitor).mock.lastCall?.[0].matchNumber;

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('CapturePage', () => {
  it('labels percents with the match in play, also after the server starts counting again', async () => {
    const { nextRead, close } = await monitor([read(1), read(2), read(0), read(1)]);
    expect(matchNumber()).toBe(1);
    await nextRead();
    expect(matchNumber()).toBe(2);
    await nextRead();
    await nextRead();
    expect(matchNumber()).toBe(1);
    await close();
  });
});
