// Runs the app's own percent monitor over one piece of a recording.
import { PercentMonitor, type FrameSource } from '../../src/capture/percentMonitor';
import { readMeter, type GreyImage, type MeterRead } from '../../src/capture/percentReader';
import type { MatchPercents, Sides } from '../../src/capture/percentTimeline';
import type { Piece } from './pieces';
import { cutRed, type QuadPx, type Strip } from './strip';

/** What the monitor saw in one frame, `t` seconds into the recording. */
export interface RawRead {
  readonly t: number;
  /** Straight from the digits, before the monitor's checks. */
  readonly percents: Sides<number | null>;
  /** Digits in the meter, readable or not. */
  readonly shows: Sides<boolean>;
  /** Null while the monitor is still looking for the meter. */
  readonly sharpness: Sides<number | null>;
  /** The percents the monitor let through. */
  readonly trusted: Sides<number | null>;
}

const round = (value: number, places: number) => Number(value.toFixed(places));

export class PieceReader {
  private readonly monitor: PercentMonitor;
  private readonly reads: RawRead[] = [];
  private crops: readonly GreyImage[] = [];
  private latest: [MeterRead | null, MeterRead | null] = [null, null];
  private readonly quad: QuadPx;
  private readonly startedAt: number;
  private readonly own: Pick<Piece, 'ownFromS' | 'ownToS'>;

  /** `startedAt` is when the recording began, in seconds since 1970. */
  constructor(quad: QuadPx, startedAt: number, own: Pick<Piece, 'ownFromS' | 'ownToS'>) {
    this.quad = quad;
    this.startedAt = startedAt;
    this.own = own;
    this.monitor = new PercentMonitor((crop) => {
      const read = readMeter(crop);
      this.latest[this.crops.indexOf(crop)] = read;
      return read;
    });
  }

  private owns(t: number): boolean {
    return t >= this.own.ownFromS && t < this.own.ownToS;
  }

  take(strip: Strip, t: number): void {
    const source: FrameSource = {
      redBoxes: (boxes, width, height) => {
        this.crops = boxes.map((box) => cutRed(strip, this.quad, box, width, height));
        return this.crops;
      },
    };
    this.latest = [null, null];
    const { percents: trusted } = this.monitor.sample(source, round(this.startedAt + t, 3));
    if (!this.owns(t)) return;
    const [a, b] = this.latest;
    const sharpness = (read: MeterRead | null) => read && round(read.sharpness, 3);
    this.reads.push({
      t: round(t, 3),
      percents: [a?.percent ?? null, b?.percent ?? null],
      shows: [(a?.sharpness ?? 0) > 0, (b?.sharpness ?? 0) > 0],
      sharpness: [sharpness(a), sharpness(b)],
      trusted,
    });
  }

  finish(): { matches: MatchPercents[]; reads: RawRead[] } {
    const { finished } = this.monitor.stop();
    const matches = finished.filter((m) => this.owns(m.startedAt - this.startedAt));
    return { matches, reads: this.reads };
  }
}
