"""Auto-logging: phone frames -> a confirm card per match.

Started as plans/010, extended by plans/011. The /capture page straightens the
TV picture and POSTs a frame every few seconds. Each frame gets one Haiku
structured-output call that classifies the screen and reads the names and the
places. Three readers add to it during play: StageReader (stage_matcher.py)
names the stage from the scenery, stock_reader.py cuts out the stock icons, and
a second Haiku call names the fighters from their portraits. MatchTracker
(match_tracker.py) gathers this per match and reports a match once it is over,
and match_card.py turns that into a pending match, which the phone confirms
before anything touches the CSV (via the existing GameDataManager.add_game path;
the CSV schema is untouched by this module).

Provenance (frames + extractions + human confirm/edit/discard actions) is
appended to DATA_DIR/vision/log.jsonl with keyframes saved alongside.
"""

from __future__ import annotations

import base64
import json
import logging
import os
import threading
import time
import uuid
from collections.abc import Callable
from dataclasses import asdict, dataclass, field
from typing import Any

from flask import Blueprint, jsonify, request, send_from_directory

from frame_colour import FrameColours, parse_percents
from match_card import METER_SCREENS, build_card, sight, slug
from match_links import MatchLinks, confirmed_sides
from match_tracker import GAMEPLAY, MatchTracker, Sighting
from percent_timelines import PercentStore, disagreement
from stage_matcher import Platform, StageMatcher, StageReader
from stock_reader import Strip, icon_strips, portraits
from vision_prompt import (
    CANONICAL_STAGES,
    EXTRACTION_SCHEMA,
    FIGHTER_PROMPT,
    PLATFORM_PROMPT,
    PLATFORM_SCHEMA,
    build_prompt,
    fighter_schema,
)

logger = logging.getLogger(__name__)

VISION_MODEL = os.environ.get("VISION_MODEL", "claude-haiku-5-5")
# A 3.5 h session at one read per 5 s is ~2,500 reads.
MAX_CALLS_PER_DAY = int(os.environ.get("VISION_MAX_CALLS_PER_DAY", "6000"))
MAX_FRAME_BYTES = 4 * 1024 * 1024
MAX_SAVED_FRAMES = 2000
FRAME_PRUNE_BATCH = 200
PENDING_TTL_SECONDS = 30 * 60

# Gameplay frames kept per match as training data for a local stage reader.
GAMEPLAY_FRAMES_SAVED_PER_MATCH = 3


@dataclass(frozen=True)
class FrameExtraction:
    """Normalized result of one vision call on one keyframe."""

    screen_type: str
    stage: str | None = None
    winner_side: str | None = None
    left_tag: str | None = None
    right_tag: str | None = None
    confidence: float = 0.0


def normalize_name(raw: str | None, canonical: list[str]) -> tuple[str | None, bool]:
    """Map a model-produced name onto a canonical list.

    Returns (name, matched). Unmatched names are returned raw so the confirm
    card shows what the model actually read.
    """
    if raw is None or not raw.strip():
        return None, False
    by_slug = {slug(name): name for name in canonical}
    hit = by_slug.get(slug(raw))
    if hit is not None:
        return hit, True
    return raw.strip(), False


