"""Auto-logging (plans/010, plans/011): normalization, the pending queue and the
/api/vision/* routes with the Anthropic calls faked out."""

import io
import json
import threading
import time
from pathlib import Path
from types import ModuleType
from typing import Any

import numpy as np
import pytest
from PIL import Image

import frame_colour
import vision
from match_tracker import LAST_CALL_MISSES, MIN_REAL_READS, MatchTracker
from stage_matcher import Platform
from vision import (
    CANONICAL_STAGES,
    DailyBudget,
    FrameExtraction,
    PendingQueue,
    normalize_name,
)

KNOWN_CHARACTERS = ["Captain Falcon", "Donkey Kong", "Fox", "Kirby", "Falco"]


def known() -> list[str]:
    return KNOWN_CHARACTERS


# --- normalization --------------------------------------------------------


def test_normalize_name_exact_and_insensitive():
    assert normalize_name("Fox", KNOWN_CHARACTERS) == ("Fox", True)
    assert normalize_name("donkey kong", KNOWN_CHARACTERS) == ("Donkey Kong", True)
    assert normalize_name("CAPTAIN-FALCON", KNOWN_CHARACTERS) == (
        "Captain Falcon",
        True,
    )
    assert normalize_name("pokemon stadium 2", CANONICAL_STAGES) == (
        "Pokemon Stadium 2",
        True,
    )
    assert normalize_name("yoshis story", CANONICAL_STAGES) == ("Yoshi's Story", True)


def test_normalize_name_unknown_kept_raw():
    assert normalize_name("Piranha Plant", KNOWN_CHARACTERS) == ("Piranha Plant", False)
    assert normalize_name(None, KNOWN_CHARACTERS) == (None, False)
    assert normalize_name("   ", KNOWN_CHARACTERS) == (None, False)


# --- budget / queue -------------------------------------------------------


def test_daily_budget_caps():
    budget = DailyBudget(limit=2)
    assert budget.try_spend() and budget.try_spend()
    assert not budget.try_spend()
    assert budget.spent_today == 2


def test_pending_queue_ttl_prune():
    clock = [1000.0]
    q = PendingQueue(now=lambda: clock[0])
    q.add({"winner": "Matt"}, None)
    clock[0] += vision.PENDING_TTL_SECONDS + 1
    assert q.list() == []


def test_pending_queue_restore_reinserts_under_own_id():
    q = PendingQueue()
    item = q.add({"winner": "Matt"}, "frame.jpg")
    claimed = q.pop(item["id"])
    assert claimed is not None and q.get(item["id"]) is None
    q.restore(claimed)
    assert q.get(item["id"]) is claimed
    assert [i["id"] for i in q.list()] == [item["id"]]


# --- pending queue persistence ---------------------------------------------


def test_pending_queue_survives_reinstantiation(tmp_path: Path):
    path = tmp_path / "vision_pending.json"
    q = PendingQueue(path=str(path))
    item = q.add(
        {
            "shayneCharacter": "Donkey Kong",
            "mattCharacter": "Captain Falcon",
            "winner": "Matt",
            "stocksRemaining": 2,
            "stage": "Battlefield",
            "confidence": 0.9,
            "needsReview": [],
        },
        "frame.jpg",
    )

    reloaded = PendingQueue(path=str(path))
    assert reloaded.get(item["id"]) == item
    assert [i["id"] for i in reloaded.list()] == [item["id"]]


def test_pending_queue_pop_and_restore_rewrite_disk(tmp_path: Path):
    path = tmp_path / "vision_pending.json"
    q = PendingQueue(path=str(path))
    item = q.add({"winner": "Matt"}, "frame.jpg")

    claimed = q.pop(item["id"])
    assert claimed is not None
    assert PendingQueue(path=str(path)).list() == []

    q.restore(claimed)
    reloaded = PendingQueue(path=str(path))
    assert reloaded.get(item["id"]) == claimed
    assert len(reloaded) == 1


