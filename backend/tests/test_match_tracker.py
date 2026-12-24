"""MatchTracker (plans/011): match boundaries, votes, and when a match is done."""

import numpy as np
import pytest

import match_tracker
from match_tracker import (
    LAST_CALL_MISSES,
    MIN_REAL_READS,
    MatchTracker,
    MatchView,
    Sighting,
)
from stock_reader import Finish


def feed(tracker: MatchTracker, *frames: tuple[str, str | None]) -> MatchView:
    view = MatchView()
    for screen_type, stage in frames:
        view, _ = tracker.observe("s1", Sighting(screen_type, stage=stage))
    return view


def test_nothing_seen_yet_is_idle():
    view = feed(MatchTracker(), ("other", None))
    assert (view.number, view.in_match, view.stage) == (0, False, None)


def test_single_read_leads_but_is_not_confirmed():
    view = feed(MatchTracker(), ("gameplay", "Smashville"))
    assert view.number == 1 and view.in_match
    assert view.stage == "Smashville"
    assert not view.stage_confirmed


def test_two_agreeing_reads_confirm():
    view = feed(MatchTracker(), *[("gameplay", "Smashville")] * 2)
    assert view.stage_confirmed


def test_disagreement_blocks_confirmation_until_two_vote_lead():
    tracker = MatchTracker()
    view = feed(
        tracker,
        ("gameplay", "Battlefield"),
        ("gameplay", "Battlefield"),
        ("gameplay", "Small Battlefield"),
    )
    assert view.stage == "Battlefield" and not view.stage_confirmed
    view = feed(tracker, ("gameplay", "Battlefield"))
    assert view.stage_confirmed


def test_tie_reports_no_stage():
    view = feed(MatchTracker(), ("gameplay", "Smashville"), ("gameplay", "Town & City"))
    assert view.stage is None and not view.stage_confirmed


def test_abstaining_frames_do_not_vote():
    view = feed(MatchTracker(), ("gameplay", None), ("gameplay", None))
    assert view.in_match and view.stage is None
    assert dict(view.votes) == {}


def test_one_odd_read_does_not_split_a_match():
    view = feed(
        MatchTracker(),
        ("gameplay", "Smashville"),
        ("other", None),
        ("gameplay", "Smashville"),
        ("other", None),
        ("gameplay", "Smashville"),
    )
    assert view.number == 1 and view.in_match
    assert dict(view.votes) == {"Smashville": 3}


def test_two_consecutive_misses_end_the_match_and_keep_its_stage():
    view = feed(
        MatchTracker(),
        ("gameplay", "Smashville"),
        ("gameplay", "Smashville"),
        ("game_splash", None),
        ("results", None),
    )
    assert not view.in_match
    assert view.stage == "Smashville" and view.stage_confirmed


def test_next_match_starts_with_no_votes():
    view = feed(
        MatchTracker(),
        *[("gameplay", "Smashville")] * 3,
        *[("other", None)] * 2,
        ("gameplay", None),
    )
    assert view.number == 2 and view.in_match
    assert view.stage is None


def test_stage_named_on_a_menu_is_not_a_vote():
    tracker = MatchTracker()
    feed(tracker, ("gameplay", "Smashville"))
    view = feed(tracker, ("stage_select", "Battlefield"))
    assert dict(view.votes) == {"Smashville": 1}


def test_capture_sessions_are_independent():
    tracker = MatchTracker()
    tracker.observe("a", Sighting("gameplay", stage="Smashville"))
    assert tracker.observe("b", Sighting("other"))[0].number == 0


def test_to_json_shape():
    view = feed(MatchTracker(), *[("gameplay", "Smashville")] * 2)
    assert view.to_json() == {
        "number": 1,
        "inMatch": True,
        "stage": "Smashville",
        "stageConfirmed": True,
        "stageVotes": {"Smashville": 2},
        "skipped": None,
    }


PLAY = ("gameplay", "Smashville")
IDLE = ("other", None)


def test_a_thrown_game_is_skipped_once_it_ends():
    tracker = MatchTracker()
    view = feed(tracker, IDLE, *[PLAY] * (MIN_REAL_READS - 1))
    assert view.too_short and not view.to_json()["skipped"]
    view = feed(tracker, IDLE, IDLE)
    assert view.to_json()["skipped"] == "short"


def test_a_full_length_game_is_kept():
    view = feed(MatchTracker(), IDLE, *[PLAY] * MIN_REAL_READS, IDLE, IDLE)
    assert not view.too_short and not view.to_json()["skipped"]


def test_starting_the_camera_mid_match_does_not_skip_it():
    tracker = MatchTracker()
    assert not feed(tracker, PLAY, IDLE, IDLE).too_short
    assert feed(tracker, PLAY, IDLE, IDLE).too_short, "the next one was seen start"


# --- evidence and closing (step 2) ------------------------------------------

STRIP = np.zeros((32, 67, 3), dtype=np.uint8)
LOBBY = Sighting("other")


def playing(**seen) -> Sighting:
    return Sighting("gameplay", **seen)


