"""Build stage_refs.npz from recorded sessions with truth tables.

    python tools/build_stage_refs.py FRAMES_DIR TRUTH.json [FRAMES_DIR TRUTH.json ...]

Writes only 16x9 thumbnails, so no readable picture of the room is stored.
iPhone recordings are HDR and a live camera stream is not, so every frame is
stored twice: as recorded, and converted to ordinary colour. See plans/011.
"""

from __future__ import annotations

import io
import json
import sys
from pathlib import Path

import numpy as np
from PIL import Image

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from stage_matcher import (  # noqa: E402
    BATTLEFIELD,
    REFS_PATH,
    SMALL_BATTLEFIELD,
    thumbnail,
)

# HLG (ITU-R BT.2100) constants, and BT.2020 to BT.709 primaries.
HLG_A, HLG_B, HLG_C = 0.17883277, 0.28466892, 0.55991073
LUMA_2020 = np.array([0.2627, 0.6780, 0.0593])
TO_709 = np.array(
    [
        [1.6605, -0.5876, -0.0728],
        [-0.1246, 1.1329, -0.0083],
        [-0.0182, -0.1006, 1.1187],
    ]
)
EXPOSURE = 3.5


def ordinary_colour(jpeg: bytes) -> bytes:
    """Approximate the same frame from a camera that is not recording HDR."""
    with Image.open(io.BytesIO(jpeg)) as image:
        small = image.convert("RGB").resize((128, 72), Image.Resampling.BOX)
    signal = np.asarray(small, dtype=float) / 255
    scene = np.where(
        signal <= 0.5, signal**2 / 3, (np.exp((signal - HLG_C) / HLG_A) + HLG_B) / 12
    )
    luma = (scene * LUMA_2020).sum(axis=-1, keepdims=True)
    light = scene * np.maximum(luma, 1e-6) ** 0.2
    light = np.clip(light @ TO_709.T * EXPOSURE, 0, None)
    rolled_off = np.clip(1.25 * light / (1 + light), 0, 1)
    out = io.BytesIO()
    pixels = (255 * rolled_off ** (1 / 2.2)).round().astype(np.uint8)
    Image.fromarray(pixels).save(out, "PNG")
    return out.getvalue()


def session_refs(frames: Path, truth_path: Path) -> list[tuple[np.ndarray, str, str]]:
    truth = json.loads(truth_path.read_text())
    refs: list[tuple[np.ndarray, str, str]] = []
    for match in truth["matches"]:
        stage = match["stage"]
        scenery = BATTLEFIELD if stage == SMALL_BATTLEFIELD else stage
        for frame in sorted(frames.glob("*.jpg")):
            if match["startS"] <= int(frame.stem) <= match["endS"]:
                source = f"{truth['video']}#{match['n']}"
                recorded = frame.read_bytes()
                for look in (recorded, ordinary_colour(recorded)):
                    refs.append((thumbnail(look), scenery, source))
    return refs


def main(args: list[str]) -> int:
    if not args or len(args) % 2:
        print(__doc__)
        return 2
    pairs = zip(args[::2], args[1::2], strict=True)
    refs = [r for f, t in pairs for r in session_refs(Path(f), Path(t))]
    thumbs, stages, sources = zip(*refs, strict=True)
    np.savez_compressed(
        REFS_PATH,
        thumbs=np.stack(thumbs),
        stages=np.array(stages),
        sources=np.array(sources),
    )
    print(f"{len(refs)} frames, {REFS_PATH.stat().st_size // 1024} KB")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