def test_pending_queue_prune_rewrites_file(tmp_path: Path):
    path = tmp_path / "vision_pending.json"
    clock = [1000.0]
    q = PendingQueue(now=lambda: clock[0], path=str(path))
    q.add({"winner": "Matt"}, None)
    clock[0] += vision.PENDING_TTL_SECONDS + 1

    assert q.list() == []
    assert json.loads(path.read_text()) == []


def test_pending_queue_stale_item_in_file_not_loaded(tmp_path: Path):
    path = tmp_path / "vision_pending.json"
    old = PendingQueue(now=lambda: 1000.0, path=str(path))
    old.add({"winner": "Matt"}, None)

    fresh = PendingQueue(
        now=lambda: 1000.0 + vision.PENDING_TTL_SECONDS + 1, path=str(path)
    )
    assert fresh.list() == []
    assert len(fresh) == 0


def test_pending_queue_corrupt_file_starts_empty(tmp_path: Path):
    path = tmp_path / "vision_pending.json"
    path.write_text("{not json")

    q = PendingQueue(path=str(path))
    assert q.list() == []

    # The queue keeps working and rewrites the file with valid JSON.
    item = q.add({"winner": "Matt"}, None)
    assert json.loads(path.read_text()) == [item]


def test_pending_queue_missing_file_starts_empty(tmp_path: Path):
    path = tmp_path / "vision_pending.json"
    q = PendingQueue(path=str(path))
    assert q.list() == []
    assert not path.exists()


def test_pending_queue_deeply_nested_file_starts_empty(tmp_path: Path):
    path = tmp_path / "vision_pending.json"
    path.write_text("[" * 20000 + "]" * 20000)

    q = PendingQueue(path=str(path))
    assert q.list() == []


def test_confirm_route_removes_item_from_disk(vision_env, tmp_path: Path):
    service, client = vision_env
    service.queue = PendingQueue(path=str(tmp_path / "vision_pending.json"))
    queue_card(service)
    item = client.get("/api/vision/pending").get_json()["pending"][0]
    path = tmp_path / "vision_pending.json"
    assert [i["id"] for i in json.loads(path.read_text())] == [item["id"]]

    res = client.post(
        f"/api/vision/pending/{item['id']}/confirm",
        json={
            "shayneCharacter": item["shayneCharacter"],
            "mattCharacter": item["mattCharacter"],
            "winner": item["winner"],
            "stocksRemaining": item["stocksRemaining"],
            "stage": item["stage"],
        },
    )
    assert res.status_code == 200
    assert json.loads(path.read_text()) == []


def test_vision_service_queue_wired_to_data_dir(appmod: ModuleType):
    queue = appmod.vision_service.queue
    assert queue.path == str(Path(appmod.DATA_DIR) / "vision_pending.json")


# --- routes ---------------------------------------------------------------


class FakeExtractor:
    """Scripted stand-in for VisionExtractor."""

    available = True

    def __init__(self, extractions: list[FrameExtraction]):
        self.extractions = list(extractions)
        self.fighter_checks = 0

    def extract(self, jpeg_bytes: bytes) -> FrameExtraction:
        self.last = self.extractions.pop(0)
        return self.last

    def fighters(self, jpeg_bytes: bytes) -> dict[str, str]:
        self.fighter_checks += 1
        return {"left": "Donkey Kong", "right": "Captain Falcon"}


class FakeStages:
    """Sees whatever stage the scripted frame names."""

    def __init__(self, service: Any):
        self.service = service
        self.real = service.stages
        self.platform_checks: list[bool] = []

    def read(self, jpeg_bytes: bytes, check_platforms: bool = True) -> str | None:
        self.platform_checks.append(check_platforms)
        return self.service.extractor.last.stage


@pytest.fixture()
def vision_env(appmod: ModuleType, client):
    """Fresh vision state per test; originals restored afterwards."""
    service = appmod.vision_service
    original_extractor = service.extractor
    original_queue = service.queue
    original_budget = service.budget
    original_tracker = service.tracker
    original_stages = service.stages
    service.tracker = MatchTracker()
    service.stages = FakeStages(service)
    service.queue = PendingQueue()
    service.budget = DailyBudget()
    log_path = Path(service.store.log_path)
    if log_path.exists():
        log_path.unlink()
    yield service, client
    service.extractor = original_extractor
    service.queue = original_queue
    service.budget = original_budget
    service.tracker = original_tracker
    service.stages = original_stages


