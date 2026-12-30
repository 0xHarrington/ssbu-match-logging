"""Which percent timeline belongs to which logged match."""

import builtins
import json
import shutil
import threading
from datetime import UTC, datetime, timedelta
from pathlib import Path
from types import ModuleType
from typing import Any

import pandas as pd
import pytest

import game_data
from match_links import MatchLinks
from percent_timelines import PercentStore
from storage import _atomic_replace
from vision import PendingQueue

SESSION = "11111111-2222-3333-4444-555555555555"
CARD: dict[str, Any] = {
    "captureSessionId": SESSION,
    "matchNumber": 4,
    "mattSide": "left",
    "shayneCharacter": "Donkey Kong",
    "mattCharacter": "Captain Falcon",
    "winner": "Matt",
    "stocksRemaining": 2,
    "stage": "Battlefield",
    "needsReview": [],
}
LOGGED_FIELDS = (
    "shayneCharacter",
    "mattCharacter",
    "winner",
    "stocksRemaining",
    "stage",
)
SIDE = {"points": [[10.0, 0.0], [12.3, 15.1]], "knockouts": [], "lastSeenAt": 60.0}
TIMELINE: dict[str, Any] = {
    "captureSessionId": SESSION,
    "matchNumber": 4,
    "startedAt": 10.0,
    "endedAt": 60.0,
    "joinedLate": False,
    "interrupted": False,
    "endSeen": True,
    "stocksLost": [3, 1],
    "winner": 1,
    "stocksLeft": 2,
    "sides": [SIDE, SIDE],
}
# TIMELINE ends at 60; a card is queued 10 to 20 s after play stops.
QUEUED_AT = 75.0
NO_TIMELINE = {"success": False, "message": "No timeline"}


class Phone:
    """The capture page and the session page, as far as the server can tell."""

    def __init__(self, appmod: ModuleType, client: Any, data_dir: Path) -> None:
        self.service = appmod.vision_service
        self.client = client
        self.csv = data_dir / "game_results.csv"
        self.links_file = data_dir / "vision" / "match_links.json"
        self.clock = QUEUED_AT
        self.service.queue = PendingQueue(now=lambda: self.clock)

    def confirm(
        self,
        edits: dict[str, Any] | None = None,
        queued_at: float = QUEUED_AT,
        **card: Any,
    ) -> Any:
        self.clock = queued_at
        item = self.service.queue.add({**CARD, **card}, None)
        final = {**{k: item[k] for k in LOGGED_FIELDS}, **(edits or {})}
        return self.client.post(f"/api/vision/pending/{item['id']}/confirm", json=final)

    def confirm_id(self, **card: Any) -> str:
        assert self.confirm(**card).status_code == 200
        return self.confirm_event()["matchId"]

    def send_timeline(self, **fields: Any) -> dict[str, Any]:
        timeline = {**TIMELINE, **fields}
        assert self.client.post("/api/percents", json=timeline).status_code == 200
        return timeline

    def links(self) -> dict[str, Any]:
        return json.loads(self.links_file.read_text())

    def read(self, match_id: str) -> tuple[int, dict[str, Any]]:
        res = self.client.get(f"/api/matches/{match_id}/percents")
        return res.status_code, res.get_json()

    def read_session(self, session_id: str) -> list[dict[str, Any]]:
        res = self.client.get(f"/api/sessions/{session_id}/percents")
        body = res.get_json()
        assert res.status_code == 200
        assert body.keys() == {"success", "percents"} and body["success"]
        return body["percents"]

    def session_of(self, match_id: str) -> str:
        rows = self.rows()
        return rows[rows["match_id"] == match_id]["session_id"].item()

    def linked(self) -> list[str]:
        body = self.client.get("/api/percents/linked").get_json()
        assert body.keys() == {"success", "matchIds"} and body["success"]
        return body["matchIds"]

    def rows(self) -> pd.DataFrame:
        return pd.read_csv(self.csv, dtype=str, keep_default_na=False)

    def id_of(self, matt_character: str) -> str:
        rows = self.rows()
        return rows[rows["matt_character"] == matt_character]["match_id"].item()

    def confirm_event(self) -> dict[str, Any]:
        lines = Path(self.service.store.log_path).read_text().splitlines()
        return [e for e in map(json.loads, lines) if e["type"] == "confirm"][-1]