class VisionExtractor:
    """Haiku structured-output calls about one keyframe.

    The Anthropic client is created lazily so the app imports (and every
    non-vision route works) without the SDK key; `available` gates the
    endpoints with a 503 instead.
    """

    def __init__(
        self,
        api_key: str | None,
        known_characters: Callable[[], list[str]],
        model: str = VISION_MODEL,
    ) -> None:
        self._api_key = api_key
        self._known_characters = known_characters
        self._model = model
        self._client: Any = None
        self._client_lock = threading.Lock()

    @property
    def available(self) -> bool:
        return bool(self._api_key)

    def _get_client(self) -> Any:
        with self._client_lock:
            if self._client is None:
                import anthropic

                self._client = anthropic.Anthropic(api_key=self._api_key)
            return self._client

    def _ask(
        self, jpeg_bytes: bytes, prompt: str, schema: dict[str, Any]
    ) -> dict[str, Any]:
        """One question about one picture. Raises on API failure."""
        image = base64.standard_b64encode(jpeg_bytes).decode("ascii")
        response = self._get_client().messages.create(
            model=self._model,
            max_tokens=1024,
            thinking={"type": "disabled"},
            output_config={"format": {"type": "json_schema", "schema": schema}},
            messages=[
                {
                    "role": "user",
                    "content": [
                        {
                            "type": "image",
                            "source": {
                                "type": "base64",
                                "media_type": "image/jpeg",
                                "data": image,
                            },
                        },
                        {"type": "text", "text": prompt},
                    ],
                }
            ],
        )
        text = next((b.text for b in response.content if b.type == "text"), None)
        if text is None:
            raise RuntimeError(f"no text in reply (stop: {response.stop_reason})")
        return json.loads(text)

    def platforms(self, jpeg_bytes: bytes) -> list[Platform]:
        """Where the floating platforms are. Raises on API failure."""
        data = self._ask(jpeg_bytes, PLATFORM_PROMPT, PLATFORM_SCHEMA)
        return [Platform(**p) for p in data["platforms"]]

    def fighters(self, jpeg_bytes: bytes) -> dict[str, str]:
        """The fighter on each side. Raises on API failure."""
        roster = self._known_characters()
        if not roster:
            return {}
        return self._ask(portraits(jpeg_bytes), FIGHTER_PROMPT, fighter_schema(roster))

    def extract(self, jpeg_bytes: bytes) -> FrameExtraction:
        """Classify + extract one keyframe. Raises on API failure."""
        data = self._ask(jpeg_bytes, build_prompt(), EXTRACTION_SCHEMA)
        return FrameExtraction(
            screen_type=data.get("screen_type", "other"),
            stage=data.get("stage"),
            winner_side=data.get("winner_side"),
            left_tag=data.get("left_tag"),
            right_tag=data.get("right_tag"),
            confidence=float(data.get("confidence") or 0.0),
        )


class PendingQueue:
    """Confirm queue of pending matches, optionally persisted.

    With a path, items are loaded from the JSON file at construction (stale
    ones dropped) and every state change rewrites the file under the lock,
    so the queue survives process restarts (Fly scale-to-zero, deploys).
    With path=None the queue is pure in-memory.
    """

    def __init__(
        self,
        now: Callable[[], float] = time.time,
        path: str | None = None,
        atomic_replace: Callable[[str, Callable[[str], None]], None] | None = None,
    ) -> None:
        self._items: dict[str, dict[str, Any]] = {}
        self._lock = threading.Lock()
        self._now = now
        self._path = path
        self._atomic_replace = atomic_replace
        self._load()

    @property
    def path(self) -> str | None:
        """Backing file path, or None for a pure in-memory queue."""
        return self._path

    def add(self, fields: dict[str, Any], frame_name: str | None) -> dict[str, Any]:
        item = {
            **fields,
            "id": uuid.uuid4().hex[:12],
            "frameName": frame_name,
            "createdAt": self._now(),
        }
        with self._lock:
            self._prune()
            self._items[item["id"]] = item
            self._persist_locked()
        return item

    def list(self) -> list[dict[str, Any]]:
        with self._lock:
            self._prune()
            return sorted(self._items.values(), key=lambda i: i["createdAt"])

    def get(self, pending_id: str) -> dict[str, Any] | None:
        with self._lock:
            return self._items.get(pending_id)

    def pop(self, pending_id: str) -> dict[str, Any] | None:
        with self._lock:
            item = self._items.pop(pending_id, None)
            if item is not None:
                self._persist_locked()
            return item

    def restore(self, item: dict[str, Any]) -> None:
        """Re-insert a claimed item under its own id (failed-add retry path)."""
        with self._lock:
            self._items[item["id"]] = item
            self._persist_locked()

    def __len__(self) -> int:
        with self._lock:
            return len(self._items)

    def _load(self) -> None:
        """Seed items from the backing file; a bad file means an empty queue."""
        if self._path is None:
            return
        try:
            with open(self._path, encoding="utf-8") as f:
                raw = json.load(f)
        except FileNotFoundError:
            return
        except Exception:
            logger.warning(
                "vision: unreadable pending queue file %s; starting empty",
                self._path,
                exc_info=True,
            )
            return
        if not isinstance(raw, list):
            logger.warning(
                "vision: pending queue file %s is not a JSON list; starting empty",
                self._path,
            )
            return
        cutoff = self._now() - PENDING_TTL_SECONDS
        for item in raw:
            if (
                isinstance(item, dict)
                and isinstance(item.get("id"), str)
                and isinstance(item.get("createdAt"), (int, float))
                and item["createdAt"] >= cutoff
            ):
                self._items[item["id"]] = item

    def _persist_locked(self) -> None:
        """Rewrite the backing file from current state. Lock must be held.

        Best-effort: a failed write is logged and dropped; the in-memory
        queue stays authoritative until the next successful write.
        """
        if self._path is None:
            return
        try:
            payload = json.dumps(
                sorted(self._items.values(), key=lambda i: i["createdAt"])
            )

            def write(tmp: str) -> None:
                with open(tmp, "w", encoding="utf-8") as f:
                    f.write(payload)

            if self._atomic_replace is None:
                write(self._path)
            else:
                self._atomic_replace(self._path, write)
        except Exception:
            logger.warning(
                "vision: could not persist pending queue to %s",
                self._path,
                exc_info=True,
            )

    def _prune(self) -> None:
        cutoff = self._now() - PENDING_TTL_SECONDS
        stale = [k for k, v in self._items.items() if v["createdAt"] < cutoff]
        for k in stale:
            del self._items[k]
        if stale:
            self._persist_locked()