def queue_card(service: Any, **fields: Any) -> dict[str, Any]:
    """A finished match waiting for a yes."""
    card = {
        "shayneCharacter": "Donkey Kong",
        "mattCharacter": "Captain Falcon",
        "winner": "Matt",
        "stocksRemaining": 2,
        "stage": "Battlefield",
        "confidence": 0.95,
        "needsReview": [],
    }
    return service.queue.add({**card, **fields}, None)


def post_keyframe(client, jpeg: bytes = b"\xff\xd8fakejpeg", **form: Any):
    data = {"frame": (io.BytesIO(jpeg), "frame.jpg"), **form}
    return client.post(
        "/api/vision/keyframe", data=data, content_type="multipart/form-data"
    )


def test_keyframe_503_when_unconfigured(vision_env):
    service, client = vision_env
    service.extractor = vision.VisionExtractor(None, lambda: KNOWN_CHARACTERS)
    assert not service.extractor.available
    res = post_keyframe(client)
    assert res.status_code == 503


ICONS = np.random.default_rng(3).integers(0, 256, (2, 14, 14, 3), dtype=np.uint8)


def tv_picture(left: int, right: int) -> bytes:
    """A straightened frame with this many stock icons per side."""
    noise = np.random.default_rng(left * 7 + right).integers(60, 200, (45, 80, 3))
    picture = Image.fromarray(noise.astype(np.uint8)).resize((1280, 720))
    for x, count, icon in ((329, left, ICONS[0]), (814, right, ICONS[1])):
        for slot in range(count):
            picture.paste(Image.fromarray(icon), (round(x + slot * 17.3) - 7, 690))
    out = io.BytesIO()
    picture.save(out, "JPEG", quality=92)
    return out.getvalue()


def named_play(stage: str | None = "Hollow Bastion") -> FrameExtraction:
    return FrameExtraction(
        "gameplay", stage=stage, left_tag="Shayne", right_tag="wimwam"
    )


LOBBY = FrameExtraction("other")


def test_a_watched_match_becomes_a_filled_in_card(vision_env, appmod: ModuleType):
    service, client = vision_env
    stocks = [(3, 3), (3, 3), (3, 3), (2, 3), (2, 2), (1, 2), (1, 2), (0, 2)]
    script = [
        (LOBBY, tv_picture(0, 0)),
        *[(named_play(), tv_picture(*left)) for left in stocks],
        (FrameExtraction("game_splash"), tv_picture(0, 0)),
        (FrameExtraction("results", winner_side="right"), tv_picture(0, 0)),
    ]
    service.extractor = FakeExtractor([extraction for extraction, _ in script])
    for i, (_, jpeg) in enumerate(script):
        # The switch says left; the names on screen say right, and they win.
        res = post_keyframe(client, jpeg, mattSide="left", captureSessionId="t1")
        assert res.status_code == 200
        assert res.get_json()["pendingCount"] == (1 if i == len(script) - 1 else 0)

    item = client.get("/api/vision/pending").get_json()["pending"][0]
    assert item == {**item, **res.get_json()["card"]}
    assert item["winner"] == "Matt" and item["stocksRemaining"] == 2
    assert item["mattCharacter"] == "Captain Falcon"
    assert item["shayneCharacter"] == "Donkey Kong"
    assert item["stage"] == "Hollow Bastion"
    assert item["needsReview"] == []
    assert (item["captureSessionId"], item["matchNumber"]) == ("t1", 1)
    assert service.extractor.fighter_checks == 2, "stops once they are settled"

    # The picture on the card is the last one that showed both meters.
    frame = client.get(item["frameUrl"])
    assert frame.status_code == 200 and frame.data == tv_picture(0, 2)

    before = len(appmod.data_manager._load_data())
    res = client.post(
        f"/api/vision/pending/{item['id']}/confirm", json=_confirm_payload(item)
    )
    assert res.status_code == 200 and res.get_json()["success"]

    # CSV row matches the manual-form contract (app.py add_game payload).
    df = appmod.data_manager._load_data()
    assert len(df) == before + 1
    row = df.iloc[-1]
    assert row["shayne_character"] == "Donkey Kong"
    assert row["matt_character"] == "Captain Falcon"
    assert row["winner"] == "Matt"
    assert float(row["stocks_remaining"]) == 2.0
    assert row["stage"] == "Hollow Bastion"

    # Queue drained; provenance written with reads + card + final + linkage.
    assert client.get("/api/vision/pending").get_json()["pending"] == []
    events = [
        json.loads(line)
        for line in Path(service.store.log_path).read_text().splitlines()
    ]
    assert [e["type"] for e in events] == ["keyframe"] * len(script) + ["confirm"]
    assert events[-2]["card"]["reading"]["winnerSide"] == "right"
    assert events[-1]["final"]["stage"] == "Hollow Bastion"
    assert events[-1]["matchId"] == str(row["match_id"])


