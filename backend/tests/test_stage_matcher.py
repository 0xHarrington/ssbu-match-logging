"""Stage from scenery, and the two-Battlefields platform rule."""

import io

import numpy as np
import pytest
from PIL import Image

from stage_matcher import (
    Platform,
    StageMatcher,
    StageReader,
    battlefield_kind,
    thumbnail,
)


def picture(seed: int, light: float | tuple[float, float, float] = 1.0) -> bytes:
    """A repeatable 16x9 pattern, enlarged like a real frame."""
    grid = np.random.default_rng(seed).integers(0, 200, (9, 16, 3)) * np.array(light)
    image = Image.fromarray(grid.astype(np.uint8)).resize(
        (320, 180), Image.Resampling.NEAREST
    )
    out = io.BytesIO()
    image.save(out, "JPEG", quality=95)
    return out.getvalue()


def matcher(*refs: tuple[int, str, str]) -> StageMatcher:
    return StageMatcher(
        np.stack([thumbnail(picture(seed)) for seed, _, _ in refs]),
        np.array([stage for _, stage, _ in refs]),
        np.array([source for _, _, source in refs]),
    )


SMASHVILLE = [(1, "Smashville", "a#1")] * 3
BATTLEFIELD = [(2, "Battlefield", "a#2")] * 3


@pytest.mark.parametrize("light", [1.0, 0.5, (1.2, 1.0, 0.6)])
def test_names_the_scenery_whatever_the_exposure_or_tint(light):
    m = matcher(*SMASHVILLE, *BATTLEFIELD)
    assert m.scenery(picture(1, light)) == "Smashville"


def test_unlike_frames_get_no_vote_beside_a_like_one():
    m = matcher((1, "Smashville", "a"), *[(s, "Battlefield", "b") for s in range(2, 8)])
    assert m.scenery(picture(1)) is None


def test_unfamiliar_scenery_is_not_guessed():
    assert matcher(*SMASHVILLE, *BATTLEFIELD).scenery(picture(9)) is None


def test_disagreeing_neighbours_are_not_guessed():
    m = matcher(
        (1, "Smashville", "a"), (1, "Town & City", "a"), (1, "Hollow Bastion", "a")
    )
    assert m.scenery(picture(1)) is None


def test_a_match_can_be_left_out_of_its_own_scoring():
    m = matcher(*SMASHVILLE, *BATTLEFIELD)
    assert m.scenery(picture(1), skip_source="a#1") is None


@pytest.mark.parametrize(
    ("platforms", "expected"),
    [
        ([(300, 400, 200), (900, 402, 200), (600, 270, 200)], "Battlefield"),
        ([(900, 400, 200), (600, 270, 200)], "Battlefield"),
        ([(300, 400, 200), (900, 405, 200)], "Small Battlefield"),
        ([(300, 400, 200)], None),
        ([], None),
    ],
)
def test_platform_heights_separate_the_battlefields(platforms, expected):
    assert battlefield_kind([Platform(*p) for p in platforms]) == expected


def test_platforms_are_only_looked_for_on_battlefield_scenery():
    asked: list[bytes] = []

    def find(jpeg: bytes) -> list[Platform]:
        asked.append(jpeg)
        return [Platform(300, 400, 200), Platform(900, 400, 200)]

    reader = StageReader(matcher(*SMASHVILLE, *BATTLEFIELD), find)
    assert reader.read(picture(1)) == "Smashville" and asked == []
    assert reader.read(picture(2)) == "Small Battlefield" and len(asked) == 1
    assert reader.read(picture(2), check_platforms=False) is None and len(asked) == 1


def test_an_undecodable_frame_casts_no_vote():
    assert StageReader(matcher(*SMASHVILLE), lambda _: []).read(b"not a jpeg") is None


def test_the_shipped_references_cover_the_stages_we_play():
    m = StageMatcher.load()
    assert set(m._stages.tolist()) == {
        "Battlefield",
        "Final Destination",
        "Hollow Bastion",
        "Kalos Pokemon League",
        "Pokemon Stadium 2",
        "Smashville",
        "Town & City",
    }


def test_ordinary_colour_keeps_the_scene_recognisable():
    from stage_matcher import normalise
    from tools.build_stage_refs import ordinary_colour

    recorded = picture(3)
    converted = ordinary_colour(recorded)
    assert not np.array_equal(thumbnail(recorded), thumbnail(converted))
    alike = normalise(thumbnail(recorded)) @ normalise(thumbnail(converted))
    other = normalise(thumbnail(picture(4))) @ normalise(thumbnail(converted))
    assert alike > 0.8 > other
