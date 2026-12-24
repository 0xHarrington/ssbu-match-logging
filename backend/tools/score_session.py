"""Score stage detection on a recorded session against a truth table.

Reads every saved frame with the code the app uses and compares each match with
the truth. A match's own frames are left out of the stage references while it is
being scored. Reads are cached per prompt, model and reference file, so a re-run
costs nothing. See plans/011 for how the frames and the truth table are made.

    ANTHROPIC_API_KEY=... python tools/score_session.py FRAMES_DIR TRUTH.json
"""

from __future__ import annotations

import argparse
import hashlib
import json
import os
import sys
from collections import Counter
from collections.abc import Callable, Iterable, Mapping
from concurrent.futures import ThreadPoolExecutor, as_completed
from dataclasses import dataclass
from pathlib import Path
from typing import Any

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from match_tracker import MatchView, StageTracker  # noqa: E402
from stage_matcher import (  # noqa: E402
    BATTLEFIELD,
    REFS_PATH,
    SMALL_BATTLEFIELD,
    StageMatcher,
    StageReader,
)
from vision import VISION_MODEL, VisionExtractor  # noqa: E402
from vision_prompt import PLATFORM_PROMPT, build_prompt  # noqa: E402

WORKERS = 24
MAX_FAILED_READS = 0.02


@dataclass(frozen=True)
class Read:
    second: int
    screen_type: str
    stage: str | None


@dataclass(frozen=True)
class SeenMatch:
    start: int
    end: int
    stage: str | None
    confirmed: bool
    confirmed_stages: tuple[str, ...]
    first_confirmed: int | None
    skipped: bool


@dataclass(frozen=True)
class Verdict:
    truth: Mapping[str, Any]
    seen: tuple[SeenMatch, ...]

    @property
    def result(self) -> str:
        if not self.seen:
            return "missed"
        if len(self.seen) > 1:
            return "split"
        match = self.seen[0]
        if self.truth.get("throwaway"):
            return "skipped" if match.skipped else "kept"
        if match.skipped:
            return "dropped"
        if any(stage != self.truth["stage"] for stage in match.confirmed_stages):
            return "wrong"
        return "right" if match.confirmed else "unconfirmed"


def track(reads: Iterable[Read]) -> list[SeenMatch]:
    """Run reads through the live tracker and list the matches it saw."""
    tracker = StageTracker()
    seen: dict[int, SeenMatch] = {}
    for read in sorted(reads, key=lambda r: r.second):
        now = tracker.current("score")
        settled = now.in_match and now.stage_confirmed
        # Live, the platform check stops once the stage is confirmed.
        unasked = settled and read.stage in (BATTLEFIELD, SMALL_BATTLEFIELD)
        stage = None if unasked else read.stage
        view = tracker.observe("score", read.screen_type, stage)
        if read.screen_type == "gameplay":
            seen[view.number] = _extend(seen.get(view.number), view, read.second)
    return list(seen.values())


def _extend(match: SeenMatch | None, view: MatchView, second: int) -> SeenMatch:
    stages = match.confirmed_stages if match else ()
    first = match.first_confirmed if match else None
    if view.stage_confirmed and view.stage:
        stages = stages if view.stage in stages else (*stages, view.stage)
        first = second if first is None else first
    return SeenMatch(
        start=match.start if match else second,
        end=second,
        stage=view.stage,
        confirmed=view.stage_confirmed,
        confirmed_stages=stages,
        first_confirmed=first,
        skipped=view.too_short,
    )


def judge(
    seen: list[SeenMatch], truth: list[Mapping[str, Any]]
) -> tuple[list[Verdict], list[SeenMatch]]:
    """Pair matches by time overlap. Also returns detections with no real match."""

    def overlaps(match: SeenMatch, real: Mapping[str, Any]) -> bool:
        return match.start <= real["endS"] and match.end >= real["startS"]

    verdicts = [Verdict(t, tuple(m for m in seen if overlaps(m, t))) for t in truth]
    phantom = [m for m in seen if not any(overlaps(m, t) for t in truth)]
    return verdicts, phantom


