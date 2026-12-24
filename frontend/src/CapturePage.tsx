// CapturePage — live monitor for a TV filmed by a propped phone or iPad
// (plans/011; the confirm flow dates from plans/010).
//
// The TV corners are marked once, every sample is straightened to a flat 16:9
// picture, and one frame goes to the backend every few seconds. The backend
// works out where matches start and end and which stage is being played.
// A recording can stand in for the camera; replays are read-only and never
// reach the match log. Nothing is logged until a human taps Confirm.
import { useCallback, useEffect, useRef, useState } from 'react';
import type { ChangeEvent, CSSProperties } from 'react';
import { ApiError, getCharacters, getVisionPending, postVisionKeyframe } from './lib/api';
import ConfirmCard from './capture/ConfirmCard';
import CornerCalibrator from './capture/CornerCalibrator';
import PercentReadout from './capture/PercentReadout';
import StageReadout from './capture/StageReadout';
import {
  DEFAULT_QUAD,
  isUsableQuad,
  parseQuad,
  quadWidthPx,
  type Quad,
} from './capture/homography';
import { recordMatch, type SeenMatch } from './capture/matchHistory';
import { Rectifier } from './capture/rectifier';
import { formatClock, replayTimes, seekTo } from './capture/replay';
import { usePercentMonitor } from './capture/usePercentMonitor';
import { EMPTY_USAGE, type CharacterUsage } from './session/characterOrder';
import type { VisionKeyframeResult, VisionMatchState, VisionPendingMatch } from './types';

const SAMPLE_INTERVAL_SEC = 5;
// Percents change faster than the stage, so a replay stops here in between.
const PERCENT_REPLAY_STEP_SEC = 0.2;
const PENDING_POLL_MS = 3000;
// Half of the game's own 1920 px. Below this, small text is unlikely to read.
const MIN_TV_WIDTH_PX = 960;
const MAX_REPLAY_FAILURES = 3;
// Height taken by the app header and page title above the preview.
const CHROME_PX = 130;
const QUAD_KEY = 'capture.quad';
const SIDE_KEY = 'capture.mattSide';

type MattSide = 'left' | 'right';
type Source = { kind: 'camera' } | { kind: 'file'; file: File; url: string };

interface ReplayRead {
  t: number;
  screenType?: string;
  match?: VisionMatchState;
  error?: string;
}

interface WakeLockSentinelLike {
  release: () => Promise<void>;
}
type WakeLockNavigator = Navigator & {
  wakeLock?: { request: (type: 'screen') => Promise<WakeLockSentinelLike> };
};

const newSessionId = () =>
  typeof crypto.randomUUID === 'function' ? crypto.randomUUID() : `cap-${Date.now()}`;

/** Errors no later frame can get past: vision not set up, or budget spent. */
const isFatal = (err: unknown): err is ApiError =>
  err instanceof ApiError && (err.status === 429 || err.status === 503);

const messageOf = (err: unknown) => (err instanceof Error ? err.message : 'Read failed');

const primaryButton = (active: boolean): CSSProperties => ({
  flex: 1.6,
  background: active ? 'var(--aqua)' : 'var(--card)',
  border: active ? 'none' : '1px solid var(--border-light)',
  borderRadius: 14,
  padding: 14,
  color: active ? '#1b1817' : 'var(--fg)',
  fontWeight: 700,
  fontSize: 15,
  cursor: 'pointer',
  fontFamily: 'var(--font-display)',
});

