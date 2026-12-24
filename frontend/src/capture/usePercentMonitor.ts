// Connects the percent monitor to the capture page's video.
import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';
import { postPercentTimeline } from '../lib/api';
import type { Quad } from './homography';
import { WIDE_HEIGHT, WIDE_WIDTH } from './meterLock';
import { PercentMonitor, type FrameSource, type PercentStatus } from './percentMonitor';
import { summarise, type MatchPercents } from './percentTimeline';
import { Rectifier } from './rectifier';

/** Ten reads a second. */
export const PERCENT_INTERVAL_SEC = 0.1;
const SHOW_EVERY_MS = 200;

interface Options {
  readonly videoRef: RefObject<HTMLVideoElement | null>;
  readonly quad: Quad;
  /** Reading a live camera. A recording is read through `sampleAt`. */
  readonly live: boolean;
  /** Groups timelines with the frames sent to the server. */
  readonly sessionId: () => string;
  /** The server's number for the latest match, or null before the first. */
  readonly matchNumber: number | null;
}

export interface PercentMonitorHandle {
  readonly status: PercentStatus | null;
  /** Set when the last timeline could not be stored. */
  readonly problem: string | null;
  /** Reads the picture showing now, `at` seconds into a recording. */
  readonly sampleAt: (at: number) => void;
  /** Ends the open match and returns every match read so far. */
  readonly finish: () => readonly MatchPercents[];
  readonly reset: () => void;
}

export function usePercentMonitor(options: Options): PercentMonitorHandle {
  const { videoRef, quad, live } = options;
  const [status, setStatus] = useState<PercentStatus | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const monitorRef = useRef(new PercentMonitor());
  const rectifierRef = useRef<Rectifier | null>(null);
  const sentRef = useRef(0);
  const shownAtRef = useRef(0);
  const optionsRef = useRef(options);
  optionsRef.current = options;

  const reset = useCallback(() => {
    monitorRef.current = new PercentMonitor();
    sentRef.current = 0;
    setStatus(null);
    setProblem(null);
  }, []);

  // The meters move when the corners do, so they must be found again.
  useEffect(reset, [quad, reset]);

  const read = useCallback(
    (at: number): PercentStatus | null => {
      const video = videoRef.current;
      if (!video || video.readyState < video.HAVE_CURRENT_DATA) return null;
      if (!rectifierRef.current || rectifierRef.current.lost) {
        rectifierRef.current = new Rectifier(2 * WIDE_WIDTH, WIDE_HEIGHT);
      }
      const rectifier = rectifierRef.current;
      const source: FrameSource = {
        redBoxes: (boxes, width, height) =>
          rectifier.redBoxes(video, optionsRef.current.quad, boxes, width, height),
      };
      const next = monitorRef.current.sample(source, at);
      const now = performance.now();
      if (now - shownAtRef.current >= SHOW_EVERY_MS) {
        shownAtRef.current = now;
        setStatus(next);
      }
      return next;
    },
    [videoRef],
  );

  const send = useCallback((finished: readonly MatchPercents[]) => {
    const unsent = finished.slice(sentRef.current);
    sentRef.current = finished.length;
    for (const match of unsent) {
      postPercentTimeline({
        ...match,
        ...summarise(match),
        captureSessionId: optionsRef.current.sessionId(),
        matchNumber: optionsRef.current.matchNumber,
      })
        .then(() => setProblem(null))
        .catch((err: unknown) => {
          const reason = err instanceof Error ? err.message : 'unknown error';
          setProblem(`Percents for the last match were not saved: ${reason}`);
        });
    }
  }, []);

  useEffect(() => {
    if (!live) return;
    const monitor = monitorRef.current;
    const tick = () => {
      if (document.hidden) return;
      try {
        const next = read(Date.now() / 1000);
        if (next) send(next.finished);
      } catch (err) {
        setProblem(err instanceof Error ? err.message : 'Percent reading failed');
      }
    };
    const timer = setInterval(tick, PERCENT_INTERVAL_SEC * 1000);
    return () => {
      clearInterval(timer);
      if (monitorRef.current === monitor) send(monitor.stop().finished);
    };
  }, [live, read, send]);

  const sampleAt = useCallback((at: number) => void read(at), [read]);
  const finish = useCallback(() => {
    const last = monitorRef.current.stop();
    setStatus(last);
    return last.finished;
  }, []);

  return { status, problem, sampleAt, finish, reset };
}