@pytest.fixture()
def phone(
    appmod: ModuleType, client: Any, data_dir: Path, monkeypatch: pytest.MonkeyPatch
) -> Phone:
    monkeypatch.setattr(appmod.vision_service, "queue", PendingQueue())
    vision = data_dir / "vision"
    for file in (vision / "log.jsonl", *vision.glob("match_links.json*")):
        file.unlink(missing_ok=True)
    folder = Path(appmod.percent_store.folder)
    shutil.rmtree(folder)
    folder.mkdir()
    return Phone(appmod, client, data_dir)


# --- the id of the row just written ----------------------------------------


def test_the_id_is_right_when_another_match_is_logged_straight_after(
    phone: Phone, monkeypatch: pytest.MonkeyPatch
) -> None:
    real_write = game_data._atomic_write_csv

    def write_then_someone_else_logs(df: pd.DataFrame, path: str) -> None:
        other = {**df.iloc[-1], "matt_character": "Kirby", "match_id": "someoneelse1"}
        real_write(pd.concat([df, pd.DataFrame([other])], ignore_index=True), path)

    monkeypatch.setattr(game_data, "_atomic_write_csv", write_then_someone_else_logs)
    assert phone.confirm().status_code == 200
    assert phone.rows().iloc[-1]["match_id"] == "someoneelse1"
    assert phone.confirm_event()["matchId"] == phone.id_of("Captain Falcon")


def test_the_id_is_right_when_loading_the_log_drops_the_new_row(phone: Phone) -> None:
    # pandas reads "N/A" back as a missing name, and _load_data drops such rows.
    assert phone.confirm(edits={"mattCharacter": "N/A"}).status_code == 200
    assert phone.confirm_event()["matchId"] == phone.id_of("N/A")


# --- confirming writes the link --------------------------------------------


def test_confirm_links_the_match_to_its_timeline(phone: Phone) -> None:
    match_id = phone.confirm_id()
    link = phone.links()[match_id]
    assert link.pop("cardCreatedAt") == QUEUED_AT
    linked_at = datetime.fromisoformat(link.pop("linkedAt"))
    assert linked_at.utcoffset() == timedelta(0)
    assert abs(datetime.now(UTC) - linked_at) < timedelta(minutes=1)
    assert link == {
        "captureSessionId": SESSION,
        "matchNumber": 4,
        "mattSide": "left",
        "sidesSure": True,
    }
    assert match_id == phone.id_of("Captain Falcon")


def test_the_confirm_event_says_which_timeline(phone: Phone) -> None:
    phone.confirm(mattSide="right")
    event = phone.confirm_event()
    assert event["captureSessionId"] == SESSION
    assert (event["matchNumber"], event["mattSide"]) == (4, "right")


def test_two_confirms_in_a_row_keep_both_links(phone: Phone) -> None:
    first = phone.confirm_id(matchNumber=4)
    second = phone.confirm_id(matchNumber=5)
    assert first != second
    assert {k: v["matchNumber"] for k, v in phone.links().items()} == {
        first: 4,
        second: 5,
    }


def test_links_written_at_the_same_time_are_all_kept(tmp_path: Path) -> None:
    links = MatchLinks(str(tmp_path), _atomic_replace)
    card = {**CARD, "createdAt": QUEUED_AT, "sidesSure": True}
    writers = [
        threading.Thread(target=links.remember, args=(f"match{i}", card))
        for i in range(8)
    ]
    for writer in writers:
        writer.start()
    for writer in writers:
        writer.join(timeout=10)
    assert links.all().keys() == {f"match{i}" for i in range(8)}


