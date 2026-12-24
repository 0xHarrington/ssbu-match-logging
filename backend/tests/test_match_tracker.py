"""StageTracker (plans/011 step 1): match boundaries and stage voting."""

from match_tracker import MIN_REAL_READS, MatchView, StageTracker


def feed(tracker: StageTracker, *frames: tuple[str, str | None]) -> MatchView:
    view = MatchView()
    for screen_type, stage in frames:
        view = tracker.observe("s1", screen_type, stage)
    return view


def test_nothing_seen_yet_is_idle():
    view = feed(StageTracker(), ("other", None))
    assert (view.number, view.in_match, view.stage) == (0, False, None)


def test_single_read_leads_but_is_not_confirmed():
    view = feed(StageTracker(), ("gameplay", "Smashville"))
    assert view.number == 1 and view.in_match
    assert view.stage == "Smashville"
    assert not view.stage_confirmed


def test_two_agreeing_reads_confirm():
    view = feed(StageTracker(), *[("gameplay", "Smashville")] * 2)
    assert view.stage_confirmed


def test_disagreement_blocks_confirmation_until_two_vote_lead():
    tracker = StageTracker()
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
    view = feed(StageTracker(), ("gameplay", "Smashville"), ("gameplay", "Town & City"))
    assert view.stage is None and not view.stage_confirmed


def test_abstaining_frames_do_not_vote():
    view = feed(StageTracker(), ("gameplay", None), ("gameplay", None))
    assert view.in_match and view.stage is None
    assert dict(view.votes) == {}


def test_one_odd_read_does_not_split_a_match():
    view = feed(
        StageTracker(),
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
        StageTracker(),
        ("gameplay", "Smashville"),
        ("gameplay", "Smashville"),
        ("game_splash", None),
        ("results", None),
    )
    assert not view.in_match
    assert view.stage == "Smashville" and view.stage_confirmed


def test_next_match_starts_with_no_votes():
    view = feed(
        StageTracker(),
        *[("gameplay", "Smashville")] * 3,
        *[("other", None)] * 2,
        ("gameplay", None),
    )
    assert view.number == 2 and view.in_match
    assert view.stage is None


def test_stage_named_on_a_menu_is_not_a_vote():
    tracker = StageTracker()
    feed(tracker, ("gameplay", "Smashville"))
    view = feed(tracker, ("stage_select", "Battlefield"))
    assert dict(view.votes) == {"Smashville": 1}


def test_capture_sessions_are_independent():
    tracker = StageTracker()
    tracker.observe("a", "gameplay", "Smashville")
    assert tracker.observe("b", "other", None).number == 0


def test_to_json_shape():
    view = feed(StageTracker(), *[("gameplay", "Smashville")] * 2)
    assert view.to_json() == {
        "number": 1,
        "inMatch": True,
        "stage": "Smashville",
        "stageConfirmed": True,
        "stageVotes": {"Smashville": 2},
        "skipped": False,
    }


PLAY = ("gameplay", "Smashville")
IDLE = ("other", None)


def test_a_thrown_game_is_skipped_once_it_ends():
    tracker = StageTracker()
    view = feed(tracker, IDLE, *[PLAY] * (MIN_REAL_READS - 1))
    assert view.too_short and not view.to_json()["skipped"]
    view = feed(tracker, IDLE, IDLE)
    assert view.to_json()["skipped"]


def test_a_full_length_game_is_kept():
    view = feed(StageTracker(), IDLE, *[PLAY] * MIN_REAL_READS, IDLE, IDLE)
    assert not view.too_short and not view.to_json()["skipped"]


def test_starting_the_camera_mid_match_does_not_skip_it():
    tracker = StageTracker()
    assert not feed(tracker, PLAY, IDLE, IDLE).too_short
    assert feed(tracker, PLAY, IDLE, IDLE).too_short, "the next one was seen start"
