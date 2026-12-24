"""Build percentTemplates.json, the digit shapes the percent reader matches.

    python tools/build_percent_templates.py VIDEO [LABELS.json]

percent_labels.json lists moments of a recording whose damage meters were read
by eye. Each labelled digit is cut out, the cuts of one digit are lined up with
each other, and their median becomes its template. Pixels that change from cut
to cut (the scenery behind the meter) get little weight. The browser does the
reading (frontend/src/capture/percentReader.ts). See plans/012.
"""

from __future__ import annotations

import base64
import json
import subprocess
import sys
from collections.abc import Sequence
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass
from pathlib import Path
from typing import Any

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parent))

from build_stage_refs import HLG_A, HLG_B, HLG_C, LUMA_2020, TO_709  # noqa: E402

LABELS_PATH = Path(__file__).resolve().parent / "percent_labels.json"
OUT_PATH = (
    Path(__file__).resolve().parents[2] / "frontend/src/capture/percentTemplates.json"
)
VIDEO_WIDTH = 1920
# Rows of the video that hold the meters; only these are converted.
STRIP_TOP, STRIP_HEIGHT = 520, 300
FRAME_SIZE = (1280, 720)
# Each meter's crop in the straightened frame, player 1 then player 2.
CROP_ORIGINS = ((330, 596), (815, 596))
CROP_SIZE = (150, 84)
# Signal level treated as white. Shapes matter here, not exact brightness.
HLG_WHITE = 0.9
ALIGN_PASSES = 3
# Floor on a pixel's spread, so no single steady pixel dominates.
STEADY = 0.12
MIN_CUTS = 4


@dataclass(frozen=True)
class Shape:
    """Size of a digit cut and how finely it is sampled and searched."""

    width: int
    height: int
    step: int
    shifts_x: tuple[int, ...]
    shifts_y: tuple[int, ...]


BIG = Shape(38, 54, 2, (-4, -2, 0, 2, 4), (-2, 0, 2))
SMALL = Shape(18, 24, 1, (-2, -1, 0, 1, 2), (-1, 0, 1))
SLOTS = {
    "hundreds": (BIG, 9, 13),
    "tens": (BIG, 41, 13),
    "ones": (BIG, 73, 13),
    "tenths": (SMALL, 104, 39),
}


@dataclass(frozen=True)
class Cut:
    crop: np.ndarray
    slot: str
    digit: int


def homography(quad: Sequence[Sequence[float]]) -> np.ndarray:
    """Matrix from straightened frame pixels to video pixels."""
    w, h = FRAME_SIZE
    rows, values = [], []
    corners = zip([(0, 0), (w, 0), (w, h), (0, h)], quad, strict=True)
    for (x, y), (u, v) in corners:
        rows.append([x, y, 1, 0, 0, 0, -u * x, -u * y])
        rows.append([0, 0, 0, x, y, 1, -v * x, -v * y])
        values += [u, v]
    solution = np.linalg.solve(np.array(rows, float), np.array(values, float))
    return np.append(solution, 1).reshape(3, 3)


def grab(video: Path, second: float) -> np.ndarray:
    """The meter strip of one video frame as HDR signal, 0 to 1."""
    w, h = VIDEO_WIDTH, STRIP_HEIGHT
    command = ["ffmpeg", "-v", "error", "-nostdin", "-hwaccel", "auto"]
    command += ["-ss", str(second), "-i", str(video), "-frames:v", "1", "-vf"]
    command += [
        f"crop={w}:{h}:0:{STRIP_TOP},"
        "scale=in_color_matrix=bt2020:in_range=tv,format=rgb48le"
    ]
    command += ["-f", "rawvideo", "-"]
    raw = subprocess.run(command, capture_output=True, check=True).stdout
    return np.frombuffer(raw, np.uint16).reshape(h, w, 3).astype(np.float32) / 65535


def red_channel(signal: np.ndarray) -> np.ndarray:
    """HDR signal to the red an ordinary screen would show, 0 to 1."""

    def light(e: np.ndarray) -> np.ndarray:
        return np.where(e <= 0.5, e**2 / 3, (np.exp((e - HLG_C) / HLG_A) + HLG_B) / 12)

    scene = light(signal)
    luma = (scene * LUMA_2020).sum(axis=-1, keepdims=True)
    white = float(light(np.array(HLG_WHITE))) ** 1.2
    linear = scene * np.maximum(luma, 1e-6) ** 0.2 @ TO_709[0] / white
    return np.clip(linear, 0, 1) ** (1 / 2.2)


def meter_crop(strip: np.ndarray, to_video: np.ndarray, side: int) -> np.ndarray:
    """Straighten one meter, sampling between pixels."""
    x0, y0 = CROP_ORIGINS[side]
    w, h = CROP_SIZE
    grid = np.stack(np.meshgrid(np.arange(w) + x0, np.arange(h) + y0), axis=-1)
    points = np.concatenate([grid, np.ones((h, w, 1))], axis=-1) @ to_video.T
    x = points[..., 0] / points[..., 2]
    y = points[..., 1] / points[..., 2] - STRIP_TOP
    left, top = np.floor(x).astype(int), np.floor(y).astype(int)
    fx, fy = (x - left)[..., None], (y - top)[..., None]
    upper = strip[top, left] * (1 - fx) + strip[top, left + 1] * fx
    lower = strip[top + 1, left] * (1 - fx) + strip[top + 1, left + 1] * fx
    return red_channel(upper * (1 - fy) + lower * fy).astype(np.float32)