@pytest.mark.parametrize(
    "missing",
    [
        {"matchNumber": None},
        {"captureSessionId": None},
        {"captureSessionId": ""},
        {"mattSide": None},
        {"mattSide": None, "needsReview": ["players"]},
    ],
)
def test_a_card_without_the_facts_is_logged_but_not_linked(
    phone: Phone, missing: dict[str, Any]
) -> None:
    before = len(phone.rows())
    match_id = phone.confirm_id(**missing)
    assert len(phone.rows()) == before + 1
    assert not phone.links_file.exists()
    assert phone.read(match_id) == (404, NO_TIMELINE)


def test_a_failed_link_write_still_logs_the_match(
    phone: Phone, appmod: ModuleType, monkeypatch: pytest.MonkeyPatch
) -> None:
    def full_disk(path: str, write: Any) -> None:
        raise OSError("No space left on device")

    monkeypatch.setattr(appmod.match_links, "_replace", full_disk)
    before = len(phone.rows())
    res = phone.confirm()
    assert res.status_code == 200 and res.get_json()["success"]
    assert len(phone.rows()) == before + 1
    assert phone.service.queue.list() == []
    assert not phone.links_file.exists()


def test_the_match_log_keeps_its_columns(phone: Phone) -> None:
    before = phone.csv.read_text().splitlines()[0]
    phone.confirm()
    assert phone.csv.read_text().splitlines()[0] == before


# --- reading ---------------------------------------------------------------


def test_a_timeline_that_arrives_after_the_confirm_is_served(phone: Phone) -> None:
    match_id = phone.confirm_id()
    assert phone.read(match_id) == (404, NO_TIMELINE)
    assert phone.linked() == []

    timeline = phone.send_timeline()
    percents = {
        "matchId": match_id,
        "mattSide": "left",
        "sidesSure": True,
        "timeline": timeline,
    }
    assert phone.read(match_id) == (200, {"success": True, "percents": percents})
    assert phone.linked() == [match_id]


def test_matts_side_is_kept_per_match(phone: Phone) -> None:
    left = phone.confirm_id(matchNumber=4, mattSide="left")
    right = phone.confirm_id(matchNumber=5, mattSide="right", queued_at=145.0)
    phone.send_timeline(matchNumber=4)
    phone.send_timeline(matchNumber=5, startedAt=70.0, endedAt=130.0)
    assert phone.read(left)[1]["percents"]["mattSide"] == "left"
    assert phone.read(right)[1]["percents"]["mattSide"] == "right"


def test_linked_lists_only_matches_whose_own_timeline_is_there(phone: Phone) -> None:
    here = phone.confirm_id(matchNumber=4)
    phone.confirm_id(matchNumber=5)
    phone.confirm_id(captureSessionId="another-session")
    phone.send_timeline(matchNumber=4)
    phone.send_timeline(captureSessionId="never-confirmed")
    assert phone.linked() == [here]


def test_linked_notices_a_replaced_and_a_removed_timeline(
    phone: Phone, appmod: ModuleType
) -> None:
    match_id = phone.confirm_id()
    phone.send_timeline(matchNumber=None)
    assert phone.linked() == []
    phone.send_timeline(matchNumber=4)
    assert phone.linked() == [match_id]
    for file in Path(appmod.percent_store.folder).iterdir():
        file.unlink()
    assert phone.linked() == []
    assert phone.read(match_id) == (404, NO_TIMELINE)


def test_linked_parses_each_file_once_and_only_for_linked_sessions(
    phone: Phone, appmod: ModuleType, monkeypatch: pytest.MonkeyPatch
) -> None:
    match_id = phone.confirm_id()
    phone.send_timeline()
    phone.send_timeline(captureSessionId="never-confirmed")
    parsed: list[str] = []
    real_load = PercentStore._load

    def counting_load(store: PercentStore, name: str) -> dict[str, Any] | None:
        parsed.append(name)
        return real_load(store, name)

    monkeypatch.setattr(PercentStore, "_load", counting_load)
    assert [phone.linked() for _ in range(3)] == [[match_id]] * 3
    assert parsed == [f"000000000010_{SESSION}.json"]


