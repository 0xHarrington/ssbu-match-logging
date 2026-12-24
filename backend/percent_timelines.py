"""Stores the percent timeline of each match that the browser has read.

The browser reads the damage meters itself (frontend/src/capture/percent*.ts)
and posts one timeline when a match ends. One JSON file per match is kept under
DATA_DIR/vision/percents/. The match log is never touched. See plans/012.
"""

from __future__ import annotations

import json
import logging
import math
import os
import re
from collections.abc import Callable
from typing import Any, Literal

from flask import Blueprint, jsonify, request

logger = logging.getLogger(__name__)

MAX_BODY_BYTES = 256 * 1024
MAX_POINTS = 3000
MAX_KNOCKOUTS = 10
MAX_PERCENT = 999.9
STOCKS = 3
MAX_FILES = 5000
SESSION_ID = re.compile(r"[A-Za-z0-9-]{1,64}")

Replace = Callable[[str, Callable[[str], None]], None]


class BadTimeline(ValueError):
    """The posted timeline breaks a rule; the message says which."""


def _number(value: Any, name: str, low: float, high: float) -> float:
    ok = isinstance(value, (int, float)) and not isinstance(value, bool)
    if not ok or not math.isfinite(value) or not low <= value <= high:
        raise BadTimeline(f"Bad {name}")
    return float(value)


def _time(value: Any, name: str) -> float:
    return round(_number(value, name, 0, 1e11), 2)


def _percent(value: Any) -> float:
    return round(_number(value, "percent", 0, MAX_PERCENT), 1)


def _list(value: Any, name: str, longest: int) -> list[Any]:
    if not isinstance(value, list) or len(value) > longest:
        raise BadTimeline(f"Bad {name}")
    return value


def _side(raw: Any) -> dict[str, Any]:
    if not isinstance(raw, dict):
        raise BadTimeline("Bad side")
    points = []
    for point in _list(raw.get("points"), "points", MAX_POINTS):
        if not isinstance(point, list) or len(point) != 2:
            raise BadTimeline("Bad point")
        points.append([_time(point[0], "point time"), _percent(point[1])])
    if not points:
        raise BadTimeline("Bad points")
    knockouts = []
    for knockout in _list(raw.get("knockouts"), "knockouts", MAX_KNOCKOUTS):
        if not isinstance(knockout, dict):
            raise BadTimeline("Bad knockout")
        knockouts.append(
            {
                "at": _time(knockout.get("at"), "knockout time"),
                "percent": _percent(knockout.get("percent")),
            }
        )
    return {
        "points": points,
        "knockouts": knockouts,
        "lastSeenAt": _time(raw.get("lastSeenAt"), "lastSeenAt"),
    }


def _whole(value: Any, name: str, high: int) -> int | None:
    if value is None:
        return None
    if not isinstance(value, int) or isinstance(value, bool) or not 0 <= value <= high:
        raise BadTimeline(f"Bad {name}")
    return value


def _stocks_lost(value: Any) -> list[int] | None:
    if value is None:
        return None
    lost = [_whole(v, "stocksLost", MAX_KNOCKOUTS + 1) for v in _list(value, "", 2)]
    if len(lost) != 2 or None in lost:
        raise BadTimeline("Bad stocksLost")
    return [v for v in lost if v is not None]


def parse_timeline(raw: Any) -> dict[str, Any]:
    """Check a posted timeline and keep only the known fields."""
    if not isinstance(raw, dict):
        raise BadTimeline("Expected an object")
    session = raw.get("captureSessionId")
    if not isinstance(session, str) or not SESSION_ID.fullmatch(session):
        raise BadTimeline("Bad captureSessionId")
    sides = [_side(side) for side in _list(raw.get("sides"), "sides", 2)]
    if len(sides) != 2:
        raise BadTimeline("Bad sides")
    if not isinstance(raw.get("joinedLate"), bool):
        raise BadTimeline("Bad joinedLate")
    started = _time(raw.get("startedAt"), "startedAt")
    ended = _time(raw.get("endedAt"), "endedAt")
    if ended < started:
        raise BadTimeline("Bad endedAt")
    return {
        "captureSessionId": session,
        "matchNumber": _whole(raw.get("matchNumber"), "matchNumber", 10_000),
        "startedAt": started,
        "endedAt": ended,
        "joinedLate": raw["joinedLate"],
        "stocksLost": _stocks_lost(raw.get("stocksLost")),
        "winner": _whole(raw.get("winner"), "winner", 1),
        "stocksLeft": _whole(raw.get("stocksLeft"), "stocksLeft", STOCKS),
        "sides": sides,
    }


