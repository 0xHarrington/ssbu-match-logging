"""Auto-logging V0 (plans/010): assembler state machine, normalization, and
the /api/vision/* routes with the Anthropic call faked out."""

import io
import json
import threading
import time
from pathlib import Path
from types import ModuleType
from typing import Any

import pytest

import vision
from match_tracker import MIN_REAL_READS, StageTracker
from stage_matcher import Platform
from vision import (
    CANONICAL_STAGES,
    DailyBudget,
    FrameExtraction,
    MatchAssembler,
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


# --- assembler ------------------------------------------------------------


def results_frame(**overrides: Any) -> FrameExtraction:
    base: dict[str, Any] = {
        "screen_type": "results",
        "left_character": "Captain Falcon",
        "right_character": "Donkey Kong",
        "winner_side": "left",
        "winner_stocks_remaining": 2,
        "confidence": 0.9,
    }
    base.update(overrides)
    return FrameExtraction(**base)


def test_assembler_pairs_stage_with_results_matt_left():
    clock = [1000.0]
    asm = MatchAssembler(known, now=lambda: clock[0])
    assert (
        asm.handle("s1", "left", FrameExtraction("stage_select", stage="battlefield"))
        is None
    )
    pending = asm.handle("s1", "left", results_frame())
    assert pending == {
        "shayneCharacter": "Donkey Kong",
        "mattCharacter": "Captain Falcon",
        "winner": "Matt",
        "stocksRemaining": 2,
        "stage": "Battlefield",
        "confidence": 0.9,
        "needsReview": [],
    }


def test_assembler_matt_right_side_mapping():
    asm = MatchAssembler(known)
    pending = asm.handle("s1", "right", results_frame(stage="Smashville"))
    assert pending is not None
    assert pending["mattCharacter"] == "Donkey Kong"
    assert pending["shayneCharacter"] == "Captain Falcon"
    assert pending["winner"] == "Shayne"  # left side won; Matt is on the right
    assert pending["stage"] == "Smashville"


def test_assembler_nametag_overrides_toggle():
    asm = MatchAssembler(known)
    pending = asm.handle("s1", "right", results_frame(left_tag="MATT H"))
    assert pending is not None
    # Tag puts Matt on the left despite the toggle saying right.
    assert pending["mattCharacter"] == "Captain Falcon"
    assert pending["winner"] == "Matt"


def test_assembler_incomplete_results_ignored():
    asm = MatchAssembler(known)
    assert asm.handle("s1", "left", results_frame(winner_side=None)) is None
    assert asm.handle("s1", "left", results_frame(left_character=None)) is None
    assert asm.handle("s1", "left", FrameExtraction("gameplay")) is None


def test_assembler_dedupes_lingering_results_screen():
    clock = [1000.0]
    asm = MatchAssembler(known, now=lambda: clock[0])
    assert asm.handle("s1", "left", results_frame(stage="Battlefield")) is not None
    clock[0] += 30
    assert asm.handle("s1", "left", results_frame(stage="Battlefield")) is None
    # A different result is a new match even inside the window.
    assert asm.handle("s1", "left", results_frame(winner_side="right")) is not None
    # And the same result far outside the window is a legitimate rematch.
    clock[0] += vision.DUPLICATE_WINDOW_SECONDS + 1
    assert asm.handle("s1", "left", results_frame(stage="Battlefield")) is not None


def test_assembler_flags_missing_fields_for_review():
    asm = MatchAssembler(known)
    pending = asm.handle(
        "s1",
        "left",
        results_frame(
            left_character="Piranha Plant", winner_stocks_remaining=7, stage=None
        ),
    )
    assert pending is not None
    assert pending["stocksRemaining"] is None
    assert set(pending["needsReview"]) == {
        "left_character",
        "stage",
        "stocksRemaining",
    }


def test_assembler_stage_consumed_by_match():
    asm = MatchAssembler(known)
    asm.handle("s1", "left", FrameExtraction("stage_select", stage="Battlefield"))
    first = asm.handle("s1", "left", results_frame())
    assert first is not None and first["stage"] == "Battlefield"
    second = asm.handle("s1", "left", results_frame(winner_side="right"))
    assert second is not None and second["stage"] is None
    assert "stage" in second["needsReview"]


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
    service.extractor = FakeExtractor([results_frame(stage="Battlefield")])
    post_keyframe(client, mattSide="left")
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

    def extract(self, jpeg_bytes: bytes) -> FrameExtraction:
        self.last = self.extractions.pop(0)
        return self.last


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
    original_assembler = service.assembler
    original_queue = service.queue
    original_budget = service.budget
    original_tracker = service.tracker
    original_stages = service.stages
    service.tracker = StageTracker()
    service.stages = FakeStages(service)
    service.assembler = MatchAssembler(lambda: KNOWN_CHARACTERS)
    service.queue = PendingQueue()
    service.budget = DailyBudget()
    log_path = Path(service.store.log_path)
    if log_path.exists():
        log_path.unlink()
    yield service, client
    service.extractor = original_extractor
    service.assembler = original_assembler
    service.queue = original_queue
    service.budget = original_budget
    service.tracker = original_tracker
    service.stages = original_stages


def post_keyframe(client, **form: Any):
    data = {"frame": (io.BytesIO(b"\xff\xd8fakejpeg"), "frame.jpg"), **form}
    return client.post(
        "/api/vision/keyframe", data=data, content_type="multipart/form-data"
    )


def test_keyframe_503_when_unconfigured(vision_env):
    service, client = vision_env  # test env has no ANTHROPIC_API_KEY
    assert not service.extractor.available
    res = post_keyframe(client)
    assert res.status_code == 503


def test_keyframe_to_confirm_full_flow(vision_env, appmod: ModuleType):
    service, client = vision_env
    service.extractor = FakeExtractor(
        [
            FrameExtraction("stage_select", stage="Hollow Bastion"),
            *[FrameExtraction("gameplay")] * MIN_REAL_READS,
            results_frame(),
        ]
    )

    screens = ["stage_select", *["gameplay"] * MIN_REAL_READS, "results"]
    for expected_screen in screens:
        res = post_keyframe(client, mattSide="left", captureSessionId="t1")
        assert res.status_code == 200
        assert res.get_json()["screenType"] == expected_screen

    pending = client.get("/api/vision/pending").get_json()["pending"]
    assert len(pending) == 1
    item = pending[0]
    assert item["stage"] == "Hollow Bastion"
    assert item["winner"] == "Matt"
    assert item["frameUrl"].startswith("/api/vision/frames/")

    before = len(appmod.data_manager._load_data())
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

    # Queue drained; provenance written with extraction + final + linkage.
    assert client.get("/api/vision/pending").get_json()["pending"] == []
    events = [
        json.loads(line)
        for line in Path(service.store.log_path).read_text().splitlines()
    ]
    types = [e["type"] for e in events]
    assert types.count("keyframe") == len(screens)
    confirm = next(e for e in events if e["type"] == "confirm")
    assert confirm["final"]["stage"] == "Hollow Bastion"
    assert confirm["matchId"] == str(
        appmod.data_manager._load_data().iloc[-1]["match_id"]
    )

    # The saved results keyframe is servable.
    frame_res = client.get(item["frameUrl"])
    assert frame_res.status_code == 200


def test_confirm_with_edits_and_validation(vision_env):
    service, client = vision_env
    service.extractor = FakeExtractor([results_frame(stage="Battlefield")])
    post_keyframe(client, mattSide="left")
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
    service.extractor = FakeExtractor([results_frame(stage="Battlefield")])
    post_keyframe(client)
    item = client.get("/api/vision/pending").get_json()["pending"][0]
    before = len(appmod.data_manager._load_data())

    real_add_game = appmod.data_manager.add_game

    def slow_add_game(payload: dict[str, Any]) -> bool:
        time.sleep(0.2)
        return real_add_game(payload)

    monkeypatch.setattr(appmod.data_manager, "add_game", slow_add_game)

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
    service.extractor = FakeExtractor([results_frame(stage="Battlefield")])
    post_keyframe(client)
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
    service.extractor = FakeExtractor([results_frame(stage="Battlefield")])
    post_keyframe(client)
    item = client.get("/api/vision/pending").get_json()["pending"][0]
    before = len(appmod.data_manager._load_data())
    url = f"/api/vision/pending/{item['id']}/confirm"

    monkeypatch.setattr(appmod.data_manager, "add_game", lambda payload: False)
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
    service.extractor = FakeExtractor([results_frame()])
    post_keyframe(client)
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
    service.extractor = FakeExtractor([results_frame()])
    post_keyframe(client)
    item = client.get("/api/vision/pending").get_json()["pending"][0]
    assert client.post(f"/api/vision/pending/{item['id']}/discard").status_code == 200
    assert client.post(f"/api/vision/pending/{item['id']}/discard").status_code == 404
    assert client.post("/api/vision/pending/nope/confirm", json={}).status_code == 404


def test_keyframe_budget_429(vision_env):
    service, client = vision_env
    service.extractor = FakeExtractor([results_frame()])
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


def test_stage_voted_during_play_reaches_the_confirm_card(vision_env):
    service, client = vision_env
    service.extractor = FakeExtractor(
        [
            gameplay_frame("Smashville"),
            gameplay_frame("Smashville"),
            results_frame(),
        ]
    )
    for _ in range(2):
        res = post_keyframe(client, captureSessionId="m1")
    assert res.get_json()["match"] == {
        "number": 1,
        "inMatch": True,
        "stage": "Smashville",
        "stageConfirmed": True,
        "stageVotes": {"Smashville": 2},
        "skipped": False,
    }
    post_keyframe(client, captureSessionId="m1")
    item = client.get("/api/vision/pending").get_json()["pending"][0]
    assert item["stage"] == "Smashville"
    assert "stage" not in item["needsReview"]


def test_played_stage_beats_the_stage_select_highlight(vision_env):
    service, client = vision_env
    service.extractor = FakeExtractor(
        [
            FrameExtraction("stage_select", stage="Battlefield"),
            *[gameplay_frame("Town & City")] * MIN_REAL_READS,
            results_frame(),
        ]
    )
    for _ in range(2 + MIN_REAL_READS):
        post_keyframe(client, captureSessionId="m1")
    item = client.get("/api/vision/pending").get_json()["pending"][0]
    assert item["stage"] == "Town & City"


def test_unconfirmed_stage_is_flagged_not_logged(vision_env):
    service, client = vision_env
    service.extractor = FakeExtractor([gameplay_frame("Battlefield"), results_frame()])
    post_keyframe(client, captureSessionId="m1")
    post_keyframe(client, captureSessionId="m1")
    item = client.get("/api/vision/pending").get_json()["pending"][0]
    assert item["stage"] is None
    assert "stage" in item["needsReview"]


def test_previous_match_stage_does_not_leak_into_the_next(vision_env):
    service, client = vision_env
    service.extractor = FakeExtractor(
        [
            gameplay_frame("Smashville"),
            gameplay_frame("Smashville"),
            FrameExtraction("other"),
            FrameExtraction("other"),
            *[gameplay_frame(None)] * MIN_REAL_READS,
            results_frame(),
        ]
    )
    for _ in range(5 + MIN_REAL_READS):
        post_keyframe(client, captureSessionId="m1")
    item = client.get("/api/vision/pending").get_json()["pending"][0]
    assert item["stage"] is None


def test_a_thrown_game_makes_no_card_but_the_next_real_one_does(vision_env):
    service, client = vision_env
    lobby = FrameExtraction("other")
    script = [
        lobby,
        *[gameplay_frame("Battlefield")] * (MIN_REAL_READS - 1),
        results_frame(),
        lobby,
        FrameExtraction("stage_select", stage="Smashville"),
        *[gameplay_frame(None)] * MIN_REAL_READS,
        results_frame(),
    ]
    service.extractor = FakeExtractor(script)
    before = saved_frames(service)
    cards = []
    for _ in script:
        res = post_keyframe(client, captureSessionId="m1").get_json()
        cards.append(res["pendingCount"])
    first_result = MIN_REAL_READS
    assert cards[first_result] == 0 and cards[-1] == 1
    item = client.get("/api/vision/pending").get_json()["pending"][0]
    assert item["stage"] == "Smashville"
    # Three gameplay frames from each game, one stage select, one results screen.
    assert len(saved_frames(service) - before) == 8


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
    service.extractor = FakeExtractor(
        [gameplay_frame("Smashville"), results_frame(stage="Smashville")]
    )
    before = saved_frames(service)
    for _ in range(2):
        res = post_keyframe(client, captureSessionId="replay", dryRun="1")
        assert res.status_code == 200
    assert res.get_json()["match"]["stage"] == "Smashville"
    assert client.get("/api/vision/pending").get_json()["pending"] == []
    assert saved_frames(service) == before
    events = [
        json.loads(line)
        for line in Path(service.store.log_path).read_text().splitlines()
    ]
    assert [e["dryRun"] for e in events] == [True, True]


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
        "left_character": None,
        "right_character": None,
        "winner_side": None,
        "winner_stocks_remaining": None,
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


def test_prompt_names_every_stage_for_the_stage_select_screen():
    from vision_prompt import build_prompt

    prompt = build_prompt(KNOWN_CHARACTERS)
    assert all(stage in prompt for stage in CANONICAL_STAGES)