def test_a_damaged_timeline_counts_as_absent(phone: Phone, appmod: ModuleType) -> None:
    match_id = phone.confirm_id()
    phone.send_timeline()
    (file,) = Path(appmod.percent_store.folder).iterdir()
    file.write_text("{")
    assert phone.linked() == []
    assert phone.read(match_id) == (404, NO_TIMELINE)


@pytest.mark.parametrize(
    "match_id", ["nope", "..", "%2e%2e%2fmatch_links", "a%00b", "' OR 1=1 --"]
)
def test_an_unknown_or_hostile_id_finds_nothing(phone: Phone, match_id: str) -> None:
    phone.confirm()
    phone.send_timeline()
    res = phone.client.get(f"/api/matches/{match_id}/percents")
    assert res.status_code == 404


# --- a whole session at once ------------------------------------------------


def test_a_session_gives_each_timeline_as_its_own_match_does(phone: Phone) -> None:
    first = phone.confirm_id(matchNumber=4, mattSide="left")
    second = phone.confirm_id(matchNumber=5, mattSide="right", queued_at=145.0)
    # The later match's timeline arrives first.
    phone.send_timeline(matchNumber=5, startedAt=70.0, endedAt=130.0)
    phone.send_timeline(matchNumber=4)
    percents = phone.read_session(phone.session_of(first))
    assert [item["matchId"] for item in percents] == [first, second]
    assert percents == [phone.read(m)[1]["percents"] for m in (first, second)]


def test_a_session_leaves_out_matches_without_a_timeline(phone: Phone) -> None:
    here = phone.confirm_id(matchNumber=4)
    phone.confirm_id(matchNumber=5)
    phone.confirm_id(captureSessionId=None)
    phone.send_timeline(matchNumber=4)
    percents = phone.read_session(phone.session_of(here))
    assert [item["matchId"] for item in percents] == [here]


def test_a_session_gives_only_its_own_matches(phone: Phone) -> None:
    tonight = phone.confirm_id()
    phone.send_timeline()
    links = phone.links()
    phone.links_file.write_text(
        json.dumps({**links, "seedmatch0001": links[tonight], "gone": links[tonight]})
    )
    sessions = [phone.session_of(m) for m in (tonight, "seedmatch0001")]
    found = [[p["matchId"] for p in phone.read_session(s)] for s in sessions]
    assert found == [[tonight], ["seedmatch0001"]]


def test_a_session_with_a_damaged_timeline_keeps_the_others(
    phone: Phone, appmod: ModuleType
) -> None:
    broken = phone.confirm_id(matchNumber=4)
    fine = phone.confirm_id(matchNumber=5, queued_at=145.0)
    phone.send_timeline(matchNumber=4)
    phone.send_timeline(matchNumber=5, startedAt=70.0, endedAt=130.0)
    folder = Path(appmod.percent_store.folder)
    (folder / f"000000000010_{SESSION}.json").write_text("{")
    percents = phone.read_session(phone.session_of(broken))
    assert [item["matchId"] for item in percents] == [fine]


@pytest.mark.parametrize(
    "session_id",
    ["2025-12-11-21", "1999-01-01-00", "current", "%2e%2e", "' OR 1=1 --"],
)
def test_a_session_with_no_timelines_is_an_empty_list(
    phone: Phone, session_id: str
) -> None:
    phone.confirm()
    phone.send_timeline()
    assert phone.read_session(session_id) == []