def test_the_card_warns_when_the_percents_contradict_it(vision_env):
    service, client = vision_env
    reading = {"winnerSide": "right", "stocks": 2, "winnerSure": 1, "stocksSure": 1}
    queue_card(
        service,
        captureSessionId="percents-1",
        matchNumber=3,
        mattSide="right",
        reading=reading,
    )

    def says() -> Any:
        return client.get("/api/vision/pending").get_json()["pending"][0]["percentsSay"]

    assert says() is None, "no timeline has arrived yet"
    side = {"points": [[1, 0]], "knockouts": [], "lastSeenAt": 90}
    play_ended = time.time() - 15
    timeline = {
        "captureSessionId": "percents-1",
        "matchNumber": 3,
        "startedAt": play_ended - 90,
        "endedAt": play_ended,
        "joinedLate": False,
        "interrupted": False,
        "endSeen": True,
        "stocksLost": [3, 2],
        "winner": 1,
        "stocksLeft": 1,
        "sides": [side, side],
    }
    assert client.post("/api/percents", json=timeline).status_code == 200
    assert says() == {"winner": "Matt", "stocksRemaining": 1}
    agreeing = {**timeline, "stocksLost": [3, 1], "stocksLeft": 2}
    assert client.post("/api/percents", json=agreeing).status_code == 200
    assert says() is None


def test_the_card_is_not_checked_against_an_older_match_with_its_number(vision_env):
    """Match numbers start at 1 again when the server restarts."""
    service, client = vision_env
    reading = {"winnerSide": "right", "stocks": 2, "winnerSure": 1, "stocksSure": 1}
    queue_card(
        service,
        captureSessionId="percents-2",
        matchNumber=1,
        mattSide="right",
        reading=reading,
    )
    side = {"points": [[1, 0]], "knockouts": [], "lastSeenAt": 1}
    an_hour_ago = time.time() - 3600
    older = {
        "captureSessionId": "percents-2",
        "matchNumber": 1,
        "startedAt": an_hour_ago - 90,
        "endedAt": an_hour_ago,
        "joinedLate": False,
        "interrupted": False,
        "endSeen": True,
        "stocksLost": [2, 3],
        "winner": 0,
        "stocksLeft": 1,
        "sides": [side, side],
    }
    assert client.post("/api/percents", json=older).status_code == 200
    card = client.get("/api/vision/pending").get_json()["pending"][0]
    assert card["percentsSay"] is None


