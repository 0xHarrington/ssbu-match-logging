// Runs the percent reader on a stream of video frames: finds the meters, reads
// them, checks the picture is sharp enough, and builds the match timelines.
import {
  DEFAULT_BOXES,
  settle,
  sight,
  wideBox,
  WIDE_HEIGHT,
  WIDE_WIDTH,
  type MeterBox,
  type Sighting,
} from './meterLock';
import { CROP_HEIGHT, CROP_WIDTH, readMeter, type GreyImage, type MeterRead } from './percentReader';
import {
  finish,
  NEW_WATCH,
  observe,
  type MatchPercents,
  type PercentWatch,
  type Sides,
} from './percentTimeline';

/** Hands over the red channel of picture boxes from the current frame. */
export interface FrameSource {
  redBoxes(boxes: Sides<MeterBox>, width: number, height: number): readonly GreyImage[];
}

export interface PercentStatus {
  /** What the meters show now, or null when they cannot be read. */
  readonly percents: Sides<number | null>;
  readonly found: Sides<boolean>;
  /** Too soft to trust, so reads are being held back. */
  readonly blurry: boolean;
  readonly current: MatchPercents | null;
  readonly finished: readonly MatchPercents[];
}

/** Search again after this long without reading a meter. */
const LOST_AFTER_SEC = 3;
/** Searching is slower than reading, so it runs less often. */
const SEARCH_EVERY_SEC = 0.3;
const SIGHTINGS_KEPT = 10;
// Sharp footage scores 0.93 or more at any TV size; wrong digits start to
// appear below about 0.89.
const MIN_SHARPNESS = 0.91;
const SHARPNESS_READS = 30;
const MIN_SHARPNESS_READS = 10;

const NO_READ: MeterRead = { percent: null, sharpness: 0 };

interface MeterState {
  readonly box: MeterBox;
  /** The box came from a search. Until then reads are not trusted, because a
   *  box a few pixels out can turn one digit into another. */
  readonly settled: boolean;
  readonly lastReadAt: number;
  readonly sightings: readonly Sighting[];
}

const newMeter = (box: MeterBox): MeterState => ({
  box,
  settled: false,
  lastReadAt: -Infinity,
  sightings: [],
});

function median(values: readonly number[]): number {
  return [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)];
}

export class PercentMonitor {
  private meters: Sides<MeterState> = [newMeter(DEFAULT_BOXES[0]), newMeter(DEFAULT_BOXES[1])];
  private watch: PercentWatch = NEW_WATCH;
  private sharpness: readonly number[] = [];
  private lastSearchAt = -Infinity;
  private percents: Sides<number | null> = [null, null];

  get status(): PercentStatus {
    return {
      percents: this.percents,
      found: [this.meters[0].settled, this.meters[1].settled],
      blurry: this.blurry,
      current: this.watch.current,
      finished: this.watch.finished,
    };
  }

  private get blurry(): boolean {
    return (
      this.sharpness.length >= MIN_SHARPNESS_READS && median(this.sharpness) < MIN_SHARPNESS
    );
  }

  /** Reads the current frame, taken at `at` seconds. */
  sample(source: FrameSource, at: number): PercentStatus {
    this.search(source, at);
    const boxes: Sides<MeterBox> = [this.meters[0].box, this.meters[1].box];
    const reads = source
      .redBoxes(boxes, CROP_WIDTH, CROP_HEIGHT)
      .map((crop, i) => (this.meters[i].settled ? readMeter(crop) : NO_READ));

    const scores = reads.map((r) => r.sharpness).filter((score) => score > 0);
    this.sharpness = [...this.sharpness, ...scores].slice(-SHARPNESS_READS);
    const after = (i: 0 | 1): MeterState =>
      reads[i].percent === null
        ? this.meters[i]
        : { ...this.meters[i], lastReadAt: at, sightings: [] };
    this.meters = [after(0), after(1)];

    const trusted = !this.blurry;
    this.percents = trusted ? [reads[0].percent, reads[1].percent] : [null, null];
    this.watch = observe(this.watch, at, this.percents);
    return this.status;
  }

  /** Closes a match still open when monitoring stops. */
  stop(): PercentStatus {
    this.watch = finish(this.watch);
    return this.status;
  }

  private search(source: FrameSource, at: number): void {
    const lost = this.meters.map((m) => at - m.lastReadAt > LOST_AFTER_SEC);
    if (!lost.some(Boolean) || at - this.lastSearchAt < SEARCH_EVERY_SEC) return;
    this.lastSearchAt = at;
    const patches = source.redBoxes([wideBox(0), wideBox(1)], WIDE_WIDTH, WIDE_HEIGHT);
    const look = (i: 0 | 1): MeterState => {
      const meter = this.meters[i];
      if (!lost[i]) return meter;
      const seen = sight(patches[i]);
      if (!seen) return meter;
      const sightings = [...meter.sightings, seen].slice(-SIGHTINGS_KEPT);
      const box = settle(sightings, i);
      return box
        ? { ...meter, box, settled: true, sightings: [] }
        : { ...meter, sightings };
    };
    this.meters = [look(0), look(1)];
  }
}

