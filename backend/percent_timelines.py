"""Stores the percent timeline of each match that the browser has read.

The browser reads the damage meters itself (frontend/src/capture/percent*.ts)
and posts one timeline when a match ends. One JSON file per match is kept under
DATA_DIR/vision/percents/. The match log is never touched. See plans/012.
"""

from __future__ import annotations

import json
import logging
import os
import re
from collections.abc import Callable, Collection, Mapping, Sequence
from typing import Any

from flask import Blueprint, jsonify, request
from werkzeug.exceptions import RequestEntityTooLarge

from match_tracker import SURE

logger = logging.getLogger(__name__)

MAX_BODY_BYTES = 256 * 1024
MAX_POINTS = 3000
MAX_KNOCKOUTS = 10
MAX_PERCENT = 999.9
STOCKS = 3
MAX_FILES = 5000
# See MatchPercents in frontend/src/capture/percentTimeline.ts.
FLAGS = ("joinedLate", "interrupted", "endSeen")
SESSION_ID = re.compile(r"[A-Za-z0-9-]{1,64}")

Replace = Callable[[str, Callable[[str], None]], None]
FileVersion = tuple[int, int, int]
# Capture session, match number, and when the server queued the card.
CardKey = tuple[str, int, float]
# Match number and when the match ended.
Label = tuple[int, float]

# A match number is not enough to find a timeline: numbers start at 1 again when
# the server restarts. So the timeline must also end when its card says play did.
# A card is queued 10 to 20 s after play stops (plans/011), about 25 s with a slow
# read. Matches are 30 s apart and last 30 s, so the match before ended at least
# 70 s before the card and the match after ends at least 40 s after it. 45 s lies
# halfway between 20 and 70, which allows a clock about 20 s slow. A timeline cannot
# end after its card, so the 5 s are only for a fast phone clock.
# How fast is not measured. A sure winner closes the card at the second miss, 5 to
# 10 s after the last knockout (match_tracker.py), and the winner's meter can hold
# endedAt up about 4 s. So the smallest real gap is probably about 3 s, and the
# clock may be about 8 s fast. The first live session will settle it.
ENDS_BEFORE_CARD_SEC = 45
ENDS_AFTER_CARD_SEC = 5


class BadTimeline(ValueError):
    """The posted timeline breaks a rule; the message says which."""


def _number(value: Any, name: str, low: float, high: float) -> float:
    ok = isinstance(value, (int, float)) and not isinstance(value, bool)
    if not ok or not low <= value <= high:  # also refuses NaN and infinity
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
    flags = {name: raw.get(name) for name in FLAGS}
    for name, value in flags.items():
        if not isinstance(value, bool):
            raise BadTimeline(f"Bad {name}")
    started = _time(raw.get("startedAt"), "startedAt")
    ended = _time(raw.get("endedAt"), "endedAt")
    if ended < started:
        raise BadTimeline("Bad endedAt")
    return {
        "captureSessionId": session,
        "matchNumber": _whole(raw.get("matchNumber"), "matchNumber", 10_000),
        "startedAt": started,
        "endedAt": ended,
        **flags,
        "stocksLost": _stocks_lost(raw.get("stocksLost")),
        "winner": _whole(raw.get("winner"), "winner", 1),
        "stocksLeft": _whole(raw.get("stocksLeft"), "stocksLeft", STOCKS),
        "sides": sides,
    }


def _label(timeline: Mapping[str, Any] | None) -> Label | None:
    if timeline is None:
        return None
    number, ended = timeline.get("matchNumber"), timeline.get("endedAt")
    if not isinstance(number, int) or not isinstance(ended, (int, float)):
        return None
    return number, ended


def _nearest(ends: Mapping[str, float], queued_at: float) -> str | None:
    """The file whose match ended nearest to its card, if near enough.

    One that ended after the card counts only if none ended before it.
    """
    after = {name: ended - queued_at for name, ended in ends.items()}
    near = {
        name: sec
        for name, sec in after.items()
        if -ENDS_BEFORE_CARD_SEC <= sec <= ENDS_AFTER_CARD_SEC
    }
    before = [name for name, sec in near.items() if sec <= 0]
    return min(before or near, key=lambda name: abs(near[name]), default=None)


class PercentStore:
    def __init__(self, data_dir: str, replace: Replace) -> None:
        self.folder = os.path.join(data_dir, "vision", "percents")
        os.makedirs(self.folder, exist_ok=True)
        self._replace = replace
        # By file name, with the file version each label was read from.
        self._labels: dict[str, tuple[FileVersion, Label | None]] = {}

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

    def for_card(self, card: CardKey) -> dict[str, Any] | None:
        """The timeline of the match this card was made for, if it arrived."""
        name = self.names_for([card])[0]
        return self._load(name) if name else None

    def names_for(self, cards: Sequence[CardKey]) -> list[str | None]:
        """For each card the file with its match's timeline, or None.

        Cheap enough for every page load: the file name gives the session, and a
        file is parsed only the first time or after it was replaced.
        """
        ends = self._ends({session for session, _, _ in cards})
        return [
            _nearest(ends.get((session, number), {}), queued_at)
            for session, number, queued_at in cards
        ]

    def _ends(
        self, sessions: Collection[str]
    ) -> dict[tuple[str, int], dict[str, float]]:
        """When each stored timeline ended, by session and number, then by file."""
        names = self._names()
        fresh: dict[str, tuple[FileVersion, Label | None]] = {}
        ends: dict[tuple[str, int], dict[str, float]] = {}
        for name in names:
            session = name.partition("_")[2].removesuffix(".json")
            if session not in sessions:
                continue
            try:
                stat = os.stat(os.path.join(self.folder, name))
            except FileNotFoundError:  # pruned since it was listed
                continue
            version = (stat.st_ino, stat.st_mtime_ns, stat.st_size)
            entry = self._labels.get(name)
            if entry is None or entry[0] != version:
                entry = (version, _label(self._load(name)))
            fresh[name] = entry
            if entry[1]:
                number, ended = entry[1]
                ends.setdefault((session, number), {})[name] = ended
        stored = set(names)
        kept = {name: v for name, v in self._labels.items() if name in stored}
        self._labels = {**kept, **fresh}
        return ends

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


def disagreement(
    card: Mapping[str, Any], timeline: Mapping[str, Any] | None
) -> dict[str, Any] | None:
    """What the percents say, when that contradicts the card's own reading.

    None when they agree or when either is unsure: only a real contradiction is
    worth a warning, and percents never fill in a field the card left blank.
    """
    reading = card.get("reading")
    if timeline is None or timeline.get("winner") is None or not reading:
        return None
    if reading["winnerSide"] is None or reading["winnerSure"] < SURE:
        return None
    side, stocks = ("left", "right")[timeline["winner"]], timeline.get("stocksLeft")
    stocks_known = stocks is not None and reading["stocks"] is not None
    if side == reading["winnerSide"] and (
        not stocks_known or reading["stocksSure"] < SURE or stocks == reading["stocks"]
    ):
        return None
    matt_won = side == card.get("mattSide")
    return {"winner": "Matt" if matt_won else "Shayne", "stocksRemaining": stocks}


def create_percent_blueprint(store: PercentStore) -> Blueprint:
    bp = Blueprint("percents", __name__, url_prefix="/api/percents")

    @bp.route("", methods=["POST"])
    def save_timeline() -> Any:
        # Also holds for bodies sent without a length.
        request.max_content_length = MAX_BODY_BYTES
        try:
            timeline = parse_timeline(request.get_json(silent=True))
        except RequestEntityTooLarge:
            return jsonify({"success": False, "message": "Timeline too large"}), 413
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
