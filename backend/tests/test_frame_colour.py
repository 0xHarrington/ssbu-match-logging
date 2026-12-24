"""Colour correction of saved frames from the white percent digits."""

import io
from pathlib import Path

import numpy as np
import pytest
from PIL import Image

import frame_colour
from frame_colour import FrameColours, correct, find_anchors, parse_percents

PANEL = (600, 300, 700, 400)
PANEL_COLOUR = (200, 40, 60)
FRESH = (0.0, 0.0)  # both meters at the start of a stock, so drawn white


def game_frame(digit: tuple[int, int, int] = (255, 255, 255)) -> np.ndarray:
    """A mid-grey scene with two outlined digits and a red panel."""
    pixels = np.full((720, 1280, 3), 120, np.uint8)
    for left, top, right, bottom in frame_colour.DIGITS:
        pixels[top:bottom, left:right] = 0
        pixels[top + 8 : bottom - 8, left + 8 : right - 8] = digit
    left, top, right, bottom = PANEL
    pixels[top:bottom, left:right] = PANEL_COLOUR
    return pixels


def filmed(pixels: np.ndarray, gain: tuple[float, ...], haze: float) -> np.ndarray:
    """The same picture through a camera with a tint, less light and glare."""
    light = frame_colour._to_light(pixels) * np.array(gain) + haze
    return frame_colour._to_pixels(light)


def jpeg(pixels: np.ndarray) -> bytes:
    out = io.BytesIO()
    Image.fromarray(pixels).save(out, "JPEG", quality=95, subsampling=0)
    return out.getvalue()


@pytest.mark.parametrize(
    ("gain", "haze"),
    [((0.8, 0.8, 0.8), 0.0), ((0.5, 0.6, 0.7), 0.05), ((0.8, 0.7, 0.5), 0.1)],
)
def test_camera_changes_are_undone(gain: tuple[float, ...], haze: float) -> None:
    seen = filmed(game_frame(), gain, haze)
    anchors = find_anchors(seen, FRESH)
    assert anchors is not None
    fixed = correct(seen, anchors)
    assert np.abs(fixed.astype(int) - game_frame()).max() <= 6


def test_a_true_picture_is_left_alone() -> None:
    anchors = find_anchors(game_frame(), FRESH)
    assert anchors is not None
    assert np.array_equal(correct(game_frame(), anchors), game_frame())


@pytest.mark.parametrize("level", [0, 90, 255])
def test_no_anchors_from_plain_scenery(level: int) -> None:
    assert find_anchors(np.full((720, 1280, 3), level, np.uint8), FRESH) is None


@pytest.mark.parametrize("digit", [(255, 230, 90), (255, 140, 0), (220, 20, 20)])
def test_coloured_digits_are_not_taken_for_white(digit: tuple[int, int, int]) -> None:
    assert find_anchors(game_frame(digit), FRESH) is None


@pytest.mark.parametrize("percents", [(None, None), (45.0, None), (20.0, 120.4)])
def test_scenery_is_not_taken_for_white(
    percents: frame_colour.Percents, tmp_path: Path
) -> None:
    """Pale scenery around a blank meter or an orange digit looks like one."""
    colours = FrameColours(str(tmp_path))
    colours.see("s1", percents, jpeg(game_frame((190, 215, 250))))
    assert colours.sessions == {}


def test_only_the_meter_with_a_white_digit_is_used() -> None:
    pixels = game_frame()
    left, top, right, bottom = frame_colour.DIGITS[1]
    pixels[top + 8 : bottom - 8, left + 8 : right - 8] = (190, 215, 250)
    anchors = find_anchors(pixels, (3.1, 88.0))
    assert anchors is not None and min(anchors.white) > 0.99


@pytest.mark.parametrize(("blue", "stays"), [(0.95, True), (0.85, False)])
def test_a_tint_within_measuring_error_is_left_alone(blue: float, stays: bool) -> None:
    seen = filmed(game_frame(), (1.0, 1.0, blue), 0.0)
    anchors = find_anchors(seen, FRESH)
    assert anchors is not None
    assert np.array_equal(correct(seen, anchors), seen) == stays


def test_percents_are_parsed_from_the_form() -> None:
    assert parse_percents(None) == parse_percents("") == (None, None)
    assert parse_percents("[12.5, null]") == (12.5, None)


@pytest.mark.parametrize(
    "raw", ["x", "5", "[1]", "[1,2,3]", '["1",2]', "[true,1]", "[-1,2]", "[NaN,2]"]
)
def test_malformed_percents_are_refused(raw: str) -> None:
    with pytest.raises(ValueError):
        parse_percents(raw)


def test_one_odd_read_does_not_move_the_correction(tmp_path: Path) -> None:
    colours = FrameColours(str(tmp_path))
    for gain in ((1.0, 1.0, 1.0), (0.9, 0.75, 0.65), (1.0, 1.0, 1.0)):
        colours.see("s1", FRESH, jpeg(filmed(game_frame(), gain, 0.0)))
    assert min(colours.sessions["s1"].white) > 0.98


def test_no_anchors_from_another_frame_size() -> None:
    assert find_anchors(np.zeros((480, 640, 3), np.uint8), FRESH) is None


def test_results_screen_uses_the_match_before_it(tmp_path: Path) -> None:
    colours = FrameColours(str(tmp_path))
    gain, haze = (0.5, 0.6, 0.7), 0.05
    colours.see("s1", FRESH, jpeg(filmed(game_frame(), gain, haze)))
    results = np.full((720, 1280, 3), PANEL_COLOUR, np.uint8)
    assert colours.save("s1", "a.jpg", jpeg(filmed(results, gain, haze)))
    with Image.open(tmp_path / "vision" / "colour" / "a.jpg") as image:
        middle = np.asarray(image.convert("RGB"))[360, 640]
    assert np.abs(middle.astype(int) - np.array(PANEL_COLOUR)).max() <= 8


def test_nothing_is_saved_before_any_gameplay(tmp_path: Path) -> None:
    colours = FrameColours(str(tmp_path))
    colours.see("s1", (None, None), jpeg(game_frame()))
    assert not colours.save("s1", "a.jpg", jpeg(game_frame()))
    assert colours.folder_for("a.jpg", "/originals") == "/originals"


def test_corrected_copy_is_served_when_there_is_one(tmp_path: Path) -> None:
    colours = FrameColours(str(tmp_path))
    colours.see("s1", FRESH, jpeg(game_frame()))
    colours.save("s1", "a.jpg", jpeg(game_frame()))
    assert colours.folder_for("a.jpg", "/originals") == colours.folder
    assert colours.folder_for("../colour/a.jpg", "/originals") == "/originals"


def test_unreadable_frames_are_survivable(tmp_path: Path) -> None:
    colours = FrameColours(str(tmp_path))
    colours.see("s1", FRESH, b"not a jpeg")
    assert colours.sessions == {}
    colours.see("s1", FRESH, jpeg(game_frame()))
    assert not colours.save("s1", "a.jpg", b"not a jpeg")


def test_old_sessions_and_copies_are_dropped(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(frame_colour, "MAX_SESSIONS", 2)
    monkeypatch.setattr(frame_colour, "MAX_SAVED", 2)
    colours = FrameColours(str(tmp_path))
    frame = jpeg(game_frame())
    for name in ("1", "2", "3"):
        colours.see(name, FRESH, frame)
        colours.save(name, f"{name}.jpg", frame)
    assert list(colours.sessions) == ["2", "3"]
    kept = sorted(p.name for p in Path(colours.folder).iterdir())
    assert kept == ["2.jpg", "3.jpg"]