def run(tracker: MatchTracker, *frames: Sighting) -> list[MatchView]:
    """Every match the tracker reported as finished, in order."""
    ended = [tracker.observe("s1", frame)[1] for frame in frames]
    return [view for view in ended if view is not None]


@pytest.fixture()
def finish_as(monkeypatch):
    """Script what the stock reader concludes."""

    def script(**fields) -> None:
        base = {"winner_side": "left", "stocks": 2, "winner_sure": 0.99}
        end = Finish(**{**base, "stocks_sure": 0.99, "unfinished": False, **fields})
        monkeypatch.setattr(match_tracker, "finish", lambda *_: end)

    return script


def test_play_gathers_sides_fighters_and_icons():
    tracker = MatchTracker()
    seen = playing(
        matt_side="right",
        fighters={"left": "Snake", "right": "Captain Falcon"},
        icons={"left": STRIP, "right": STRIP},
        picture=b"frame",
    )
    tracker.observe("s1", seen)
    view, _ = tracker.observe("s1", seen)
    assert view.matt_side == "right"
    assert view.fighter("left") == "Snake"
    assert view.fighter("right") == "Captain Falcon"
    assert view.fighters_settled
    assert [len(strips) for strips in view.icons.values()] == [2, 2]
    assert view.picture == b"frame"


def test_one_fighter_read_is_not_enough():
    view, _ = MatchTracker().observe("s1", playing(fighters={"left": "Ike"}))
    assert view.fighter("left") is None and not view.fighters_settled


def test_icons_on_the_game_screen_still_count_but_not_later_ones():
    tracker = MatchTracker()
    icons = {"left": STRIP, "right": STRIP}
    splash = Sighting("game_splash", icons=icons)
    for frame in (playing(icons=icons), splash, LOBBY, splash):
        view, _ = tracker.observe("s1", frame)
    assert len(view.icons["left"]) == 2


def test_match_is_reported_once_when_the_results_agree(finish_as):
    finish_as()
    tracker = MatchTracker()
    results = Sighting("results", winner_side="left")
    play = [playing()] * MIN_REAL_READS
    assert run(tracker, LOBBY, *play, LOBBY) == []
    ended = run(tracker, results, results, *[LOBBY] * 5)
    assert [(view.number, view.finish.stocks) for view in ended] == [(1, 2)]


def test_without_a_results_read_it_waits_for_the_last_call(finish_as):
    finish_as()
    tracker = MatchTracker()
    run(tracker, LOBBY, *[playing()] * MIN_REAL_READS)
    assert run(tracker, *[LOBBY] * (LAST_CALL_MISSES - 1)) == []
    assert len(run(tracker, LOBBY)) == 1


def test_unsure_results_wait_for_the_last_call(finish_as):
    finish_as(winner_sure=0.6)
    tracker = MatchTracker()
    results = Sighting("results", winner_side="right")
    run(tracker, LOBBY, *[playing()] * MIN_REAL_READS)
    assert run(tracker, *[results] * (LAST_CALL_MISSES - 1)) == []
    assert len(run(tracker, LOBBY)) == 1


def test_a_new_match_closes_the_one_before(finish_as):
    finish_as()
    tracker = MatchTracker()
    play = [playing(stage="Smashville")] * MIN_REAL_READS
    ended = run(tracker, LOBBY, *play, LOBBY, LOBBY, playing())
    assert [view.number for view in ended] == [1]
    assert ended[0].stage == "Smashville"
    assert tracker.current("s1").number == 2


def test_thrown_games_are_never_reported(finish_as):
    finish_as()
    tracker = MatchTracker()
    short = [playing()] * (MIN_REAL_READS - 1)
    assert run(tracker, LOBBY, *short, *[LOBBY] * 6) == []


def test_a_quit_with_stocks_left_is_skipped_and_says_so(finish_as):
    finish_as(unfinished=True)
    tracker = MatchTracker()
    play = [playing()] * MIN_REAL_READS
    assert run(tracker, LOBBY, *play, *[LOBBY] * 6) == []
    assert tracker.current("s1").to_json()["skipped"] == "quit"


def test_a_glimpse_with_nothing_readable_is_not_reported():
    tracker = MatchTracker()
    assert run(tracker, playing(), *[LOBBY] * 6) == []
    unread = run(tracker, *[playing()] * MIN_REAL_READS, *[LOBBY] * 6)
    assert [view.finish for view in unread] == [None]


def test_winner_seen_before_the_first_match_is_ignored():
    tracker = MatchTracker()
    view, _ = tracker.observe("s1", Sighting("results", winner_side="left"))
    assert dict(view.winner_reads) == {}


def test_stage_picked_on_the_menu_belongs_to_the_next_match_only():
    tracker = MatchTracker()
    picked = Sighting("stage_select", stage="Battlefield")
    view, _ = tracker.observe("s1", picked)
    view, _ = tracker.observe("s1", playing())
    assert view.menu_stage == "Battlefield"
    run(tracker, LOBBY, LOBBY)
    view, _ = tracker.observe("s1", playing())
    assert view.menu_stage is None
