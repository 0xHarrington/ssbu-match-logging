"""Count each player's stock icons and work out how a match ended.

Under each damage meter the game shows one small fighter icon per stock, always
in the same three places. The icon differs per fighter and costume, so there is
nothing to ship: a frame where all three places look alike shows what this
match's icon is, and every later frame is compared with it.

One frame is weak evidence (smoke, flashes, the camera), so the count is
followed through the match: stocks only go down, and rarely by more than one
between two reads.
"""

from __future__ import annotations

import io
from collections.abc import Mapping, Sequence
from dataclasses import dataclass

import numpy as np
from numpy.typing import NDArray
from PIL import Image

SIDES = ("left", "right")
MAX_STOCKS = 3

# Positions in the straightened 1280x720 picture.
FRAME_SIZE = (1280, 720)
ICON_X = {"left": 329, "right": 814}
ICON_Y = 697
ICON_PITCH = 17.3
ICON_HALF = 8
# The corners are set by hand, so the icons may sit this far from their place.
MARGIN = 8
MARGIN_STEP = 2
METER_X = {"left": 250, "right": 735}
METER_TOP, METER_WIDTH, METER_HEIGHT = 582, 250, 125

# Three places this alike are three icons, not background.
SAME_ICON = 0.75
UNLIKE_GAP = 0.3
ICON_SAMPLES = 6
# The icon is learned from the opening of the match, when nobody has lost one.
OPENING = 12
# Similarity to the icon at which "there" and "gone" are equally likely.
PRESENT_AT = 0.55
SHARPNESS = 0.06
SLOT_NOISE = 0.03
FRAME_NOISE = 0.02
# Chance of losing one, two or three stocks between two reads.
KO = (0.06, 0.005, 0.001)
# How far one read of the results screen moves the odds of who won.
WINNER_READ_ODDS = 10.0
MAX_WINNER_READS = 2
QUIT_SURE = 0.9

Strip = NDArray[np.uint8]
Odds = NDArray[np.float64]


@dataclass(frozen=True)
class Finish:
    """How a match ended. The *_sure values are probabilities."""

    winner_side: str
    stocks: int
    winner_sure: float
    stocks_sure: float
    # Both sides had stocks to spare: someone quit.
    unfinished: bool


def _picture(jpeg: bytes) -> Image.Image:
    picture = Image.open(io.BytesIO(jpeg)).convert("RGB")
    return picture if picture.size == FRAME_SIZE else picture.resize(FRAME_SIZE)


def icon_strips(jpeg: bytes) -> dict[str, Strip]:
    """The row of icons under each meter, with a margin, from a flat frame."""
    picture = _picture(jpeg)
    reach = ICON_HALF + MARGIN
    width = round(ICON_PITCH * (MAX_STOCKS - 1))
    top, bottom = ICON_Y - reach, ICON_Y + reach
    return {
        side: np.asarray(picture.crop((x - reach, top, x + width + reach, bottom)))
        for side, x in ICON_X.items()
    }


def portraits(jpeg: bytes) -> bytes:
    """Both damage meters, enlarged, side by side."""
    picture = _picture(jpeg)
    size = (METER_WIDTH * 2, METER_HEIGHT * 2)
    sheet = Image.new("RGB", (size[0] * len(SIDES), size[1]))
    for i, side in enumerate(SIDES):
        x = METER_X[side]
        meter = picture.crop((x, METER_TOP, x + METER_WIDTH, METER_TOP + METER_HEIGHT))
        sheet.paste(meter.resize(size, Image.Resampling.BICUBIC), (i * size[0], 0))
    out = io.BytesIO()
    sheet.save(out, "JPEG", quality=90)
    return out.getvalue()


def _cut(strip: Strip, move: tuple[int, int], slots: Sequence[float]) -> NDArray:
    """Icon-sized squares at these slots, moved by (dx, dy) from the expected spot."""
    size = 2 * ICON_HALF
    top = MARGIN + move[1]
    lefts = [MARGIN + move[0] + round(i * ICON_PITCH) for i in slots]
    squares = [strip[top : top + size, x : x + size] for x in lefts]
    return np.stack(squares).astype(np.float32)


def _likeness(a: NDArray, b: NDArray, weight: NDArray | None = None) -> NDArray:
    """Weighted correlation of pictures, ignoring overall brightness and contrast.

    Works on whole stacks: the last three axes are height, width and colour.
    """
    w = np.ones(a.shape[-3:-1], np.float32) if weight is None else weight
    w = (w / w.sum())[..., None]
    a = a - (a * w).sum((-3, -2), keepdims=True)
    b = b - (b * w).sum((-3, -2), keepdims=True)
    axes = (-3, -2, -1)
    spread = np.sqrt((w * a * a).sum(axes) * (w * b * b).sum(axes))
    return (w * a * b).sum(axes) / np.maximum(spread, 1e-6)


@dataclass(frozen=True)
class _Icon:
    """What this match's icon looks like and where its places are."""

    move: tuple[int, int]
    picture: NDArray
    weight: NDArray  # steady pixels count more: the rest is background