def cuts_for(label: dict[str, Any], crop: np.ndarray) -> list[Cut]:
    if "tenths" in label:
        return [Cut(crop, "tenths", int(label["tenths"]))]
    whole, tenths = label["percent"].split(".")
    slots = zip(("ones", "tens", "hundreds"), reversed(whole), strict=False)
    return [Cut(crop, "tenths", int(tenths))] + [
        Cut(crop, slot, int(digit)) for slot, digit in slots
    ]


def window(cut: Cut, dx: int = 0, dy: int = 0) -> np.ndarray:
    shape, x, y = SLOTS[cut.slot]
    rows = slice(y + dy, y + dy + shape.height, shape.step)
    columns = slice(x + dx, x + dx + shape.width, shape.step)
    return cut.crop[rows, columns].reshape(-1)


def average(windows: Sequence[np.ndarray]) -> tuple[np.ndarray, np.ndarray]:
    stack = np.stack(windows)
    weight = 1 / (STEADY + stack.std(axis=0)) ** 2
    return np.median(stack, axis=0), weight / weight.max()


def likeness(x: np.ndarray, template: tuple[np.ndarray, np.ndarray]) -> float:
    """Weighted correlation, 1 for an exact match whatever the brightness."""
    shape, weight = template
    w = weight / weight.sum()
    dx, dt = x - (w * x).sum(), shape - (w * shape).sum()
    spread = np.sqrt((w * dx**2).sum() * (w * dt**2).sum())
    return float((w * dx * dt).sum() / (spread + 1e-6))


def best_window(cut: Cut, template: tuple[np.ndarray, np.ndarray]) -> np.ndarray:
    shape = SLOTS[cut.slot][0]
    options = [window(cut, dx, dy) for dy in shape.shifts_y for dx in shape.shifts_x]
    return max(options, key=lambda x: likeness(x, template))


def build(cuts: Sequence[Cut], shape: Shape) -> list[tuple[np.ndarray, np.ndarray]]:
    """One (template, weight) per digit 0 to 9."""
    templates = []
    for digit in range(10):
        mine = [c for c in cuts if SLOTS[c.slot][0] == shape and c.digit == digit]
        if len(mine) < MIN_CUTS:
            raise ValueError(f"digit {digit} has {len(mine)} labels, needs {MIN_CUTS}")
        template = average([window(c) for c in mine])
        for _ in range(ALIGN_PASSES):
            template = average([best_window(c, template) for c in mine])
        templates.append(template)
    return templates


def encode(values: np.ndarray) -> str:
    levels = np.clip(values * 255, 0, 255).round().astype(np.uint8)
    return base64.b64encode(levels.tobytes()).decode()


def to_json(big: list[Any], small: list[Any]) -> dict[str, Any]:
    def digits(shape: Shape, templates: list[Any]) -> dict[str, Any]:
        return {
            "width": len(range(0, shape.width, shape.step)),
            "height": len(range(0, shape.height, shape.step)),
            "step": shape.step,
            "shiftsX": shape.shifts_x,
            "shiftsY": shape.shifts_y,
            "shapes": [encode(t) for t, _ in templates],
            "weights": [encode(w) for _, w in templates],
        }

    return {
        "cropOrigins": CROP_ORIGINS,
        "cropSize": CROP_SIZE,
        "slots": {name: [x, y] for name, (_, x, y) in SLOTS.items()},
        "big": digits(BIG, big),
        "small": digits(SMALL, small),
    }


def main(args: list[str]) -> int:
    if not 1 <= len(args) <= 2:
        print(__doc__)
        return 2
    labels = json.loads(Path(args[1] if len(args) == 2 else LABELS_PATH).read_text())
    to_video = homography(labels["quadPx"])

    def load(label: dict[str, Any]) -> list[Cut]:
        strip = grab(Path(args[0]), label["second"])
        return cuts_for(label, meter_crop(strip, to_video, label["side"]))

    with ThreadPoolExecutor(4) as pool:
        cuts = [cut for found in pool.map(load, labels["labels"]) for cut in found]
    big, small = build(cuts, BIG), build(cuts, SMALL)
    misread = 0
    for cut in cuts:
        templates = big if SLOTS[cut.slot][0] == BIG else small
        scores = [likeness(best_window(cut, t), t) for t in templates]
        misread += int(np.argmax(scores)) != cut.digit
    print(f"{len(cuts)} digits, {misread} not matched by their own template")
    OUT_PATH.write_text(json.dumps(to_json(big, small)) + "\n")
    print(f"{OUT_PATH.name}: {OUT_PATH.stat().st_size // 1024} KB")
    return 1 if misread else 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
