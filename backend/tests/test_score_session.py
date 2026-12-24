"""The recorded-session scorer (plans/011), with no model calls."""

from tools.score_session import (
    Read,
    judge,
    read_frames,
    report,
    report_cards,
    track,
)

TRUTH = [
    {"n": 1, "startS": 10, "endS": 30, "stage": "Smashville"},
    {"n": 2, "startS": 60, "endS": 90, "stage": "Battlefield"},
]


def play(start: int, end: int, stage: str | None) -> list[Read]:
    return [Read(s, "gameplay", stage) for s in range(start, end + 1, 5)]


def idle(start: int, end: int) -> list[Read]:
    return [Read(s, "other", None) for s in range(start, end + 1, 5)]


def results(reads: list[Read]) -> list[str]:
    return [v.result for v in judge(track(reads), TRUTH)[0]]


def test_both_matches_right_passes_the_gate(capsys):
    reads = play(10, 30, "Smashville") + idle(35, 55) + play(60, 90, "Battlefield")
    verdicts, phantom = judge(track(reads), TRUTH)
    assert [v.result for v in verdicts] == ["right", "right"] and phantom == []
    assert report(verdicts, phantom)
    assert "confirmed after 5s median" in capsys.readouterr().out


def test_wrong_confirmed_stage_fails_the_gate():
    reads = play(10, 30, "Smashville") + idle(35, 55)
    reads += play(60, 90, "Small Battlefield")
    verdicts, phantom = judge(track(reads), TRUTH)
    assert [v.result for v in verdicts] == ["right", "wrong"]
    assert not report(verdicts, phantom)


def test_a_wrong_stage_confirmed_early_counts_even_if_corrected_later():
    reads = play(10, 15, "Town & City") + play(20, 45, "Smashville")
    truth = [{"n": 1, "startS": 10, "endS": 45, "stage": "Smashville"}]
    seen = track(reads)
    assert seen[0].stage == "Smashville" and seen[0].confirmed
    assert judge(seen, truth)[0][0].result == "wrong"


def test_missed_unconfirmed_and_merged_matches():
    assert results(play(10, 10, "Smashville")) == ["unconfirmed", "missed"]
    # No idle reads between them: one long match, so the second cannot be right.
    assert results(play(10, 80, "Smashville")) == ["right", "wrong"]


def test_throwaways_must_be_skipped_and_real_games_must_not():
    truth = [{**TRUTH[0], "throwaway": True}, TRUTH[1]]
    short = idle(0, 5) + play(10, 30, "Smashville") + idle(35, 55)
    long = play(60, 85, "Battlefield")
    verdicts, phantom = judge(track(short + long), truth)
    assert [v.result for v in verdicts] == ["skipped", "right"]
    assert report(verdicts, phantom)
    verdicts, _ = judge(track(short + play(60, 80, "Battlefield")), truth)
    assert verdicts[1].result == "dropped"
    verdicts, phantom = judge(track(play(10, 35, "Smashville") + long), truth)
    assert verdicts[0].result == "kept" and not report(verdicts, phantom)


def test_split_match_and_phantom():
    reads = play(10, 15, "Smashville") + idle(20, 25) + play(30, 30, "Smashville")
    reads += idle(35, 100) + play(200, 210, "Smashville")
    verdicts, phantom = judge(track(reads), TRUTH)
    assert verdicts[0].result == "split"
    assert [(m.start, m.end) for m in phantom] == [(200, 210)]


def test_reads_are_cached_and_failures_reported(tmp_path):
    for second in (0, 5, 10):
        (tmp_path / f"{second:05d}.jpg").write_bytes(str(second).encode())
    frames = sorted(tmp_path.glob("*.jpg"))
    calls: list[bytes] = []

    def read_one(second: int, jpeg: bytes) -> Read:
        calls.append(jpeg)
        if jpeg == b"5" and len(calls) <= 3:
            raise RuntimeError("overloaded")
        return Read(second, "gameplay", "Smashville")

    cache = tmp_path / "reads.jsonl"
    reads, errors = read_frames(frames, read_one, cache)
    assert len(reads) == 2 and errors == ["00005.jpg: overloaded"]
    reads, errors = read_frames(frames, read_one, cache)
    assert len(calls) == 4 and errors == []
    assert sorted(r.second for r in reads) == [0, 5, 10]
    assert {r.stage for r in reads} == {"Smashville"}


LOGGED = {
    "n": 1,
    "startS": 10,
    "endS": 40,
    "stage": "Smashville",
    "winner": "Matt",
    "loggedWinner": "Matt",
    "loggedStocks": 2,
    "loggedMatt": "Captain Falcon",
    "loggedShayne": "Snake",
}


def named_match(winner_side: str | None) -> list[Read]:
    fighters = {"left": "Captain Falcon", "right": "Snake"}
    play = [
        Read(s, "gameplay", "Smashville", "wimwam", "Shayne", None, fighters)
        for s in range(10, 41, 5)
    ]
    after = [Read(s, "results", None, None, None, winner_side) for s in (45, 50, 55)]
    return [*idle(0, 5), *play, *after, *idle(60, 80)]


def test_cards_are_compared_field_by_field(capsys):
    verdicts, _ = judge(track(named_match("left")), [LOGGED])
    assert not report_cards(verdicts), "no icons, so the stocks stay blank"
    out = capsys.readouterr().out
    assert "winner: 1 right, 0 blank, 0 wrong" in out
    assert "stocksRemaining: 0 right, 1 blank, 0 wrong" in out
    assert "mattCharacter: 1 right" in out and "shayneCharacter: 1 right" in out
    assert "card 20s after play" in out


def test_a_wrong_card_fails_the_gate_and_a_missing_one_is_blank(capsys):
    verdicts, _ = judge(track(named_match("right")), [LOGGED])
    assert not report_cards(verdicts)
    assert "wrong winner in match 1: Shayne for Matt" in capsys.readouterr().out
    verdicts, _ = judge([], [LOGGED])
    assert not report_cards(verdicts)
    assert "no card" in capsys.readouterr().out


def test_unlogged_matches_have_no_card_to_compare(capsys):
    verdicts, _ = judge(track(named_match("left")), [TRUTH[0]])
    assert not report_cards(verdicts)
    assert "no logged matches" in capsys.readouterr().out
