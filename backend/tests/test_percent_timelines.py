"""Percent timelines posted by the capture page."""

import copy
from pathlib import Path
from typing import Any

import pytest

import percent_timelines
from percent_timelines import (
    BadTimeline,
    PercentStore,
    compare_stocks,
    parse_timeline,
)
from storage import _atomic_replace

SIDE = {
    "points": [[10.0, 0], [12.3, 15.1]],
    "knockouts": [{"at": 30.2, "percent": 95.2}],
    "lastSeenAt": 60.0,
}
TIMELINE: dict[str, Any] = {
    "captureSessionId": "11111111-2222-3333-4444-555555555555",
    "matchNumber": 4,
    "startedAt": 10.0,
    "endedAt": 60.0,
    "joinedLate": False,
    "stocksLost": [3, 1],
    "winner": 1,
    "stocksLeft": 2,
    "sides": [SIDE, SIDE],
}


def changed(**fields: Any) -> dict[str, Any]:
    return {**copy.deepcopy(TIMELINE), **fields}


def test_round_trip_through_the_api(client: Any) -> None:
    assert client.post("/api/percents", json=TIMELINE).status_code == 200
    session = TIMELINE["captureSessionId"]
    body = client.get(f"/api/percents/{session}/4").get_json()
    assert body["timeline"]["stocksLost"] == [3, 1]
    assert body["timeline"]["sides"][0]["points"] == [[10.0, 0.0], [12.3, 15.1]]
    assert client.get(f"/api/percents/{session}/5").status_code == 404


def test_the_match_log_is_not_touched(client: Any, data_dir: Path) -> None:
    before = (data_dir / "game_results.csv").read_bytes()
    client.post("/api/percents", json=TIMELINE)
    assert (data_dir / "game_results.csv").read_bytes() == before


def test_unknown_values_may_be_null() -> None:
    parsed = parse_timeline(
        changed(matchNumber=None, stocksLost=None, winner=None, stocksLeft=None)
    )
    assert parsed["stocksLost"] is None and parsed["winner"] is None


def test_extra_fields_are_dropped() -> None:
    assert "note" not in parse_timeline(changed(note="x"))


@pytest.mark.parametrize(
    "fields",
    [
        {"captureSessionId": "../../etc/passwd"},
        {"captureSessionId": ""},
        {"captureSessionId": 5},
        {"matchNumber": -1},
        {"matchNumber": True},
        {"startedAt": "10"},
        {"startedAt": float("nan")},
        {"endedAt": 5.0},
        {"joinedLate": None},
        {"stocksLost": [3]},
        {"stocksLost": [3, None]},
        {"winner": 2},
        {"stocksLeft": 4},
        {"sides": [SIDE]},
        {"sides": [SIDE, None]},
        {"sides": [SIDE, {**SIDE, "points": []}]},
        {"sides": [SIDE, {**SIDE, "points": [[1, 2, 3]]}]},
        {"sides": [SIDE, {**SIDE, "points": [[1, 1000]]}]},
        {"sides": [SIDE, {**SIDE, "points": [[1, 1]] * 3001}]},
        {"sides": [SIDE, {**SIDE, "knockouts": ["x"]}]},
    ],
)
def test_bad_timelines_are_refused(client: Any, fields: dict[str, Any]) -> None:
    with pytest.raises(BadTimeline):
        parse_timeline(changed(**fields))
    if "startedAt" not in fields:  # NaN is not valid JSON to send
        res = client.post("/api/percents", json=changed(**fields))
        assert res.status_code == 400


def test_not_an_object_and_too_large(client: Any) -> None:
    assert client.post("/api/percents", data="nonsense").status_code == 400
    big = b" " * (percent_timelines.MAX_BODY_BYTES + 1)
    res = client.post("/api/percents", data=big, content_type="application/json")
    assert res.status_code == 413


def test_posting_a_match_again_replaces_it(tmp_path: Path) -> None:
    store = PercentStore(str(tmp_path), _atomic_replace)
    first = store.save(parse_timeline(TIMELINE))
    second = store.save(parse_timeline(changed(stocksLeft=1)))
    assert first == second
    found = store.for_match(TIMELINE["captureSessionId"], 4)
    assert found is not None and found["stocksLeft"] == 1


def test_a_damaged_file_is_skipped(tmp_path: Path) -> None:
    store = PercentStore(str(tmp_path), _atomic_replace)
    name = store.save(parse_timeline(TIMELINE))
    Path(store.folder, name).write_text("{")
    assert store.for_match(TIMELINE["captureSessionId"], 4) is None


def test_the_oldest_files_go_first(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(percent_timelines, "MAX_FILES", 2)
    store = PercentStore(str(tmp_path), _atomic_replace)
    for start in (10.0, 20.0, 30.0):
        store.save(parse_timeline(changed(startedAt=start)))
    assert [n[:12] for n in sorted(p.name for p in Path(store.folder).iterdir())] == [
        "000000000020",
        "000000000030",
    ]


@pytest.mark.parametrize(
    ("fields", "side", "stocks", "expected"),
    [
        ({}, "right", 2, "agree"),
        ({}, "right", 1, "differ"),
        ({}, "left", 2, "differ"),
        ({}, None, 2, "unknown"),
        ({}, "right", None, "unknown"),
        ({"stocksLeft": None}, "right", 2, "unknown"),
        ({"winner": None, "stocksLeft": None}, "left", 2, "unknown"),
    ],
)
def test_stock_readings_are_compared(
    fields: dict[str, Any], side: Any, stocks: int | None, expected: str
) -> None:
    assert compare_stocks(changed(**fields), side, stocks) == expected


def test_a_missing_timeline_is_not_a_disagreement() -> None:
    assert compare_stocks(None, "left", 2) == "unknown"