export default function CapturePage() {
  const videoRef = useRef<HTMLVideoElement>(null);
  const rectifierRef = useRef<Rectifier | null>(null);
  const wakeLockRef = useRef<WakeLockSentinelLike | null>(null);
  const sessionIdRef = useRef(newSessionId());
  const inFlightRef = useRef(false);
  const runIdRef = useRef(0); // bumped on stop, so a running replay notices
  const replayReadsRef = useRef<ReplayRead[]>([]);

  const [source, setSource] = useState<Source | null>(null);
  const [frameSize, setFrameSize] = useState<{ w: number; h: number } | null>(null);
  const [quad, setQuad] = useState<Quad>(
    () => parseQuad(localStorage.getItem(QUAD_KEY)) ?? DEFAULT_QUAD,
  );
  const [running, setRunning] = useState(false);
  const [progress, setProgress] = useState<{ t: number; total: number } | null>(null);
  const [replayDone, setReplayDone] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [lastScreen, setLastScreen] = useState<string | null>(null);
  const [callsToday, setCallsToday] = useState<number | null>(null);
  const [matches, setMatches] = useState<readonly SeenMatch[]>([]);
  const [pending, setPending] = useState<VisionPendingMatch[]>([]);
  const [characters, setCharacters] = useState<string[]>([]);
  const [charUsage, setCharUsage] = useState<CharacterUsage>(EMPTY_USAGE);
  const [mattSide, setMattSide] = useState<MattSide>(
    () => (localStorage.getItem(SIDE_KEY) as MattSide) || 'left',
  );

  const live = running && source?.kind === 'camera';
  const percents = usePercentMonitor({
    videoRef,
    quad,
    live,
    sessionId: () => sessionIdRef.current,
    matchNumber: matches[matches.length - 1]?.number ?? null,
  });
  const { sampleAt: samplePercents, reset: resetPercents, percentsNow } = percents;

  const usable = isUsableQuad(quad);
  const quadRef = useRef(quad);
  quadRef.current = quad;
  const mattSideRef = useRef(mattSide);
  mattSideRef.current = mattSide;

  useEffect(() => localStorage.setItem(SIDE_KEY, mattSide), [mattSide]);
  useEffect(() => {
    if (usable) localStorage.setItem(QUAD_KEY, JSON.stringify(quad));
  }, [quad, usable]);

  // Roster + per-player pick counts for the confirm card's character pickers,
  // which list each player's most-played fighters first.
  useEffect(() => {
    getCharacters()
      .then((r) => {
        setCharacters(r.all_characters);
        setCharUsage({ Shayne: r.shayne ?? {}, Matt: r.matt ?? {} });
      })
      .catch(() => {
        setCharacters([]);
        setCharUsage(EMPTY_USAGE);
      });
  }, []);

  const refreshPending = useCallback(() => {
    getVisionPending()
      .then(setPending)
      .catch(() => {
        /* poll failures are transient; keep the last list */
      });
  }, []);

  // Confirm cards should surface even if capture isn't running on this device.
  useEffect(() => {
    refreshPending();
    const t = setInterval(refreshPending, PENDING_POLL_MS);
    return () => clearInterval(t);
  }, [refreshPending]);

  /** Straightens the current picture, sends it, and records the answer. */
  const readFrame = useCallback(
    async (at: number, dryRun: boolean): Promise<VisionKeyframeResult> => {
      const video = videoRef.current;
      if (!video) throw new Error('No video');
      if (!rectifierRef.current || rectifierRef.current.lost) {
        rectifierRef.current = new Rectifier();
      }
      const sessionId = sessionIdRef.current;
      const shown = percentsNow();
      const blob = await rectifierRef.current.toJpeg(video, quadRef.current);
      const res = await postVisionKeyframe(blob, {
        captureSessionId: sessionId,
        mattSide: mattSideRef.current,
        percents: shown,
        dryRun,
      });
      // A late answer from a run that has since been reset.
      if (sessionIdRef.current !== sessionId) return res;
      setLastScreen(res.screenType);
      setCallsToday(res.callsToday);
      setMatches((seen) => recordMatch(seen, res.match, res.card, at));
      return res;
    },
    [percentsNow],
  );

  const releaseWakeLock = useCallback(() => {
    void wakeLockRef.current?.release().catch(() => undefined);
    wakeLockRef.current = null;
  }, []);

  const acquireWakeLock = useCallback(async () => {
    try {
      const nav = navigator as WakeLockNavigator;
      wakeLockRef.current = (await nav.wakeLock?.request('screen')) ?? null;
    } catch {
      /* unsupported or denied — the on-screen hint covers it */
    }
  }, []);

  const stop = useCallback(() => {
    runIdRef.current += 1;
    setRunning(false);
    setProgress(null);
    releaseWakeLock();
  }, [releaseWakeLock]);

  const closeSource = useCallback(() => {
    stop();
    const video = videoRef.current;
    if (video) {
      (video.srcObject as MediaStream | null)?.getTracks().forEach((t) => t.stop());
      video.srcObject = null;
      video.removeAttribute('src');
      video.load();
    }
    setSource((old) => {
      if (old?.kind === 'file') URL.revokeObjectURL(old.url);
      return null;
    });
    setFrameSize(null);
  }, [stop]);

  // Turn the camera off when leaving the page.
  useEffect(() => closeSource, [closeSource]);

  const resetReadings = () => {
    resetPercents(); // first: an open match still belongs to the old session
    sessionIdRef.current = newSessionId();
    replayReadsRef.current = [];
    setMatches([]);
    setLastScreen(null);
    setReplayDone(false);
    setProblem(null);
  };

  const openCamera = async () => {
    setProblem(null);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: 'environment',
          width: { ideal: 1920 },
          height: { ideal: 1080 },
        },
        audio: false,
      });
      const video = videoRef.current;
      if (!video) return;
      video.srcObject = stream;
      await video.play();
      setSource({ kind: 'camera' });
    } catch (err) {
      setProblem(
        err instanceof Error && err.name === 'NotAllowedError'
          ? 'Camera permission denied. Allow camera access and try again.'
          : 'Could not open the camera on this device.',
      );
    }
  };

  const openFile = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    const video = videoRef.current;
    if (!file || !video) return;
    closeSource();
    resetReadings();
    const url = URL.createObjectURL(file);
    video.src = url;
    setSource({ kind: 'file', file, url });
  };

  const runReplay = useCallback(async () => {
    const video = videoRef.current;
    if (!video) return;
    const runId = runIdRef.current;
    const sessionId = sessionIdRef.current;
    let failures = 0;
    for (const t of replayTimes(video.duration, SAMPLE_INTERVAL_SEC)) {
      if (runIdRef.current !== runId) break;
      setProgress({ t, total: video.duration });
      try {
        await seekTo(video, t);
        const res = await readFrame(t, true);
        replayReadsRef.current.push({ t, screenType: res.screenType, match: res.match });
        failures = 0;
      } catch (err) {
        failures += 1;
        replayReadsRef.current.push({ t, error: messageOf(err) });
        if (isFatal(err) || failures >= MAX_REPLAY_FAILURES) {
          setProblem(`Replay stopped at ${formatClock(t)}: ${messageOf(err)}`);
          break;
        }
      }
      // Percents need no server, so they go on when a read above has failed.
      const next = Math.min(t + SAMPLE_INTERVAL_SEC, video.duration);
      try {
        for (let p = t; p < next && runIdRef.current === runId; p += PERCENT_REPLAY_STEP_SEC) {
          await seekTo(video, p);
          samplePercents(p);
        }
      } catch (err) {
        setProblem(`Percents skipped at ${formatClock(t)}: ${messageOf(err)}`);
      }
    }
    // Stopping early still leaves the reads so far to download.
    if (sessionIdRef.current === sessionId) setReplayDone(true);
    if (runIdRef.current === runId) stop();
  }, [readFrame, samplePercents, stop]);

  const start = () => {
    resetReadings();
    setRunning(true);
    void acquireWakeLock();
    if (source?.kind === 'file') void runReplay();
  };

  // Live sampling. One read at a time, so answers arrive in order.
  useEffect(() => {
    if (!live) return;
    const sample = async () => {
      if (inFlightRef.current || document.hidden) return;
      inFlightRef.current = true;
      try {
        const res = await readFrame(Date.now() / 1000, false);
        setProblem(null);
        if (res.pendingCount > 0) refreshPending();
      } catch (err) {
        setProblem(messageOf(err));
        if (isFatal(err)) stop();
      } finally {
        inFlightRef.current = false;
      }
    };
    void sample();
    const t = setInterval(() => void sample(), SAMPLE_INTERVAL_SEC * 1000);
    return () => clearInterval(t);
  }, [live, readFrame, refreshPending, stop]);

  // The browser drops the wake lock whenever the page is hidden.
  useEffect(() => {
    const onVisible = () => {
      if (!document.hidden && running) void acquireWakeLock();
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, [running, acquireWakeLock]);

  const downloadReplay = () => {
    if (source?.kind !== 'file') return;
    const report = {
      file: source.file.name,
      fileLastModified: source.file.lastModified,
      durationSec: videoRef.current?.duration ?? null,
      intervalSec: SAMPLE_INTERVAL_SEC,
      quad,
      matches,
      reads: replayReadsRef.current,
      percents: percents.finish(),
    };
    const url = URL.createObjectURL(
      new Blob([JSON.stringify(report, null, 2)], { type: 'application/json' }),
    );
    const link = document.createElement('a');
    link.href = url;
    link.download = `${source.file.name.replace(/\.[^.]+$/, '')}-replay.json`;
    link.click();
    URL.revokeObjectURL(url);
  };

  const aspect = frameSize ? frameSize.w / frameSize.h : 16 / 9;
  const tvWidth = frameSize ? Math.round(quadWidthPx(quad, frameSize.w, frameSize.h)) : null;
  const tvTooSmall = usable && tvWidth !== null && tvWidth < MIN_TV_WIDTH_PX;
  const activeCard = pending[0] ?? null;

  let hint = 'Prop the phone sideways so the TV fills the picture, then open the camera.';
  if (source && !usable) hint = 'Drag the rings back onto the four corners of the TV picture.';
  else if (source && tvTooSmall)
    hint = `The TV is only ${tvWidth} px wide here, so small text may not read. Move closer or turn the phone sideways.`;
  else if (source && !running) hint = 'Drag the four rings onto the corners of the TV picture, then start.';
  else if (source?.kind === 'file') hint = 'Replays only read the video. Nothing is logged.';
  else if (source)
    hint = `Reading the screen every ${SAMPLE_INTERVAL_SEC} seconds. Matches are logged only after you confirm them.`;

  return (
    <div style={{ maxWidth: 1080, margin: '0 auto', padding: '14px 16px 40px' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 14 }}>
        <span
          style={{
            width: 9,
            height: 9,
            borderRadius: '50%',
            background: running ? 'var(--aqua)' : 'var(--gray)',
            boxShadow: running ? '0 0 8px var(--aqua)' : undefined,
          }}
        />
        <h1
          style={{
            fontSize: 22,
            fontWeight: 700,
            color: 'var(--fg-light)',
            fontFamily: 'var(--font-display)',
            margin: 0,
          }}
        >
          Auto Capture
        </h1>
        {callsToday !== null && (
          <span
            style={{ fontFamily: 'var(--font-mono)', fontSize: 11, color: 'var(--gray)', marginLeft: 'auto' }}
          >
            {callsToday} reads today
          </span>
        )}
      </div>

      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0 16px', alignItems: 'flex-start' }}>
      {/* The box takes the video's own shape, so corner positions map 1:1. Its
          width is capped by screen height, so a phone held sideways shows the
          whole picture with the controls beside it. */}
      <div
        style={{
          position: 'relative',
          flex: '1 1 420px',
          minWidth: 'min(100%, 300px)',
          maxWidth: `calc((100dvh - ${CHROME_PX}px) * ${aspect})`,
          aspectRatio: aspect,
          borderRadius: 16,
          overflow: 'hidden',
          background: 'var(--deep2)',
          border: '1px solid var(--line)',
          marginBottom: 12,
        }}
      >
        <video
          ref={videoRef}
          playsInline
          muted
          preload="auto"
          onLoadedMetadata={(e) =>
            setFrameSize({ w: e.currentTarget.videoWidth, h: e.currentTarget.videoHeight })
          }
          onResize={(e) =>
            // Fires when the phone is rotated mid-stream.
            setFrameSize({ w: e.currentTarget.videoWidth, h: e.currentTarget.videoHeight })
          }
          onError={() => {
            if (videoRef.current?.getAttribute('src')) {
              setProblem('This browser could not read that video.');
            }
          }}
          style={{ width: '100%', height: '100%', display: source ? 'block' : 'none' }}
        />
        {source && <CornerCalibrator quad={quad} usable={usable} onChange={setQuad} />}
        {running && (
          <span
            style={{
              position: 'absolute',
              bottom: 10,
              left: '50%',
              transform: 'translateX(-50%)',
              whiteSpace: 'nowrap',
              fontFamily: 'var(--font-mono)',
              fontSize: 10,
              color: 'var(--fg)',
              background: 'rgba(12,10,9,0.72)',
              borderRadius: 8,
              padding: '4px 8px',
              pointerEvents: 'none',
            }}
          >
            {progress ? `${formatClock(progress.t)} / ${formatClock(progress.total)} · ` : ''}
            {lastScreen ? `saw: ${lastScreen.replace('_', ' ')}` : 'reading…'}
          </span>
        )}
      </div>

      <div style={{ flex: '1 1 240px', minWidth: 0 }}>
      <div style={{ fontSize: 13, color: 'var(--gray)', lineHeight: 1.5, marginBottom: 12 }}>
        {hint}
      </div>

      <div style={{ display: 'flex', gap: 10, marginBottom: 12 }}>
        {!source && (
          <>
            <button onClick={() => void openCamera()} style={primaryButton(true)}>
              Open camera
            </button>
            <label style={{ ...primaryButton(false), flex: 1, textAlign: 'center' }}>
              Replay a video
              <input type="file" accept="video/*" onChange={openFile} style={{ display: 'none' }} />
            </label>
          </>
        )}
        {source && (
          <>
            <button
              onClick={running ? stop : start}
              disabled={!running && !usable}
              style={{ ...primaryButton(!running), opacity: !running && !usable ? 0.5 : 1 }}
            >
              {running ? 'Stop' : source.kind === 'file' ? 'Start replay' : 'Start monitoring'}
            </button>
            {!running && replayDone && (
              <button onClick={downloadReplay} style={{ ...primaryButton(false), flex: 1 }}>
                Download results
              </button>
            )}
            {!running && (
              <button onClick={closeSource} style={{ ...primaryButton(false), flex: 1 }}>
                Close
              </button>
            )}
          </>
        )}
      </div>

      {source?.kind === 'camera' && (
        <div style={{ fontSize: 12, color: 'var(--gray)', marginBottom: 6 }}>
          Sides come from the names on screen. This is used only when they can't be read:
        </div>
      )}
      {source?.kind === 'camera' && (
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: '1fr 1fr',
            border: '1px solid var(--line)',
            borderRadius: 14,
            overflow: 'hidden',
            marginBottom: 12,
          }}
        >
          {(['left', 'right'] as const).map((side) => (
            <button
              key={side}
              onClick={() => setMattSide(side)}
              title={`Matt plays on the ${side} side (P${side === 'left' ? 1 : 2})`}
              style={{
                border: 'none',
                cursor: 'pointer',
                padding: 10,
                fontSize: 12,
                fontWeight: 600,
                fontFamily: 'var(--font-display)',
                background: mattSide === side ? 'var(--matt)' : 'var(--card)',
                color: mattSide === side ? '#1b1817' : 'var(--gray)',
              }}
            >
              Matt {side}
            </button>
          ))}
        </div>
      )}

      {problem && (
        <div
          role="alert"
          style={{
            background: 'var(--card)',
            border: '1px solid var(--red, #fb4934)',
            borderRadius: 12,
            padding: '10px 12px',
            fontSize: 13,
            color: 'var(--fg)',
            marginBottom: 12,
          }}
        >
          {problem}
        </div>
      )}

      {(running || replayDone) && (
        <PercentReadout status={percents.status} problem={percents.problem} />
      )}

      <StageReadout
        matches={matches}
        timeline={source?.kind === 'file' ? 'recording' : 'clock'}
      />
      </div>
      </div>

      {activeCard && (
        <ConfirmCard
          key={activeCard.id}
          item={activeCard}
          characters={characters}
          charUsage={charUsage}
          onDone={refreshPending}
        />
      )}
    </div>
  );
}