class VisionStore:
    """Frame JPEGs + append-only JSONL provenance under DATA_DIR/vision/."""

    def __init__(self, data_dir: str) -> None:
        self.root = os.path.join(data_dir, "vision")
        self.frames_dir = os.path.join(self.root, "frames")
        self.log_path = os.path.join(self.root, "log.jsonl")
        os.makedirs(self.frames_dir, exist_ok=True)
        self._lock = threading.Lock()

    def save_frame(self, jpeg_bytes: bytes) -> str:
        name = f"{int(time.time())}-{uuid.uuid4().hex[:8]}.jpg"
        with open(os.path.join(self.frames_dir, name), "wb") as f:
            f.write(jpeg_bytes)
        self._prune_frames()
        return name

    def log(self, event: dict[str, Any]) -> None:
        record = {"ts": time.time(), **event}
        with self._lock:
            with open(self.log_path, "a", encoding="utf-8") as f:
                f.write(json.dumps(record, default=str) + "\n")

    def _prune_frames(self) -> None:
        try:
            names = sorted(os.listdir(self.frames_dir))
            if len(names) > MAX_SAVED_FRAMES:
                for name in names[:FRAME_PRUNE_BATCH]:
                    os.remove(os.path.join(self.frames_dir, name))
        except OSError:  # pruning is best-effort; never fail a capture over it
            logger.warning("vision: frame pruning failed", exc_info=True)


class DailyBudget:
    """Per-day VLM call cap. In-memory (resets on deploy) - a cost fuse, not
    an exact meter."""

    def __init__(self, limit: int = MAX_CALLS_PER_DAY) -> None:
        self.limit = limit
        self._day = ""
        self._count = 0
        self._lock = threading.Lock()

    def try_spend(self) -> bool:
        today = time.strftime("%Y-%m-%d")
        with self._lock:
            if self._day != today:
                self._day = today
                self._count = 0
            if self._count >= self.limit:
                return False
            self._count += 1
            return True

    @property
    def spent_today(self) -> int:
        with self._lock:
            return self._count


@dataclass
class VisionService:
    """Bundles the vision components; exposed on the app module so tests can
    swap the extractor for a fake."""

    extractor: VisionExtractor
    stages: StageReader
    tracker: MatchTracker
    queue: PendingQueue
    store: VisionStore
    budget: DailyBudget
    blueprint: Blueprint = field(init=False)