def test_saved_frames_are_served_with_corrected_colours(vision_env):
    service, client = vision_env
    pixels = np.full((720, 1280, 3), 110, np.uint8)
    for left, top, right, bottom in frame_colour.DIGITS:
        pixels[top:bottom, left:right] = 0
        pixels[top + 8 : bottom - 8, left + 8 : right - 8] = (230, 220, 200)
    out = io.BytesIO()
    Image.fromarray(pixels).save(out, "JPEG", quality=95, subsampling=0)
    service.extractor = FakeExtractor([named_play()])
    before = saved_frames(service)
    res = post_keyframe(client, out.getvalue(), percents="[0, 4.2]")
    assert res.status_code == 200
    (name,) = saved_frames(service) - before
    shown = client.get(f"/api/vision/frames/{name}")
    with Image.open(io.BytesIO(shown.data)) as image:
        digit = np.asarray(image.convert("RGB"))[636, 422]
    assert digit.min() >= 250, "the digit is white again"
    original = Path(service.store.frames_dir, name).read_bytes()
    assert original == out.getvalue(), "the frame itself is kept as filmed"


def test_malformed_percents_are_refused_before_any_paid_read(vision_env):
    service, client = vision_env
    service.extractor = FakeExtractor([named_play()])
    spent = service.budget.spent_today
    assert post_keyframe(client, percents="[1]").status_code == 400
    assert service.budget.spent_today == spent


def test_confirm_with_edits_and_validation(vision_env):
    service, client = vision_env
    queue_card(service)
    item = client.get("/api/vision/pending").get_json()["pending"][0]

    bad = client.post(
        f"/api/vision/pending/{item['id']}/confirm",
        json={**item, "winner": "Nobody"},
    )
    assert bad.status_code == 400

    edited = client.post(
        f"/api/vision/pending/{item['id']}/confirm",
        json={
            "shayneCharacter": "Kirby",
            "mattCharacter": "Fox",
            "winner": "Shayne",
            "stocksRemaining": 1,
            "stage": "Smashville",
        },
    )
    assert edited.status_code == 200


def _confirm_payload(item: dict[str, Any]) -> dict[str, Any]:
    return {
        "shayneCharacter": item["shayneCharacter"],
        "mattCharacter": item["mattCharacter"],
        "winner": item["winner"],
        "stocksRemaining": item["stocksRemaining"],
        "stage": item["stage"],
    }


def test_concurrent_confirms_log_once(vision_env, appmod: ModuleType, monkeypatch):
    service, client = vision_env
    queue_card(service)
    item = client.get("/api/vision/pending").get_json()["pending"][0]
    before = len(appmod.data_manager._load_data())

    real_add_game = appmod.data_manager.add_game_with_id

    def slow_add_game(payload: dict[str, Any]) -> str | None:
        time.sleep(0.2)
        return real_add_game(payload)

    monkeypatch.setattr(appmod.data_manager, "add_game_with_id", slow_add_game)

    # Hold both confirms at queue.get so both have seen the item before
    # either claims it; without this the loser could legitimately 404 on
    # an already-drained queue instead of exercising the 409 claim race.
    real_get = service.queue.get
    both_seen = threading.Barrier(2)

    def synced_get(pending_id: str):
        found = real_get(pending_id)
        if found is not None:
            both_seen.wait(timeout=10)
        return found

    monkeypatch.setattr(service.queue, "get", synced_get)

    codes: list[int] = []
    codes_lock = threading.Lock()

    def confirm() -> None:
        res = client.post(
            f"/api/vision/pending/{item['id']}/confirm", json=_confirm_payload(item)
        )
        with codes_lock:
            codes.append(res.status_code)

    threads = [threading.Thread(target=confirm) for _ in range(2)]
    for t in threads:
        t.start()
    for t in threads:
        t.join(timeout=10)
    assert not any(t.is_alive() for t in threads)

    assert sorted(codes) == [200, 409]
    assert len(appmod.data_manager._load_data()) == before + 1
    assert client.get("/api/vision/pending").get_json()["pending"] == []


def test_second_confirm_after_success_is_rejected(vision_env, appmod: ModuleType):
    service, client = vision_env
    queue_card(service)
    item = client.get("/api/vision/pending").get_json()["pending"][0]
    before = len(appmod.data_manager._load_data())
    url = f"/api/vision/pending/{item['id']}/confirm"

    first = client.post(url, json=_confirm_payload(item))
    assert first.status_code == 200

    second = client.post(url, json=_confirm_payload(item))
    assert second.status_code in (404, 409)
    assert len(appmod.data_manager._load_data()) == before + 1


