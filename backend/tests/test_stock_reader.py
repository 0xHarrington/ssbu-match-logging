"""Counting stock icons and working out how a match ended (plans/011 step 2)."""

import io

import numpy as np
import pytest
from PIL import Image

from stock_reader import (
    ICON_PITCH,
    ICON_X,
    ICON_Y,
    WINNER_READ_ODDS,
    finish,
    icon_strips,
    portraits,
    stocks_left,
)

RNG = np.random.default_rng(7)
ICON = {
    "left": RNG.integers(0, 256, (14, 14, 3), dtype=np.uint8),
    "right": RNG.integers(0, 256, (14, 14, 3), dtype=np.uint8),
}


def frame(left: int, right: int, shift: tuple[int, int] = (0, 0)) -> bytes:
    """A TV picture with this many icons per side over a changing background."""
    noise = RNG.integers(60, 200, (45, 80, 3), dtype=np.uint8)
    picture = Image.fromarray(noise).resize((1280, 720), Image.Resampling.BICUBIC)
    for side, count in (("left", left), ("right", right)):
        for slot in range(count):
            x = round(ICON_X[side] + slot * ICON_PITCH) - 7 + shift[0]
            picture.paste(Image.fromarray(ICON[side]), (x, ICON_Y - 7 + shift[1]))
    out = io.BytesIO()
    picture.save(out, "JPEG", quality=92)
    return out.getvalue()


def play(*counts: tuple[int, int], shift: tuple[int, int] = (0, 0)):
    """Strips per side for a run of frames."""
    strips = [icon_strips(frame(*c, shift=shift)) for c in counts]
    return [s["left"] for s in strips], [s["right"] for s in strips]


START = [(3, 3)] * 4


def test_counts_the_icons_still_showing():
    left, right = play(*START, (3, 2), (2, 2), (2, 1), (2, 1))
    assert stocks_left(left).argmax() == 2
    assert stocks_left(right).argmax() == 1


@pytest.mark.parametrize("shift", [(-5, 3), (5, -3), (0, 5)])
def test_tolerates_corners_that_are_a_few_pixels_off(shift):
    left, _ = play(*START, (2, 3), (1, 3), (1, 3), shift=shift)
    assert stocks_left(left).argmax() == 1


def test_one_hidden_icon_does_not_cost_a_stock():
    left, _ = play(*START, (3, 3), (2, 3), (3, 3), (3, 3))
    assert stocks_left(left).argmax() == 3


def test_icons_washed_out_during_play_are_not_a_loss():
    """Nobody plays on with no stocks, so only the last frame can show zero."""
    left, right = play(*START, (1, 1), (1, 0), (1, 0), (0, 1))
    assert finish(left, right, winner_reads={}).winner_side == "right"


def test_an_icon_already_invisible_in_play_proves_nothing_at_the_end():
    left, right = play(*START, (1, 1), (0, 1), (0, 1), (0, 1), (0, 1))
    assert finish(left, right, winner_reads={}).winner_sure < 0.9


def test_unknown_without_a_frame_showing_all_three():
    left, _ = play((1, 1), (1, 1), (1, 1))
    assert stocks_left(left) is None
    assert stocks_left([]) is None


def test_the_side_with_no_icons_lost():
    end = finish(*play(*START, (2, 2), (2, 1), (2, 1), (2, 0)), winner_reads={})
    assert (end.winner_side, end.stocks) == ("left", 2)
    assert end.winner_sure > 0.9
    assert end.stocks_sure > 0.9
    assert not end.unfinished


def test_unseen_last_knockout_goes_to_the_side_on_its_last_stock():
    end = finish(*play(*START, (2, 2), (1, 2), (1, 2)), winner_reads={})
    assert (end.winner_side, end.stocks) == ("right", 2)


def test_one_stock_each_needs_the_results_screen():
    left, right = play(*START, (2, 2), (1, 1), (1, 1))
    assert finish(left, right, winner_reads={}).winner_sure < 0.7
    end = finish(left, right, winner_reads={"right": 2})
    assert (end.winner_side, end.stocks) == ("right", 1)
    assert end.winner_sure > 0.9


def test_stocks_outweigh_one_wrong_results_read():
    left, right = play(*START, (2, 2), (1, 1), (1, 1), (1, 0))
    end = finish(left, right, winner_reads={"right": 1})
    assert end.winner_side == "left"
    assert end.winner_sure < 0.9  # disagreement: ask the human


def test_one_results_read_counts_once():
    sure = finish([], [], winner_reads={"left": 1}).winner_sure
    assert sure == pytest.approx(WINNER_READ_ODDS / (1 + WINNER_READ_ODDS))


def test_results_screen_alone_names_the_winner_but_not_the_stocks():
    end = finish([], [], winner_reads={"left": 1})
    assert end.winner_side == "left"
    assert end.stocks_sure < 0.5


def test_nothing_known_when_nothing_was_seen():
    assert finish([], [], winner_reads={}) is None


def test_both_sides_with_stocks_to_spare_means_someone_quit():
    left, right = play(*START, (3, 2), (3, 2), (3, 2))
    assert finish(left, right, winner_reads={}).unfinished
    assert not finish(left, right, winner_reads={"left": 1}).unfinished


def test_portraits_are_one_small_picture_with_both_meters():
    picture = Image.open(io.BytesIO(portraits(frame(3, 3))))
    assert picture.format == "JPEG"
    assert picture.size == (1000, 250)
