"""Colour-corrects saved frames of a filmed TV towards the game's own picture.

At the start of every stock the percent digits are drawn pure white with a
near-black outline. Whatever colours the camera turned those two into show how
it changed the picture, so each colour channel is stretched until they are
white and black again. That removes haze, exposure and tint. See plans/012.

The digits turn yellow, orange and red as percent rises, and pale scenery can
pass for a white digit, so the percents the capture page has read decide which
meters to learn from. The match timer is always white, but its strokes are so
thin that the scenery behind them colours them.

Only the saved copy changes. The stage matcher needs the frame as it was sent.
"""

from __future__ import annotations

import io
import json
import logging
import os
import threading
from collections import OrderedDict
from collections.abc import Mapping, Sequence
from dataclasses import dataclass
from typing import Any

import numpy as np
from PIL import Image

logger = logging.getLogger(__name__)

FRAME_SIZE = (1280, 720)
# The ones digit of each meter: left, top, right, bottom, straightened frame.
DIGITS = ((403, 609, 441, 663), (888, 609, 926, 663))
# Shares of a digit's box that its strokes and its outline always fill.
STROKE_SHARE = 0.15
OUTLINE_SHARE = 0.05
# Linear light. A box without both is scenery, not a digit.
MIN_STROKE = 0.35
MAX_OUTLINE = 0.15
# Digits are drawn white below this percent; from about 20 on they turn yellow.
WHITE_BELOW = 20
# A last check, since a hit can land between the read and the frame. A white
# digit under the warmest camera tint seen so far keeps 0.78 of its red.
MIN_BLUE = 0.65
MIN_GREEN = 0.75
# A tint this small is within the error of measuring it.
SMALL_TINT = 0.08
# The camera's own balance wanders a little, so a few recent reads are pooled.
POOLED = 3
JPEG_QUALITY = 88
MAX_SESSIONS = 20
MAX_SAVED = 2000


# The percent each meter shows, left then right; None when it was not read.
Percents = tuple[float | None, float | None]
NO_PERCENTS: Percents = (None, None)


@dataclass(frozen=True)
class Anchors:
    """What the camera made of black and white, per channel, as linear light."""

    black: tuple[float, float, float]
    white: tuple[float, float, float]


def _to_light(pixels: np.ndarray) -> np.ndarray:
    v = pixels.astype(np.float32) / 255
    return np.where(v <= 0.04045, v / 12.92, ((v + 0.055) / 1.055) ** 2.4)


def _to_pixels(light: np.ndarray) -> np.ndarray:
    v = np.clip(light, 0, 1)
    signal = np.where(v <= 0.0031308, 12.92 * v, 1.055 * v ** (1 / 2.4) - 0.055)
    return (255 * signal).round().astype(np.uint8)


# Undoing the gamma by table keeps a full frame to a few milliseconds.
_LIGHT = _to_light(np.arange(256))


def _decode(jpeg: bytes) -> np.ndarray:
    with Image.open(io.BytesIO(jpeg)) as image:
        return np.asarray(image.convert("RGB"))


def _box(pixels: np.ndarray, box: tuple[int, int, int, int]) -> np.ndarray:
    left, top, right, bottom = box
    return _LIGHT[pixels[top:bottom, left:right]].reshape(-1, 3)


def _white_digit(pixels: np.ndarray, box: tuple[int, int, int, int]) -> Anchors | None:
    light = _box(pixels, box)
    brightness = light.sum(axis=1)
    strokes = light[brightness >= np.quantile(brightness, 1 - STROKE_SHARE)]
    red, green, blue = (float(v) for v in np.median(strokes, axis=0))
    dark = tuple(float(v) for v in np.quantile(light, OUTLINE_SHARE, axis=0))
    if red < MIN_STROKE or max(dark) > MAX_OUTLINE:
        return None
    if blue < MIN_BLUE * red or green < MIN_GREEN * red:
        return None
    return Anchors((dark[0], dark[1], dark[2]), (red, green, blue))


def _pool(anchors: Sequence[Anchors]) -> Anchors:
    black = np.median([a.black for a in anchors], axis=0)
    white = np.median([a.white for a in anchors], axis=0)
    return Anchors(
        (float(black[0]), float(black[1]), float(black[2])),
        (float(white[0]), float(white[1]), float(white[2])),
    )