def test_confirm_add_failure_restores_pending_item(
    vision_env, appmod: ModuleType, monkeypatch
):
    service, client = vision_env
    queue_card(service)
    item = client.get("/api/vision/pending").get_json()["pending"][0]
    before = len(appmod.data_manager._load_data())
    url = f"/api/vision/pending/{item['id']}/confirm"

    monkeypatch.setattr(appmod.data_manager, "add_game_with_id", lambda payload: None)
    res = client.post(url, json=_confirm_payload(item))
    assert res.status_code == 500
    assert res.get_json() == {"success": False, "message": "Failed to log game"}
    still_pending = client.get("/api/vision/pending").get_json()["pending"]
    assert [i["id"] for i in still_pending] == [item["id"]]
    assert len(appmod.data_manager._load_data()) == before

    # Restoring the claim makes the same confirm retryable.
    monkeypatch.undo()
    retry = client.post(url, json=_confirm_payload(item))
    assert retry.status_code == 200
    assert len(appmod.data_manager._load_data()) == before + 1
    assert client.get("/api/vision/pending").get_json()["pending"] == []


def test_confirm_validation_failure_keeps_item_pending(vision_env):
    service, client = vision_env
    queue_card(service)
    item = client.get("/api/vision/pending").get_json()["pending"][0]

    res = client.post(
        f"/api/vision/pending/{item['id']}/confirm",
        json={**_confirm_payload(item), "winner": "Nobody"},
    )
    assert res.status_code == 400
    still_pending = client.get("/api/vision/pending").get_json()["pending"]
    assert [i["id"] for i in still_pending] == [item["id"]]


def test_discard_and_unknown_pending(vision_env):
    service, client = vision_env
    queue_card(service)
    item = client.get("/api/vision/pending").get_json()["pending"][0]
    assert client.post(f"/api/vision/pending/{item['id']}/discard").status_code == 200
    assert client.post(f"/api/vision/pending/{item['id']}/discard").status_code == 404
    assert client.post("/api/vision/pending/nope/confirm", json={}).status_code == 404


def test_keyframe_budget_429(vision_env):
    service, client = vision_env
    service.extractor = FakeExtractor([LOBBY])
    service.budget = DailyBudget(limit=0)
    assert post_keyframe(client).status_code == 429


def test_keyframe_bad_requests(vision_env):
    service, client = vision_env
    service.extractor = FakeExtractor([])
    res = client.post(
        "/api/vision/keyframe", data={}, content_type="multipart/form-data"
    )
    assert res.status_code == 400  # no frame
    assert post_keyframe(client, mattSide="middle").status_code == 400


# --- continuous monitor (plans/011 step 1) ---------------------------------


def gameplay_frame(stage: str | None) -> FrameExtraction:
    return FrameExtraction("gameplay", stage=stage, confidence=0.9)


def saved_frames(service: Any) -> set[str]:
    return {p.name for p in Path(service.store.frames_dir).iterdir()}


def watch(client, session: str, script: list[FrameExtraction], **form: Any):
    """Post a run of frames; returns the last answer."""
    for _ in script:
        res = post_keyframe(client, captureSessionId=session, **form)
        assert res.status_code == 200
    return res.get_json()


def test_match_state_is_reported_while_playing(vision_env):
    service, client = vision_env
    script = [gameplay_frame("Smashville")] * 2
    service.extractor = FakeExtractor(script)
    assert watch(client, "m1", script)["match"] == {
        "number": 1,
        "inMatch": True,
        "stage": "Smashville",
        "stageConfirmed": True,
        "stageVotes": {"Smashville": 2},
        "skipped": None,
    }


def ending(winner_side: str | None = "left") -> list[FrameExtraction]:
    results = FrameExtraction("results", winner_side=winner_side)
    return [results, *[LOBBY] * (LAST_CALL_MISSES - 1)]


