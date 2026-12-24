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
  /** Meters read within the last few seconds. */
  readonly found: Sides<boolean>;
  /** Too soft to trust, so reads are being held back. */
  readonly blurry: boolean;
  readonly current: MatchPercents | null;
  readonly finished: readonly MatchPercents[];
}

/** Search again after this long without a read that can be trusted. */
const LOST_AFTER_SEC = 3;
/** Searching is slower than reading, so it runs less often. */
const SEARCH_EVERY_SEC = 0.3;
const SIGHTINGS_KEPT = 10;
// Sharp footage scores 0.93 or more at any TV size; wrong digits start to
// appear below about 0.89. Bright scenery can pull one meter down for a while,
// but blur and a nudged phone pull down both, so the better one decides.
const MIN_SHARPNESS = 0.91;
const SCORES_KEPT = 15;
const MIN_SCORES = 5;
/** A meter not seen for this long has no say in how sharp the picture is. */
const IN_VIEW_SEC = 1;
/** Catches a nudge at once, before the medians show it. */
const MIN_INSTANT_SHARPNESS = 0.88;

const NO_READ: MeterRead = { percent: null, sharpness: 0 };

interface MeterState {
  readonly box: MeterBox;
  /** The box came from a search. Until then reads are not trusted, because a
   *  box a few pixels out can turn one digit into another. */
  readonly settled: boolean;
  /** Last trusted read, or when the box was found. */
  readonly goodAt: number;
  /** Sharpness of the latest reads, and when the last digits were seen. */
  readonly scores: readonly number[];
  readonly shownAt: number;
  readonly sightings: readonly Sighting[];
}

const newMeter = (box: MeterBox): MeterState => ({
  box,
  settled: false,
  goodAt: -Infinity,
  scores: [],
  shownAt: -Infinity,
  sightings: [],
});

const newMeters = (): Sides<MeterState> => [
  newMeter(DEFAULT_BOXES[0]),
  newMeter(DEFAULT_BOXES[1]),
];

function median(values: readonly number[]): number {
  return [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)];
}

export class PercentMonitor {
  private meters = newMeters();
  private watch: PercentWatch = NEW_WATCH;
  private sampledAt = -Infinity;
  private searchedAt = -Infinity;
  /** Null until enough digits have been seen to tell. */
  private isSharp: boolean | null = null;
  private percents: Sides<number | null> = [null, null];
  private readonly read: (crop: GreyImage) => MeterRead;
  private readonly look: (patch: GreyImage) => Sighting | null;

  constructor(read = readMeter, look = sight) {
    this.read = read;
    this.look = look;
  }

  get status(): PercentStatus {
    return {
      percents: this.percents,
      found: [this.isFound(0), this.isFound(1)],
      blurry:
        this.isSharp === false &&
        this.meters.some((m) => this.sampledAt - m.shownAt <= IN_VIEW_SEC),
      current: this.watch.current,
      finished: this.watch.finished,
    };
  }

  /** Judges how sharp the picture is; see MIN_SHARPNESS. */
  private judge(at: number): void {
    const inView = this.meters.filter(
      (m) => at - m.shownAt <= IN_VIEW_SEC && m.scores.length >= MIN_SCORES,
    );
    if (inView.length === 0) return; // nothing to go by, so the last verdict stands
    this.isSharp = Math.max(...inView.map((m) => median(m.scores))) >= MIN_SHARPNESS;
  }

  private isFound(i: 0 | 1): boolean {
    return this.meters[i].settled && this.sampledAt - this.meters[i].goodAt <= LOST_AFTER_SEC;
  }

  /** Reads the current frame, taken at `at` seconds. */
  sample(source: FrameSource, at: number): PercentStatus {
    this.sampledAt = at;
    const digitsElsewhere = this.search(source, at);
    const boxes: Sides<MeterBox> = [this.meters[0].box, this.meters[1].box];
    const reads = source
      .redBoxes(boxes, CROP_WIDTH, CROP_HEIGHT)
      .map((crop, i) => (this.meters[i].settled ? this.read(crop) : NO_READ));

    const shows: Sides<boolean> = [reads[0].sharpness > 0, reads[1].sharpness > 0];
    const score = (i: 0 | 1): MeterState =>
      shows[i]
        ? {
            ...this.meters[i],
            shownAt: at,
            scores: [...this.meters[i].scores, reads[i].sharpness].slice(-SCORES_KEPT),
          }
        : this.meters[i];
    this.meters = [score(0), score(1)];

    this.judge(at);
    const isSoftNow =
      shows[0] &&
      shows[1] &&
      Math.max(reads[0].sharpness, reads[1].sharpness) < MIN_INSTANT_SHARPNESS;
    const trusted = this.isSharp === true && !isSoftNow;
    this.percents = trusted ? [reads[0].percent, reads[1].percent] : [null, null];
    const update = (i: 0 | 1): MeterState =>
      this.percents[i] === null
        ? this.meters[i]
        : { ...this.meters[i], goodAt: at, sightings: [] };
    this.meters = [update(0), update(1)];

    // A moved meter must not pass for a blank one, which would end the match.
    const canWatch = shows[0] || shows[1] || !digitsElsewhere;
    if (this.meters.every((m) => m.settled) && canWatch) {
      // A soft read may repeat the known percent but never change it.
      const known = (i: 0 | 1) =>
        this.percents[i] ??
        (reads[i].percent === this.watch.sides[i].percent ? reads[i].percent : null);
      this.watch = observe(this.watch, at, [known(0), known(1)], shows);
    }
    return this.status;
  }

  /** Looks for the meters afresh, keeping the match that is under way. */
  refind(): void {
    this.meters = newMeters();
    this.isSharp = null;
    this.percents = [null, null];
  }

  /** Closes a match still open when monitoring stops. */
  stop(): PercentStatus {
    this.watch = finish(this.watch);
    return this.status;
  }

  /** Searches for lost meters. True when the last search saw digits. */
  private search(source: FrameSource, at: number): boolean {
    const lost = this.meters.map((m) => !m.settled || at - m.goodAt > LOST_AFTER_SEC);
    const pending = () => this.meters.some((m, i) => lost[i] && m.sightings.length > 0);
    if (!lost.some(Boolean) || at - this.searchedAt < SEARCH_EVERY_SEC) return pending();
    this.searchedAt = at;
    const patches = source.redBoxes([wideBox(0), wideBox(1)], WIDE_WIDTH, WIDE_HEIGHT);
    const look = (i: 0 | 1): MeterState => {
      const meter = this.meters[i];
      if (!lost[i]) return meter;
      const seen = this.look(patches[i]);
      // Sightings from before a blank say nothing about where a meter is now.
      if (!seen) return { ...meter, sightings: [] };
      const sightings = [...meter.sightings, seen].slice(-SIGHTINGS_KEPT);
      const box = settle(sightings, i);
      return box
        ? { ...newMeter(box), settled: true, goodAt: at }
        : { ...meter, sightings };
    };
    const before = this.meters;
    this.meters = [look(0), look(1)];
    const moved = this.meters.some((m, i) => m.box !== before[i].box);
    if (moved) this.isSharp = null;
    return moved || pending();
  }
}