def read_frames(
    frames: list[Path], read_one: Callable[[int, bytes], Read], cache: Path
) -> tuple[list[Read], list[str]]:
    """Read frames in parallel, skipping cached ones. Returns reads and errors."""
    lines = cache.read_text().splitlines() if cache.exists() else []
    done = {row["second"]: Read(**row) for row in map(json.loads, lines)}
    todo = [f for f in frames if int(f.stem) not in done]
    errors: list[str] = []

    with ThreadPoolExecutor(WORKERS) as pool, cache.open("a") as out:
        futures = {
            pool.submit(read_one, int(frame.stem), frame.read_bytes()): frame
            for frame in todo
        }
        for future in as_completed(futures):
            try:
                read = future.result()
            except Exception as exc:  # reported below, and fatal past the limit
                errors.append(f"{futures[future].name}: {exc}")
                continue
            done[read.second] = read
            out.write(json.dumps(read.__dict__) + "\n")
    wanted = {int(f.stem) for f in frames}
    return [r for second, r in done.items() if second in wanted], errors


def report(verdicts: list[Verdict], phantom: list[SeenMatch]) -> bool:
    for v in verdicts:
        if v.result not in ("right", "skipped"):
            seen = [(m.start, m.end, m.stage, m.confirmed_stages) for m in v.seen]
            print(f"  {v.result:12} match {v.truth['n']}: {v.truth['stage']} <- {seen}")
    for m in phantom:
        print(f"  phantom      {m.start}-{m.end}s {m.stage}")
    counts = Counter(v.result for v in verdicts)
    thrown = sum(bool(v.truth.get("throwaway")) for v in verdicts)
    real = len(verdicts) - thrown
    waits = sorted(
        v.seen[0].first_confirmed - v.truth["startS"]
        for v in verdicts
        if v.result == "right" and v.seen[0].first_confirmed is not None
    )
    share = counts["right"] / real
    print(
        f"{counts['right']}/{real} right ({share:.1%}), "
        f"{counts['wrong']} confirmed wrong, {len(phantom)} phantom"
    )
    print(f"{counts['skipped']}/{thrown} throwaways skipped")
    if waits:
        print(f"confirmed after {waits[len(waits) // 2]}s median, {waits[-1]}s worst")
    passed = share >= 0.95 and not counts["wrong"] and counts["skipped"] == thrown
    print("GATE PASSED" if passed else "GATE FAILED")
    return passed


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("frames", type=Path)
    parser.add_argument("truth", type=Path)
    parser.add_argument("--limit", type=int, help="only the first N frames")
    args = parser.parse_args()
    key = os.environ.get("ANTHROPIC_API_KEY")
    if not key:
        parser.error("ANTHROPIC_API_KEY is not set")
    characters = json.loads(
        (Path(__file__).resolve().parent.parent / "characters.json").read_text()
    )
    names = list(characters)
    truth = json.loads(args.truth.read_text())
    frames = sorted(args.frames.glob("*.jpg"))[: args.limit]
    extractor = VisionExtractor(key, lambda: names)
    reader = StageReader(StageMatcher.load(), extractor.platforms)

    def source(second: int) -> str | None:
        for m in truth["matches"]:
            if m["startS"] <= second <= m["endS"]:
                return f"{truth['video']}#{m['n']}"
        return None

    def read_one(second: int, jpeg: bytes) -> Read:
        screen = extractor.extract(jpeg).screen_type
        playing = screen == "gameplay"
        stage = reader.read(jpeg, skip_source=source(second)) if playing else None
        return Read(second, screen, stage)

    recipe = VISION_MODEL + build_prompt(names) + PLATFORM_PROMPT
    version = hashlib.sha256(recipe.encode() + REFS_PATH.read_bytes()).hexdigest()[:8]
    reads, errors = read_frames(
        frames, read_one, args.truth.with_suffix(f".reads-{version}.jsonl")
    )
    print(f"{len(reads)} reads, {len(errors)} failed")
    for error in errors[:3]:
        print(f"  {error[:300]}")
    if not frames or len(errors) > MAX_FAILED_READS * len(frames):
        print("too many failed reads to score")
        return 2
    last = max(int(f.stem) for f in frames)
    matches = [m for m in truth["matches"] if m["endS"] <= last]
    return 0 if report(*judge(track(reads), matches)) else 1


if __name__ == "__main__":
    sys.exit(main())