def create_vision_service(
    data_manager: Any,
    data_dir: str,
    timelines: PercentStore,
    links: MatchLinks,
    atomic_replace: Callable[[str, Callable[[str], None]], None] | None = None,
) -> VisionService:
    """Build the service + blueprint against the existing GameDataManager."""

    def known_characters() -> list[str]:
        try:
            return list(data_manager.get_characters().get("all_characters", []))
        except Exception:  # characters file problems must not kill capture
            logger.warning("vision: could not load character list", exc_info=True)
            return []

    def find_platforms(jpeg_bytes: bytes) -> list[Platform]:
        if not service.budget.try_spend():
            return []
        try:
            return service.extractor.platforms(jpeg_bytes)
        except Exception as e:  # one lost vote; the next frame asks again
            logger.warning(f"vision: platform check failed: {e}")
            return []

    service = VisionService(
        extractor=VisionExtractor(
            os.environ.get("ANTHROPIC_API_KEY"), known_characters
        ),
        stages=StageReader(StageMatcher.load(), find_platforms),
        tracker=MatchTracker(),
        queue=PendingQueue(
            path=os.path.join(data_dir, "vision_pending.json"),
            atomic_replace=atomic_replace,
        ),
        store=VisionStore(data_dir),
        budget=DailyBudget(),
    )

    def find_fighters(jpeg_bytes: bytes) -> dict[str, str]:
        if not service.budget.try_spend():
            return {}
        try:
            return service.extractor.fighters(jpeg_bytes)
        except Exception as e:  # one lost vote; the next frame asks again
            logger.warning(f"vision: fighter check failed: {e}")
            return {}

    def find_icons(jpeg_bytes: bytes) -> dict[str, Strip]:
        try:
            return icon_strips(jpeg_bytes)
        except OSError as e:  # not a readable picture
            logger.warning(f"vision: could not cut out the stock icons: {e}")
            return {}

    def look(
        capture_session_id: str, extraction: FrameExtraction, jpeg_bytes: bytes
    ) -> Sighting:
        """Read the rest of the frame. Paid checks stop once they are settled."""
        if extraction.screen_type not in METER_SCREENS:
            stage, known = normalize_name(extraction.stage, CANONICAL_STAGES)
            picked = known and extraction.screen_type == "stage_select"
            return sight(extraction, stage=stage if picked else None)
        icons = find_icons(jpeg_bytes)
        if extraction.screen_type != GAMEPLAY:
            return sight(extraction, icons=icons)
        now = service.tracker.current(capture_session_id)
        stage_known = now.in_match and now.stage_confirmed
        fighters_known = now.in_match and now.fighters_settled
        meters_visible = extraction.left_tag and extraction.right_tag
        return sight(
            extraction,
            stage=service.stages.read(jpeg_bytes, check_platforms=not stage_known),
            fighters=(
                find_fighters(jpeg_bytes)
                if meters_visible and not fighters_known
                else None
            ),
            icons=icons,
            picture=jpeg_bytes,
        )

    colours = FrameColours(data_dir)
    bp = Blueprint("vision", __name__, url_prefix="/api/vision")
    # send_from_directory needs an absolute path when the app cwd differs.
    frames_dir_abs = os.path.abspath(service.store.frames_dir)

    @bp.route("/keyframe", methods=["POST"])
    def vision_keyframe() -> Any:
        if not service.extractor.available:
            return (
                jsonify(
                    {
                        "success": False,
                        "message": "Vision is not configured (ANTHROPIC_API_KEY unset)",
                    }
                ),
                503,
            )
        frame = request.files.get("frame")
        if frame is None:
            return jsonify({"success": False, "message": "Missing frame file"}), 400
        jpeg_bytes = frame.read()
        if not jpeg_bytes or len(jpeg_bytes) > MAX_FRAME_BYTES:
            return jsonify({"success": False, "message": "Bad frame size"}), 400
        matt_side = request.form.get("mattSide", "left")
        if matt_side not in ("left", "right"):
            return jsonify({"success": False, "message": "Bad mattSide"}), 400
        capture_session_id = request.form.get("captureSessionId", "default")[:64]
        try:
            percents = parse_percents(request.form.get("percents"))
        except ValueError:
            return jsonify({"success": False, "message": "Bad percents"}), 400
        # Replaying a recording: read and track, but never queue or save.
        dry_run = request.form.get("dryRun") == "1"

        if not service.budget.try_spend():
            return (
                jsonify(
                    {
                        "success": False,
                        "message": "Daily vision budget reached - log manually",
                    }
                ),
                429,
            )

        try:
            extraction = service.extractor.extract(jpeg_bytes)
        except Exception as e:
            logger.error(f"vision: extraction failed: {e}")
            service.store.log({"type": "extract_error", "error": str(e)})
            return (
                jsonify({"success": False, "message": "Vision extraction failed"}),
                502,
            )

        match, ended = service.tracker.observe(
            capture_session_id, look(capture_session_id, extraction, jpeg_bytes)
        )
        card = build_card(ended, capture_session_id, matt_side) if ended else None
        item: dict[str, Any] | None = None
        frame_name: str | None = None

        def save_frame(jpeg: bytes) -> str:
            name = service.store.save_frame(jpeg)
            colours.save(capture_session_id, name, jpeg)
            return name

        if not dry_run:
            colours.see(capture_session_id, percents, jpeg_bytes)
            if extraction.screen_type in ("stage_select", "results") or (
                extraction.screen_type == GAMEPLAY
                and match.gameplay_reads <= GAMEPLAY_FRAMES_SAVED_PER_MATCH
            ):
                frame_name = save_frame(jpeg_bytes)
            if ended and card:
                # The last frame with both meters: names, fighters and stocks.
                shot = save_frame(ended.picture or jpeg_bytes)
                item = service.queue.add(card, shot)
        service.store.log(
            {
                "type": "keyframe",
                "captureSessionId": capture_session_id,
                "dryRun": dry_run,
                "mattSide": matt_side,
                "frame": frame_name,
                "extraction": asdict(extraction),
                "match": match.to_json(),
                "card": card,
                "pendingId": item["id"] if item else None,
            }
        )
        return jsonify(
            {
                "success": True,
                "screenType": extraction.screen_type,
                "match": match.to_json(),
                "card": card,
                "pendingCount": len(service.queue),
                "callsToday": service.budget.spent_today,
            }
        )

    def percents_say(item: dict[str, Any]) -> dict[str, Any] | None:
        """Looked up each time, as the timeline can arrive after the card."""
        session, number = item.get("captureSessionId"), item.get("matchNumber")
        if not item.get("reading") or session is None or number is None:
            return None
        card = (session, number, item["createdAt"])
        return disagreement(item, timelines.for_card(card))

    @bp.route("/pending", methods=["GET"])
    def vision_pending() -> Any:
        items = [
            {
                **item,
                "frameUrl": (
                    f"/api/vision/frames/{item['frameName']}"
                    if item.get("frameName")
                    else None
                ),
                "percentsSay": percents_say(item),
            }
            for item in service.queue.list()
        ]
        return jsonify({"success": True, "pending": items})

    @bp.route("/pending/<pending_id>/confirm", methods=["POST"])
    def vision_confirm(pending_id: str) -> Any:
        item = service.queue.get(pending_id)
        if item is None:
            return jsonify({"success": False, "message": "Unknown pending match"}), 404
        data = request.json or {}
        payload = {
            "shayneCharacter": data.get("shayneCharacter"),
            "mattCharacter": data.get("mattCharacter"),
            "winner": data.get("winner"),
            "stocksRemaining": data.get("stocksRemaining"),
            "stage": data.get("stage"),
        }
        if payload["winner"] not in ("Shayne", "Matt"):
            return jsonify({"success": False, "message": "Bad winner"}), 400
        if not all(
            isinstance(payload[k], str) and payload[k].strip()
            for k in ("shayneCharacter", "mattCharacter", "stage")
        ):
            return jsonify({"success": False, "message": "Missing fields"}), 400
        stocks = payload["stocksRemaining"]
        if stocks is not None and (not isinstance(stocks, int) or not 1 <= stocks <= 3):
            return jsonify({"success": False, "message": "Bad stocksRemaining"}), 400

        # Claim before logging: a double tap's second confirm pops None and
        # gets 409 instead of logging the same match twice.
        claimed = service.queue.pop(pending_id)
        if claimed is None:
            return jsonify({"success": False, "message": "Already confirmed"}), 409
        try:
            match_id = data_manager.add_game_with_id(payload)
        except Exception:
            service.queue.restore(claimed)
            raise
        if match_id is None:
            service.queue.restore(claimed)
            return jsonify({"success": False, "message": "Failed to log game"}), 500

        sides = confirmed_sides(claimed, payload)
        links.remember(match_id, {**claimed, **sides})
        service.store.log(
            {
                "type": "confirm",
                "pendingId": pending_id,
                "extracted": {
                    k: claimed.get(k)
                    for k in (
                        "shayneCharacter",
                        "mattCharacter",
                        "winner",
                        "stocksRemaining",
                        "stage",
                        "confidence",
                        "needsReview",
                        "reading",
                    )
                },
                "final": payload,
                "frame": claimed.get("frameName"),
                "matchId": match_id,
                "captureSessionId": claimed.get("captureSessionId"),
                "matchNumber": claimed.get("matchNumber"),
                **sides,
            }
        )
        return jsonify({"success": True, "message": "Game logged successfully"})

    @bp.route("/pending/<pending_id>/discard", methods=["POST"])
    def vision_discard(pending_id: str) -> Any:
        item = service.queue.pop(pending_id)
        if item is None:
            return jsonify({"success": False, "message": "Unknown pending match"}), 404
        service.store.log(
            {"type": "discard", "pendingId": pending_id, "frame": item.get("frameName")}
        )
        return jsonify({"success": True})

    @bp.route("/frames/<filename>", methods=["GET"])
    def vision_frame(filename: str) -> Any:
        folder = colours.folder_for(filename, frames_dir_abs)
        return send_from_directory(folder, filename)

    service.blueprint = bp
    return service