def test_unreadable_stocks_and_stage_are_blank_not_guessed(vision_env):
    service, client = vision_env
    play = [named_play("Battlefield"), *[named_play(None)] * MIN_REAL_READS]
    script = [LOBBY, *play, *ending("right")]
    service.extractor = FakeExtractor(script)
    card = watch(client, "m1", script)["card"]
    assert card["winner"] == "Matt", "read off the results screen"
    assert card["stocksRemaining"] is None and card["stage"] is None
    assert card["needsReview"] == ["stocksRemaining", "stage"]


def test_played_stage_beats_the_stage_select_highlight(vision_env):
    service, client = vision_env
    script = [
        FrameExtraction("stage_select", stage="battlefield"),
        *[gameplay_frame("Town & City")] * MIN_REAL_READS,
        *ending(),
        FrameExtraction("stage_select", stage="yoshis story"),
        *[gameplay_frame(None)] * MIN_REAL_READS,
        *ending(),
    ]
    service.extractor = FakeExtractor(script)
    watch(client, "m1", script)
    pending = client.get("/api/vision/pending").get_json()["pending"]
    assert [item["stage"] for item in pending] == ["Town & City", "Yoshi's Story"]


@pytest.mark.parametrize(
    "stray",
    [
        FrameExtraction("other", stage="Smashville"),
        FrameExtraction("stage_select", stage="Moray Towers"),
    ],
)
def test_only_a_known_stage_on_the_select_screen_counts(vision_env, stray):
    service, client = vision_env
    script = [stray, *[gameplay_frame(None)] * MIN_REAL_READS, *ending()]
    service.extractor = FakeExtractor(script)
    card = watch(client, "m1", script)["card"]
    assert card["stage"] is None and "stage" in card["needsReview"]


def test_a_thrown_game_makes_no_card_but_the_next_real_one_does(vision_env):
    service, client = vision_env
    script = [
        LOBBY,
        *[gameplay_frame("Battlefield")] * (MIN_REAL_READS - 1),
        *ending(),
        *[gameplay_frame("Smashville")] * MIN_REAL_READS,
        *ending(),
    ]
    service.extractor = FakeExtractor(script)
    before = saved_frames(service)
    watch(client, "m1", script)
    pending = client.get("/api/vision/pending").get_json()["pending"]
    assert [item["stage"] for item in pending] == ["Smashville"]
    # Per game: three gameplay frames and a results screen. Plus the card's own.
    assert len(saved_frames(service) - before) == 9


def test_a_failed_fighter_check_costs_a_vote_not_the_read(vision_env):
    service, client = vision_env
    script = [named_play()] * 2
    service.extractor = FakeExtractor(script)
    service.extractor.fighters = lambda _: (_ for _ in ()).throw(RuntimeError("busy"))
    assert watch(client, "m1", script)["match"]["inMatch"]


def test_fighters_are_not_asked_for_while_the_meters_are_hidden(vision_env):
    service, client = vision_env
    script = [FrameExtraction("gameplay", left_tag="Shayne")] * 2
    service.extractor = FakeExtractor(script)
    watch(client, "m1", script)
    assert service.extractor.fighter_checks == 0


def test_platform_checks_stop_once_the_stage_is_confirmed(vision_env):
    service, client = vision_env
    service.extractor = FakeExtractor([gameplay_frame("Battlefield")] * 4)
    for _ in range(4):
        post_keyframe(client, captureSessionId="m1")
    assert service.stages.platform_checks == [True, True, False, False]


def test_a_failed_platform_check_costs_a_vote_not_the_read(vision_env, monkeypatch):
    service, client = vision_env
    service.extractor = FakeExtractor([gameplay_frame(None)])
    service.stages = service.stages.real
    monkeypatch.setattr(service.stages._matcher, "scenery", lambda *_: "Battlefield")
    service.extractor.platforms = lambda _: (_ for _ in ()).throw(RuntimeError("busy"))
    res = post_keyframe(client, captureSessionId="m1")
    assert res.status_code == 200
    assert res.get_json()["match"]["stageVotes"] == {}


