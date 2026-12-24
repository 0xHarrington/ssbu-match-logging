"""Turning a finished match into a confirm card (plans/011 step 2)."""

from typing import Any

import pytest

from match_card import build_card, matt_side_of, sight
from match_tracker import MatchView
from stock_reader import Finish


def view(**fields: Any) -> MatchView:
    end = Finish("left", 2, winner_sure=0.98, stocks_sure=0.95, unfinished=False)
    base: dict[str, Any] = {
        "number": 3,
        "votes": {"Smashville": 5},
        "matt_sides": {"left": 9},
        "fighters": {"left": {"Captain Falcon": 2}, "right": {"Snake": 2}},
        "finish": end,
    }
    return MatchView(**{**base, **fields})


@pytest.mark.parametrize(
    ("left", "right", "side"),
    [
        ("wimwam", "Shayne", "left"),
        ("Shayne", "wimwam", "right"),
        ("shayne", None, "right"),
        (None, "WimWam", "right"),
        ("Matt", "P2", "left"),
        ("wimwam", "wimwam", None),
        ("P1", "P2", None),
        (None, None, None),
    ],
)
def test_names_say_which_side_matt_is_on(left, right, side):
    assert matt_side_of(left, right) == side


def test_card_maps_sides_to_players():
    card = build_card(view(), "s1", assumed_matt_side="right")
    assert card == {
        "captureSessionId": "s1",
        "matchNumber": 3,
        "mattSide": "left",
        "mattCharacter": "Captain Falcon",
        "shayneCharacter": "Snake",
        "winner": "Matt",
        "stocksRemaining": 2,
        "stage": "Smashville",
        "confidence": 0.95,
        "needsReview": [],
        "reading": {
            "winnerSide": "left",
            "stocks": 2,
            "winnerSure": 0.98,
            "stocksSure": 0.95,
        },
    }
    card = build_card(view(matt_sides={"right": 9, "left": 1}), "s1", "left")
    assert (card["winner"], card["mattCharacter"]) == ("Shayne", "Snake")


def test_unsure_winner_and_stocks_are_left_blank():
    end = Finish("left", 2, winner_sure=0.7, stocks_sure=0.99, unfinished=False)
    card = build_card(view(finish=end), "s1", "left")
    assert card["winner"] is None and card["stocksRemaining"] is None
    assert card["needsReview"] == ["winner", "stocksRemaining"]
    assert card["reading"]["winnerSide"] == "left"

    end = Finish("left", 2, winner_sure=0.99, stocks_sure=0.6, unfinished=False)
    card = build_card(view(finish=end), "s1", "left")
    assert (card["winner"], card["stocksRemaining"]) == ("Matt", None)
    assert card["needsReview"] == ["stocksRemaining"]


def test_unreadable_names_fall_back_to_the_switch_and_say_so():
    card = build_card(view(matt_sides={}), "s1", assumed_matt_side="right")
    assert card["winner"] == "Shayne"
    assert card["needsReview"] == ["players"]


def test_nothing_readable_leaves_everything_blank():
    card = build_card(MatchView(number=1), "s1", "left")
    assert card["reading"] is None and card["confidence"] == 0.0
    blank = ("winner", "stocksRemaining", "stage", "mattCharacter", "shayneCharacter")
    assert [card[k] for k in blank] == [None] * 5
    assert card["needsReview"] == [
        "players",
        "fighters",
        "winner",
        "stocksRemaining",
        "stage",
    ]


def test_menu_stage_is_used_only_when_play_did_not_settle_it():
    assert build_card(view(menu_stage="Battlefield"), "s", "left")["stage"] == (
        "Smashville"
    )
    card = build_card(view(votes={}, menu_stage="Battlefield"), "s", "left")
    assert card["stage"] == "Battlefield" and card["needsReview"] == []


class Read:
    def __init__(self, screen_type: str, **fields: Any) -> None:
        self.screen_type = screen_type
        self.left_tag = fields.get("left_tag")
        self.right_tag = fields.get("right_tag")
        self.winner_side = fields.get("winner_side")


ICONS = {"left": "L", "right": "R"}


def test_icons_count_only_where_a_name_is_showing():
    named = Read("gameplay", left_tag="wimwam", right_tag="Shayne")
    seen = sight(named, icons=ICONS, picture=b"x")
    assert seen.icons == ICONS and seen.matt_side == "left" and seen.picture == b"x"
    half = sight(Read("gameplay", left_tag="wimwam"), icons=ICONS, picture=b"x")
    assert half.icons == {"left": "L"} and half.picture is None
    assert sight(Read("gameplay"), icons=ICONS).icons == {}
    results = Read("results", left_tag="wimwam", right_tag="Shayne")
    assert sight(results, icons=ICONS).icons == {}


def test_a_winner_is_believed_only_off_the_battlefield():
    assert sight(Read("gameplay", winner_side="left")).winner_side is None
    assert sight(Read("other", winner_side="left")).winner_side == "left"