class PercentStore:
    def __init__(self, data_dir: str, replace: Replace) -> None:
        self.folder = os.path.join(data_dir, "vision", "percents")
        os.makedirs(self.folder, exist_ok=True)
        self._replace = replace

    def save(self, timeline: dict[str, Any]) -> str:
        """Posting the same match again replaces it, so retries are safe."""
        started = int(timeline["startedAt"])
        name = f"{started:012d}_{timeline['captureSessionId']}.json"

        def write(path: str) -> None:
            with open(path, "w", encoding="utf-8") as f:
                json.dump(timeline, f)

        self._replace(os.path.join(self.folder, name), write)
        self._prune()
        return name

    def for_match(
        self, capture_session_id: str, match_number: int
    ) -> dict[str, Any] | None:
        """The timeline for a match numbered by StageTracker, if one arrived."""
        for name in reversed(self._names()):
            if not name.endswith(f"_{capture_session_id}.json"):
                continue
            timeline = self._load(name)
            if timeline and timeline.get("matchNumber") == match_number:
                return timeline
        return None

    def _names(self) -> list[str]:
        return sorted(n for n in os.listdir(self.folder) if n.endswith(".json"))

    def _load(self, name: str) -> dict[str, Any] | None:
        try:
            with open(os.path.join(self.folder, name), encoding="utf-8") as f:
                loaded = json.load(f)
        except (OSError, ValueError):
            logger.warning("percents: could not read %s", name, exc_info=True)
            return None
        return loaded if isinstance(loaded, dict) else None

    def _prune(self) -> None:
        names = self._names()
        for name in names[: max(len(names) - MAX_FILES, 0)]:
            os.remove(os.path.join(self.folder, name))


def compare_stocks(
    timeline: dict[str, Any] | None,
    winner_side: Literal["left", "right"] | None,
    stocks_left: int | None,
) -> Literal["agree", "differ", "unknown"]:
    """Check another reading of the final score against the percent timeline.

    "unknown" when either reading is missing or unsure, so that only a real
    contradiction gets flagged.
    """
    if timeline is None or timeline["winner"] is None or winner_side is None:
        return "unknown"
    if timeline["winner"] != ("left", "right").index(winner_side):
        return "differ"
    if timeline["stocksLeft"] is None or stocks_left is None:
        return "unknown"
    return "agree" if timeline["stocksLeft"] == stocks_left else "differ"


def create_percent_blueprint(store: PercentStore) -> Blueprint:
    bp = Blueprint("percents", __name__, url_prefix="/api/percents")

    @bp.route("", methods=["POST"])
    def save_timeline() -> Any:
        if (request.content_length or 0) > MAX_BODY_BYTES:
            return jsonify({"success": False, "message": "Timeline too large"}), 413
        try:
            timeline = parse_timeline(request.get_json(silent=True))
        except BadTimeline as problem:
            return jsonify({"success": False, "message": str(problem)}), 400
        return jsonify({"success": True, "name": store.save(timeline)})

    @bp.route("/<capture_session_id>/<int:match_number>", methods=["GET"])
    def get_timeline(capture_session_id: str, match_number: int) -> Any:
        timeline = store.for_match(capture_session_id, match_number)
        if timeline is None:
            return jsonify({"success": False, "message": "No timeline"}), 404
        return jsonify({"success": True, "timeline": timeline})

    return bp
