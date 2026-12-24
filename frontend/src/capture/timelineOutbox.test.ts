import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError, type PercentTimelinePayload } from '../lib/api';
import type { MatchPercents } from './percentTimeline';
import { TimelineOutbox } from './timelineOutbox';

const side = { points: [[10, 0]] as const, knockouts: [], lastSeenAt: 60 };
const match: MatchPercents = {
  startedAt: 10,
  endedAt: 60,
  joinedLate: false,
  interrupted: false,
  endSeen: true,
  sides: [side, side],
};
const label = () => ({ captureSessionId: 's1', matchNumber: 4 });

describe('TimelineOutbox', () => {
  const post = vi.fn((payload: PercentTimelinePayload) => Promise.resolve<unknown>(payload));
  const onProblem = vi.fn();
  let outbox: TimelineOutbox;
  const wait = (seconds: number) => vi.advanceTimersByTimeAsync(seconds * 1000);

  beforeEach(() => {
    vi.useFakeTimers();
    post.mockReset().mockImplementation((payload) => Promise.resolve(payload));
    onProblem.mockReset();
    outbox = new TimelineOutbox(post, onProblem);
  });
  afterEach(() => vi.useRealTimers());

  it('sends a match once, however often it is handed in', async () => {
    outbox.offer([match], label);
    outbox.offer([match], label);
    await wait(120);
    expect(post).toHaveBeenCalledTimes(1);
    expect(post.mock.calls[0][0]).toMatchObject({
      captureSessionId: 's1',
      matchNumber: 4,
      stocksLost: [1, 1],
      winner: null,
    });
  });

  it('sends again when a match turns out to be longer', async () => {
    outbox.offer([match], label);
    outbox.offer([{ ...match, endedAt: 95 }], label);
    await wait(1);
    expect(post.mock.calls.map(([p]) => p.endedAt)).toEqual([60, 95]);
  });

  it('retries until it gets through, keeping the first label', async () => {
    post.mockRejectedValueOnce(new ApiError('offline', 0));
    post.mockRejectedValueOnce(new ApiError('starting up', 503));
    outbox.offer([match], label);
    await wait(1);
    expect(onProblem).toHaveBeenLastCalledWith(expect.stringContaining('not saved yet'));
    await wait(60);
    expect(post).toHaveBeenCalledTimes(3);
    expect(post.mock.calls[2][0].matchNumber).toBe(4);
    expect(onProblem).toHaveBeenLastCalledWith(null);
  });

  it('does not retry what the server refuses', async () => {
    post.mockRejectedValue(new ApiError('Bad side', 400));
    outbox.offer([match], label);
    await wait(300);
    expect(post).toHaveBeenCalledTimes(1);
    expect(onProblem).toHaveBeenLastCalledWith(expect.stringContaining('Bad side'));
  });

  it('drops a waiting version once a longer one exists', async () => {
    post.mockRejectedValueOnce(new ApiError('offline', 0));
    outbox.offer([match], label);
    await wait(1);
    outbox.offer([{ ...match, endedAt: 95 }], label);
    await wait(120);
    expect(post.mock.calls.map(([p]) => p.endedAt)).toEqual([60, 95]);
  });
});
