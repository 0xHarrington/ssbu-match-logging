// Steps through a recording at the live sampling interval. Seeking instead of
// playing means every run reads the same moments, however slow the server is.

export function replayTimes(durationSec: number, intervalSec: number): number[] {
  if (!Number.isFinite(durationSec) || durationSec <= 0 || intervalSec <= 0) return [];
  const count = Math.ceil(durationSec / intervalSec);
  return Array.from({ length: count }, (_, i) => i * intervalSec);
}

export function seekTo(video: HTMLVideoElement, timeSec: number): Promise<void> {
  return new Promise((resolve, reject) => {
    const cleanup = () => {
      video.removeEventListener('seeked', onSeeked);
      video.removeEventListener('error', onError);
    };
    const onSeeked = () => {
      cleanup();
      resolve();
    };
    const onError = () => {
      cleanup();
      reject(new Error('This browser could not read the video'));
    };
    video.addEventListener('seeked', onSeeked);
    video.addEventListener('error', onError);
    video.currentTime = timeSec;
  });
}

export function formatClock(sec: number): string {
  const total = Math.floor(sec);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = String(total % 60).padStart(2, '0');
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${s}` : `${m}:${s}`;
}