def test_the_reads_need_the_same_login_as_their_neighbours(
    phone: Phone, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setenv("SITE_PASSWORD", "secret")
    urls = (
        "/api/matches/x/percents",
        "/api/sessions/x/percents",
        "/api/percents/linked",
        "/api/matches",
    )
    for url in urls:
        assert phone.client.get(url).status_code == 401
    ok = phone.client.get("/api/percents/linked", auth=("matt", "secret"))
    assert ok.status_code == 200


# --- sides that were a guess -----------------------------------------------

GUESSED = {"needsReview": ["players", "stage"]}
SWAPPED = {"mattCharacter": "Donkey Kong", "shayneCharacter": "Captain Falcon"}


def sides_after(phone: Phone, edits: dict[str, Any], **card: Any) -> tuple[str, bool]:
    """Matt's side as stored, checked to be the same wherever it is given."""
    match_id = phone.confirm_id(edits=edits, **card)
    phone.send_timeline()
    link, event = phone.links()[match_id], phone.confirm_event()
    percents = phone.read(match_id)[1]["percents"]
    sides = (link["mattSide"], link["sidesSure"])
    assert (event["mattSide"], event["sidesSure"]) == sides
    assert (percents["mattSide"], percents["sidesSure"]) == sides
    return sides


@pytest.mark.parametrize(("guess", "other"), [("left", "right"), ("right", "left")])
def test_swapping_the_fighters_corrects_a_guessed_side(
    phone: Phone, guess: str, other: str
) -> None:
    assert sides_after(phone, SWAPPED, mattSide=guess, **GUESSED) == (other, False)


@pytest.mark.parametrize(
    "edits",
    [
        {},
        {"winner": "Shayne", "stocksRemaining": 1},
        {"mattCharacter": "Fox"},
        {"mattCharacter": "Donkey Kong"},
        {"mattCharacter": "Donkey Kong", "shayneCharacter": "Fox"},
    ],
)
@pytest.mark.parametrize("guess", ["left", "right"])
def test_any_other_edit_keeps_a_guessed_side(
    phone: Phone, guess: str, edits: dict[str, Any]
) -> None:
    assert sides_after(phone, edits, mattSide=guess, **GUESSED) == (guess, False)


@pytest.mark.parametrize("side", ["left", "right"])
def test_sides_read_from_the_names_never_flip(phone: Phone, side: str) -> None:
    review = ["stage"]
    assert sides_after(phone, SWAPPED, mattSide=side, needsReview=review) == (
        side,
        True,
    )


@pytest.mark.parametrize(
    "fighters",
    [
        {"mattCharacter": "Fox", "shayneCharacter": "Fox"},
        {"mattCharacter": None, "shayneCharacter": "Donkey Kong"},
        {"mattCharacter": None, "shayneCharacter": None},
    ],
)
def test_a_guess_stands_when_the_card_did_not_tell_the_fighters_apart(
    phone: Phone, fighters: dict[str, Any]
) -> None:
    edits = {"mattCharacter": "Donkey Kong", "shayneCharacter": "Fox"}
    if fighters["mattCharacter"]:
        edits = {}
    assert sides_after(phone, edits, mattSide="left", **GUESSED, **fighters) == (
        "left",
        False,
    )


# --- match numbers that start again after a server restart ------------------


@pytest.mark.parametrize("arrival", [(100.0, 900.0), (900.0, 100.0)])
def test_a_reused_match_number_leads_to_the_match_of_that_time(
    phone: Phone, arrival: tuple[float, float]
) -> None:
    first = phone.confirm_id(matchNumber=1, queued_at=175.0)
    phone.send_timeline(matchNumber=1, startedAt=arrival[0], endedAt=arrival[0] + 60)
    second = phone.confirm_id(matchNumber=1, queued_at=975.0)
    phone.send_timeline(matchNumber=1, startedAt=arrival[1], endedAt=arrival[1] + 60)

    started = {
        match_id: phone.read(match_id)[1]["percents"]["timeline"]["startedAt"]
        for match_id in (first, second)
    }
    assert started == {first: 100.0, second: 900.0}
    assert phone.linked() == [first, second]


@pytest.mark.parametrize("arrived", [100.0, 900.0])
def test_the_other_match_with_that_number_is_never_shown_instead(
    phone: Phone, arrived: float
) -> None:
    first = phone.confirm_id(matchNumber=1, queued_at=175.0)
    second = phone.confirm_id(matchNumber=1, queued_at=975.0)
    phone.send_timeline(matchNumber=1, startedAt=arrived, endedAt=arrived + 60)
    here, missing = (first, second) if arrived == 100.0 else (second, first)
    assert phone.linked() == [here]
    assert phone.read(here)[0] == 200
    assert phone.read(missing) == (404, NO_TIMELINE)


@pytest.mark.parametrize(
    ("ended_after_card", "found"),
    [(-46, False), (-45, True), (-20, True), (-10, True), (5, True), (6, False)],
)
def test_a_timeline_must_end_shortly_before_its_card(
    phone: Phone, ended_after_card: float, found: bool
) -> None:
    match_id = phone.confirm_id(queued_at=1000.0)
    phone.send_timeline(startedAt=900.0, endedAt=1000.0 + ended_after_card)
    assert phone.read(match_id)[0] == (200 if found else 404)
    assert phone.linked() == ([match_id] if found else [])


@pytest.mark.parametrize("ends", [(985.0, 960.0), (960.0, 985.0)])
def test_the_nearest_of_two_close_timelines_wins(
    phone: Phone, ends: tuple[float, float]
) -> None:
    # Files are listed by start time, so the nearest is once the first, once the last.
    match_id = phone.confirm_id(queued_at=1000.0)
    phone.send_timeline(startedAt=900.0, endedAt=ends[0])
    phone.send_timeline(startedAt=950.0, endedAt=ends[1])
    timeline = phone.read(match_id)[1]["percents"]["timeline"]
    assert timeline["endedAt"] == 985.0


def test_a_timeline_ending_before_the_card_beats_a_nearer_one_after_it(
    phone: Phone,
) -> None:
    match_id = phone.confirm_id(queued_at=1000.0)
    phone.send_timeline(startedAt=900.0, endedAt=980.0)
    phone.send_timeline(startedAt=998.0, endedAt=1003.0)
    timeline = phone.read(match_id)[1]["percents"]["timeline"]
    assert timeline["startedAt"] == 900.0


def test_a_timeline_ending_just_after_the_card_is_served_if_none_ended_before(
    phone: Phone,
) -> None:
    match_id = phone.confirm_id(queued_at=1000.0)
    phone.send_timeline(startedAt=800.0, endedAt=940.0)  # too early to be a candidate
    phone.send_timeline(startedAt=950.0, endedAt=1003.0)
    timeline = phone.read(match_id)[1]["percents"]["timeline"]
    assert timeline["startedAt"] == 950.0


def test_a_link_without_the_time_of_its_card_leads_nowhere(phone: Phone) -> None:
    match_id = phone.confirm_id()
    phone.send_timeline()
    links = phone.links()
    del links[match_id]["cardCreatedAt"]
    phone.links_file.write_text(json.dumps(links))
    assert phone.linked() == []
    assert phone.read(match_id) == (404, NO_TIMELINE)


def test_reading_one_match_does_not_make_the_list_parse_again(
    phone: Phone, monkeypatch: pytest.MonkeyPatch
) -> None:
    ids = [phone.confirm_id(), phone.confirm_id(captureSessionId="another-session")]
    phone.send_timeline()
    phone.send_timeline(captureSessionId="another-session")
    assert phone.linked() == ids
    parsed: list[str] = []
    real_load = PercentStore._load

    def counting_load(store: PercentStore, name: str) -> dict[str, Any] | None:
        parsed.append(name)
        return real_load(store, name)

    monkeypatch.setattr(PercentStore, "_load", counting_load)
    assert phone.read(ids[0])[0] == 200
    assert parsed == [f"000000000010_{SESSION}.json"], "only the one it serves"
    assert phone.linked() == ids
    assert len(parsed) == 1


# --- a bad links file ------------------------------------------------------


@pytest.mark.parametrize("damage", ["{not json", "[1, 2]", "", "[" * 100_000])
def test_a_corrupt_links_file_breaks_neither_reads_nor_confirm(
    phone: Phone, damage: str
) -> None:
    phone.links_file.write_text(damage)
    assert phone.linked() == []
    assert phone.read("anything") == (404, NO_TIMELINE)

    match_id = phone.confirm_id()
    phone.send_timeline()
    assert phone.linked() == [match_id]
    aside = phone.links_file.with_name("match_links.json.unreadable")
    assert aside.read_text() == damage, "kept for repair by hand"


def test_a_second_corrupt_links_file_does_not_replace_the_first_one_kept(
    phone: Phone,
) -> None:
    for damage in ("{first", "{second"):
        phone.links_file.write_text(damage)
        phone.confirm_id()
    kept = phone.links_file.parent.glob("match_links.json.unreadable*")
    assert {file.read_text() for file in kept} == {"{first", "{second"}


def fail_reads(monkeypatch: pytest.MonkeyPatch, path: str, times: int) -> None:
    """Make the next reads of this file fail as when too many files are open."""
    real_open, left = builtins.open, [times]

    def flaky_open(file: Any, mode: str = "r", *args: Any, **kwargs: Any) -> Any:
        if str(file) == path and mode == "r" and left[0] > 0:
            left[0] -= 1
            raise OSError(24, "Too many open files")
        return real_open(file, mode, *args, **kwargs)

    monkeypatch.setattr(builtins, "open", flaky_open)


@pytest.mark.parametrize(
    ("failures", "added"), [(1, {"new"}), (1000, set())], ids=["once", "every time"]
)
def test_a_links_file_that_cannot_be_read_keeps_its_links(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch, failures: int, added: set[str]
) -> None:
    links = MatchLinks(str(tmp_path), _atomic_replace)
    card = {**CARD, "createdAt": QUEUED_AT, "sidesSure": True}
    for match_id in ("old0", "old1", "old2"):
        links.remember(match_id, card)
    with monkeypatch.context() as patch:
        fail_reads(patch, links.path, failures)
        links.remember("new", card)
    assert links.all().keys() == {"old0", "old1", "old2"} | added
    assert list(Path(links.path).parent.glob("*.unreadable*")) == []


def test_a_link_with_a_wrong_shape_is_ignored(phone: Phone) -> None:
    match_id = phone.confirm_id()
    phone.send_timeline()
    good = phone.links()
    bad = {"a": 1, "b": {}, "c": {**good[match_id], "mattSide": "up"}}
    phone.links_file.write_text(json.dumps({**bad, **good}))
    assert phone.linked() == [match_id]
    assert phone.read("c") == (404, NO_TIMELINE)


# --- after the match is logged ---------------------------------------------


def test_an_edit_keeps_the_link(phone: Phone) -> None:
    match_id = phone.confirm_id()
    phone.send_timeline()
    before = phone.links()
    edits = {"winner": "Shayne", "mattCharacter": "Fox"}
    res = phone.client.put(f"/api/matches/{match_id}", json=edits)
    assert res.status_code == 200
    assert phone.links() == before
    assert phone.read(match_id)[0] == 200


def test_delete_drops_only_that_link_and_no_timeline(
    phone: Phone, appmod: ModuleType
) -> None:
    kept, deleted = phone.confirm_id(matchNumber=4), phone.confirm_id(matchNumber=5)
    phone.send_timeline(matchNumber=5)
    assert phone.client.delete(f"/api/matches/{deleted}").status_code == 200
    assert phone.links().keys() == {kept}
    assert phone.read(deleted) == (404, NO_TIMELINE)
    assert len(list(Path(appmod.percent_store.folder).iterdir())) == 1


def test_undo_drops_the_link_of_the_match_it_removed(
    phone: Phone, appmod: ModuleType
) -> None:
    kept, undone = phone.confirm_id(matchNumber=4), phone.confirm_id(matchNumber=5)
    phone.send_timeline(matchNumber=5)
    res = phone.client.post("/api/undo_last_game")
    assert res.get_json()["removed"]["match_id"] == undone
    assert phone.links().keys() == {kept}
    assert phone.read(undone) == (404, NO_TIMELINE)
    assert len(list(Path(appmod.percent_store.folder).iterdir())) == 1


def test_a_failed_drop_does_not_fail_the_delete(
    phone: Phone, appmod: ModuleType, monkeypatch: pytest.MonkeyPatch
) -> None:
    def full_disk(path: str, write: Any) -> None:
        raise OSError("No space left on device")

    match_id = phone.confirm_id()
    monkeypatch.setattr(appmod.match_links, "_replace", full_disk)
    assert phone.client.delete(f"/api/matches/{match_id}").status_code == 200
    assert match_id not in set(phone.rows()["match_id"])