def test_dry_run_reads_but_never_queues_or_saves(vision_env):
    service, client = vision_env
    script = [LOBBY, *[named_play()] * MIN_REAL_READS, *ending("right")]
    service.extractor = FakeExtractor(script)
    before = saved_frames(service)
    answer = watch(client, "replay", script, dryRun="1")
    assert answer["card"]["winner"] == "Matt", "shown, but not queued"
    assert client.get("/api/vision/pending").get_json()["pending"] == []
    assert saved_frames(service) == before
    events = [
        json.loads(line)
        for line in Path(service.store.log_path).read_text().splitlines()
    ]
    assert {e["dryRun"] for e in events} == {True}


def test_gameplay_frames_saved_for_training_are_capped_per_match(vision_env):
    service, client = vision_env
    n = vision.GAMEPLAY_FRAMES_SAVED_PER_MATCH + 3
    service.extractor = FakeExtractor([gameplay_frame("Smashville")] * n)
    before = saved_frames(service)
    for _ in range(n):
        post_keyframe(client, captureSessionId="m1")
    added = saved_frames(service) - before
    assert len(added) == vision.GAMEPLAY_FRAMES_SAVED_PER_MATCH


# --- extractor request ------------------------------------------------------


class _Block:
    def __init__(self, text: str) -> None:
        self.type = "text"
        self.text = text


class _FakeClient:
    """Records the request and returns one scripted response."""

    def __init__(self, stop_reason: str, content: list[Any]) -> None:
        self.request: dict[str, Any] = {}
        self._response = type(
            "Response", (), {"stop_reason": stop_reason, "content": content}
        )()
        self.messages = self

    def create(self, **kwargs: Any) -> Any:
        self.request = kwargs
        return self._response


def _extractor_with(client: _FakeClient) -> vision.VisionExtractor:
    extractor = vision.VisionExtractor("key", known)
    extractor._client = client
    return extractor


def test_extractor_turns_thinking_off_and_parses_reply():
    body = {
        "screen_type": "gameplay",
        "stage": "Smashville",
        "winner_side": None,
        "left_tag": "wimwam",
        "right_tag": None,
        "confidence": 0.8,
    }
    client = _FakeClient("end_turn", [_Block(json.dumps(body))])
    extraction = _extractor_with(client).extract(b"jpeg")
    assert extraction.stage == "Smashville" and extraction.left_tag == "wimwam"
    assert client.request["thinking"] == {"type": "disabled"}


def test_extractor_reports_a_reply_without_text():
    client = _FakeClient("refusal", [])
    with pytest.raises(RuntimeError, match="refusal"):
        _extractor_with(client).extract(b"jpeg")


def test_extractor_returns_platform_positions():
    body = {"platforms": [{"x": 300, "y": 400, "width": 200}]}
    client = _FakeClient("end_turn", [_Block(json.dumps(body))])
    assert _extractor_with(client).platforms(b"jpeg") == [Platform(300, 400, 200)]


def test_extractor_limits_fighters_to_the_roster():
    body = {"left": "Fox", "right": "Kirby"}
    client = _FakeClient("end_turn", [_Block(json.dumps(body))])
    assert _extractor_with(client).fighters(tv_picture(3, 3)) == body
    schema = client.request["output_config"]["format"]["schema"]
    assert schema["properties"]["left"]["enum"] == KNOWN_CHARACTERS


def test_extractor_does_not_ask_for_fighters_without_a_roster():
    client = _FakeClient("end_turn", [])
    extractor = vision.VisionExtractor("key", lambda: [])
    extractor._client = client
    assert extractor.fighters(tv_picture(3, 3)) == {}
    assert client.request == {}


def test_prompt_names_every_stage_for_the_stage_select_screen():
    from vision_prompt import build_prompt

    prompt = build_prompt()
    assert all(stage in prompt for stage in CANONICAL_STAGES)