def parse_percents(raw: str | None) -> Percents:
    """Percents sent along with a frame, as a JSON pair. ValueError if malformed."""
    if not raw:
        return NO_PERCENTS
    try:
        pair = json.loads(raw)
    except RecursionError as err:
        raise ValueError("Bad percents") from err

    def is_percent(value: Any) -> bool:
        number = isinstance(value, (int, float)) and not isinstance(value, bool)
        return value is None or (number and 0 <= value < 1000)

    if not isinstance(pair, list) or len(pair) != 2 or not all(map(is_percent, pair)):
        raise ValueError("Bad percents")
    return pair[0], pair[1]


def find_anchors(pixels: np.ndarray, percents: Percents) -> Anchors | None:
    """Black and white from a gameplay frame, or None without a white digit."""
    if pixels.shape[:2] != FRAME_SIZE[::-1]:
        return None
    white = [
        _white_digit(pixels, box)
        for box, percent in zip(DIGITS, percents, strict=True)
        if percent is not None and percent < WHITE_BELOW
    ]
    found = [anchors for anchors in white if anchors]
    return _pool(found) if found else None


def correct(pixels: np.ndarray, anchors: Anchors) -> np.ndarray:
    levels = np.arange(256)
    corrected = np.empty_like(pixels)
    whites = anchors.white
    if min(whites) >= (1 - SMALL_TINT) * max(whites):
        whites = (max(whites),) * 3
    for channel in range(3):
        black, white = anchors.black[channel], whites[channel]
        table = _to_pixels((_LIGHT[levels] - black) / (white - black))
        corrected[..., channel] = table[pixels[..., channel]]
    return corrected


class FrameColours:
    """Corrected copies of saved frames, kept beside the untouched originals."""

    def __init__(self, data_dir: str) -> None:
        self.folder = os.path.abspath(os.path.join(data_dir, "vision", "colour"))
        os.makedirs(self.folder, exist_ok=True)
        self._sessions: OrderedDict[str, tuple[Anchors, ...]] = OrderedDict()
        self._lock = threading.Lock()

    @property
    def sessions(self) -> Mapping[str, Anchors]:
        with self._lock:
            return {name: _pool(recent) for name, recent in self._sessions.items()}

    def see(self, capture_session_id: str, percents: Percents, jpeg: bytes) -> None:
        """Learn from a frame with a white digit in it. Frames without one, such
        as the results screen, are corrected with what was learnt before."""
        if all(percent is None or percent >= WHITE_BELOW for percent in percents):
            return
        try:
            anchors = find_anchors(_decode(jpeg), percents)
        except OSError:  # Pillow could not decode the picture
            logger.warning("colour: unreadable frame", exc_info=True)
            return
        if anchors is None:
            return
        with self._lock:
            recent = self._sessions.get(capture_session_id, ())
            self._sessions[capture_session_id] = (*recent, anchors)[-POOLED:]
            self._sessions.move_to_end(capture_session_id)
            while len(self._sessions) > MAX_SESSIONS:
                self._sessions.popitem(last=False)

    def save(self, capture_session_id: str, name: str, jpeg: bytes) -> bool:
        """Write the corrected copy. False when there is nothing to go by."""
        anchors = self.sessions.get(capture_session_id)
        if anchors is None:
            return False
        try:
            picture = Image.fromarray(correct(_decode(jpeg), anchors))
            picture.save(os.path.join(self.folder, name), "JPEG", quality=JPEG_QUALITY)
            self._prune()
        except OSError:  # a missing copy only means the original is shown
            logger.warning("colour: could not save %s", name, exc_info=True)
            return False
        return True

    def folder_for(self, name: str, original_folder: str) -> str:
        """Where to serve a frame from: the corrected copy if there is one."""
        safe = os.path.basename(name) == name
        corrected = safe and os.path.isfile(os.path.join(self.folder, name))
        return self.folder if corrected else original_folder

    def _prune(self) -> None:
        names = sorted(os.listdir(self.folder))
        for name in names[: max(len(names) - MAX_SAVED, 0)]:
            os.remove(os.path.join(self.folder, name))
