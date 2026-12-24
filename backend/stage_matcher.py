"""Names the stage from the colours of a straightened gameplay frame.

Each frame is shrunk to 16x9 pixels and compared with labelled frames from
recorded sessions (stage_refs.npz, built by tools/build_stage_refs.py). The
scenery decides nearly every stage this way, with no API call. Battlefield and
Small Battlefield share their scenery, so for those the platforms decide.
"""

from __future__ import annotations

import io
import logging
from collections import Counter
from collections.abc import Callable, Sequence
from dataclasses import dataclass
from pathlib import Path

import numpy as np
from PIL import Image

logger = logging.getLogger(__name__)

REFS_PATH = Path(__file__).resolve().parent / "stage_refs.npz"
THUMB_SIZE = (16, 9)
NEIGHBOURS = 5
# Only frames at least this alike may vote. When too few are, the picture is an
# effect, a close-up, or a stage never recorded.
MIN_SIMILARITY = 0.65
MIN_VOTERS = 2
MIN_AGREEMENT = 0.75
# Keeps a colour that is nearly flat across the frame from turning into noise.
FLAT_COLOUR = 0.05 * 255

BATTLEFIELD = "Battlefield"
SMALL_BATTLEFIELD = "Small Battlefield"
# Height gap between platforms, as a share of their width, that means two
# levels. Any value from 0.1 to 0.5 gives the same calls on the first recording.
LEVEL_GAP = 0.25


@dataclass(frozen=True)
class Platform:
    x: int
    y: int
    width: int


def thumbnail(jpeg: bytes) -> np.ndarray:
    """The frame as 432 numbers: 16x9 pixels, three colours."""
    with Image.open(io.BytesIO(jpeg)) as image:
        small = image.convert("RGB").resize(THUMB_SIZE, Image.Resampling.BOX)
    return np.asarray(small, dtype=np.uint8).reshape(-1)


def normalise(thumbs: np.ndarray) -> np.ndarray:
    """Cancel exposure, contrast and tint, which the phone adjusts on its own.

    Each colour channel is levelled separately; that is what removes a tint.
    """
    pixels = thumbs.astype(float).reshape(*thumbs.shape[:-1], -1, 3)
    centred = pixels - pixels.mean(axis=-2, keepdims=True)
    levelled = centred / (pixels.std(axis=-2, keepdims=True) + FLAT_COLOUR)
    flat = levelled.reshape(thumbs.shape)
    return flat / (np.linalg.norm(flat, axis=-1, keepdims=True) + 1e-6)


def battlefield_kind(platforms: Sequence[Platform]) -> str | None:
    """Two platform levels mean Battlefield, one means Small Battlefield."""
    if len(platforms) < 2:
        return None
    heights = [p.y for p in platforms]
    width = sorted(p.width for p in platforms)[len(platforms) // 2]
    two_levels = max(heights) - min(heights) > LEVEL_GAP * width
    return BATTLEFIELD if two_levels else SMALL_BATTLEFIELD


class StageMatcher:
    """Nearest labelled frames vote on the scenery."""

    def __init__(
        self, thumbs: np.ndarray, stages: np.ndarray, sources: np.ndarray
    ) -> None:
        self._refs = normalise(thumbs)
        self._stages = stages
        self._sources = sources

    @classmethod
    def load(cls, path: Path = REFS_PATH) -> StageMatcher:
        with np.load(path, allow_pickle=False) as data:
            return cls(data["thumbs"], data["stages"], data["sources"])

    def scenery(self, jpeg: bytes, skip_source: str | None = None) -> str | None:
        """The stage the scenery belongs to, or None when it is not clear.

        Both Battlefields come back as Battlefield. `skip_source` leaves out
        the frames of one recorded match, so that match can be scored fairly.
        """
        similarity = self._refs @ normalise(thumbnail(jpeg))
        if skip_source is not None:
            similarity = np.where(self._sources == skip_source, -1.0, similarity)
        nearest = np.argsort(-similarity)[:NEIGHBOURS]
        voters = nearest[similarity[nearest] >= MIN_SIMILARITY]
        if len(voters) < MIN_VOTERS:
            return None
        stage, votes = Counter(self._stages[voters].tolist()).most_common(1)[0]
        return stage if votes / len(voters) >= MIN_AGREEMENT else None


class StageReader:
    """Scenery first, then platforms if the scenery is a Battlefield."""

    def __init__(
        self,
        matcher: StageMatcher,
        find_platforms: Callable[[bytes], Sequence[Platform]],
    ) -> None:
        self._matcher = matcher
        self._find_platforms = find_platforms

    def read(
        self, jpeg: bytes, check_platforms: bool = True, skip_source: str | None = None
    ) -> str | None:
        try:
            scenery = self._matcher.scenery(jpeg, skip_source)
        except OSError:  # Pillow could not decode the picture
            logger.warning("stage: unreadable frame", exc_info=True)
            return None
        if scenery != BATTLEFIELD:
            return scenery
        if not check_platforms:
            return None
        return battlefield_kind(self._find_platforms(jpeg))