def _find_icon(strips: Sequence[Strip]) -> _Icon | None:
    """Learn the icon from opening frames where all three places look alike.

    The straight edge of the name bar also looks alike everywhere, so the places
    must differ from the gaps between them as well.
    """
    if not strips:
        return None
    steps = range(-MARGIN, MARGIN + 1, MARGIN_STEP)
    moves = [(dx, dy) for dx in steps for dy in steps]
    # Axes: move, frame, slot, height, width, colour. Slots alternate icon, gap.
    slots = (0, 0.5, 1, 1.5, 2)
    cuts = np.stack(
        [np.stack([_cut(s, move, slots) for s in strips[:OPENING]]) for move in moves]
    )
    coarse = cuts[..., ::2, ::2, :]  # half the detail is enough to find the spot
    first, gap, second, other_gap, third = (coarse[:, :, i] for i in range(len(slots)))
    alike = np.minimum(_likeness(first, second), _likeness(second, third))
    plain = np.maximum(_likeness(first, gap), _likeness(second, other_gap))
    score = np.where(alike > SAME_ICON, np.maximum(alike - plain, 0.0), 0.0)
    best = int(np.sort(score)[:, -ICON_SAMPLES:].sum(1).argmax())
    ranked = np.argsort(-score[best])[:ICON_SAMPLES]
    frames = [i for i in ranked if score[best, i] > UNLIKE_GAP]
    if not frames:
        return None
    samples = np.concatenate(cuts[best, frames][:, ::2])
    noise = samples.var(0).mean(-1)
    weight = 1.0 / (noise + np.median(noise) + 1.0)
    return _Icon(moves[best], samples.mean(0), weight)


def _evidence(strip: Strip, icon: _Icon) -> Odds:
    """How well a frame fits each stock count from 0 to 3."""
    places = _cut(strip, icon.move, range(MAX_STOCKS))
    likeness = _likeness(places, icon.picture, icon.weight)
    there = 1.0 / (1.0 + np.exp((PRESENT_AT - likeness) / SHARPNESS))
    there = SLOT_NOISE + (1 - 2 * SLOT_NOISE) * there
    fit = np.array(
        [there[:n].prod() * (1 - there[n:]).prod() for n in range(MAX_STOCKS + 1)]
    )
    return FRAME_NOISE + (1 - FRAME_NOISE) * fit / fit.max()


def _steps(can_end: bool) -> NDArray:
    """Chance of going from each count (row) to each count (column)."""
    steps = np.zeros((MAX_STOCKS + 1, MAX_STOCKS + 1))
    for n in range(MAX_STOCKS + 1):
        for lost in range(1, n + 1):
            if lost < n or can_end:
                steps[n, n - lost] = KO[lost - 1]
        steps[n, n] = 1 - steps[n].sum()
    return steps


# Losing the last stock ends the match, so only the last frame can show zero.
PLAYING = _steps(can_end=False)
ENDING = _steps(can_end=True)


def stocks_left(strips: Sequence[Strip]) -> Odds | None:
    """Probability of 0 to 3 stocks at the last strip, or None if unreadable."""
    icon = _find_icon(strips)
    if icon is None:
        return None
    odds = np.array([0.0, 0.04, 0.04, 0.92])
    *playing, ending = [_evidence(strip, icon) for strip in strips]
    for i, fit in enumerate(playing):
        odds = (odds @ PLAYING if i else odds) * fit
        odds = odds / odds.sum()
    # Icons that were already invisible in play say nothing about the ending.
    hidden = bool(playing) and int(playing[-1].argmax()) == 0
    odds = (odds @ ENDING) * (1.0 if hidden else ending)
    return odds / odds.sum()


def finish(
    left: Sequence[Strip],
    right: Sequence[Strip],
    winner_reads: Mapping[str, int],
) -> Finish | None:
    """Who won and with how many stocks, or None with nothing to go on.

    A finished match leaves exactly one side on zero. The last knockout often
    falls between two reads, so one more step is allowed after the last frame.
    """
    known = {"left": stocks_left(left), "right": stocks_left(right)}
    lead = winner_reads.get("left", 0) - winner_reads.get("right", 0)
    if known["left"] is None and known["right"] is None and lead == 0:
        return None
    even = np.full(MAX_STOCKS + 1, 1 / (MAX_STOCKS + 1))
    odds = {side: even if o is None else o for side, o in known.items()}
    lead = max(-MAX_WINNER_READS, min(MAX_WINNER_READS, lead))

    def score(winner: str, loser: str) -> Odds:
        out = float((odds[loser] @ ENDING)[0])
        return odds[winner][1:] * out

    scores = {
        "left": score("left", "right") * WINNER_READ_ODDS**lead,
        "right": score("right", "left"),
    }
    totals = {side: float(s.sum()) for side, s in scores.items()}
    winner = max(totals, key=lambda side: totals[side])
    stocks = scores[winner] / totals[winner]
    to_spare = float(odds["left"][2:].sum() * odds["right"][2:].sum())
    return Finish(
        winner_side=winner,
        stocks=int(stocks.argmax()) + 1,
        winner_sure=totals[winner] / sum(totals.values()),
        stocks_sure=float(stocks.max()),
        unfinished=lead == 0 and to_spare > QUIT_SURE,
    )
