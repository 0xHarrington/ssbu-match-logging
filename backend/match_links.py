"""Which percent timeline belongs to which logged match.

A confirm card knows its capture session, its match number, its time and Matt's
side, but the match log does not, and its columns do not change (plans/011). So
confirming a card notes them here under the new match_id, in
DATA_DIR/vision/match_links.json.
The timeline is looked up on every read, as it can arrive after the confirm.
"""

from __future__ import annotations

import json
import logging
import os
import threading
from collections.abc import Mapping
from datetime import UTC, datetime
from typing import Any

from flask import Blueprint, jsonify

from match_card import OTHER_SIDE
from percent_timelines import CardKey, PercentStore, Replace
from stock_reader import SIDES

logger = logging.getLogger(__name__)

Link = dict[str, Any]


def confirmed_sides(card: Mapping[str, Any], logged: Mapping[str, Any]) -> Link:
    """Matt's side once a person has confirmed the card.

    With no names read, the card's side is a guess. Swapping its two fighters then
    says that the guess was wrong. Any other edit says nothing about the sides.
    """
    side, review = card.get("mattSide"), card.get("needsReview")
    sure = isinstance(review, list) and "players" not in review
    matt, shayne = card.get("mattCharacter"), card.get("shayneCharacter")
    swapped = (logged["mattCharacter"], logged["shayneCharacter"]) == (shayne, matt)
    if not sure and swapped and matt != shayne:
        side = OTHER_SIDE.get(side, side)
    return {"mattSide": side, "sidesSure": sure}


def _link_facts(raw: Any) -> Link | None:
    """The fields that lead to a timeline, or None if any is missing or wrong."""
    if not isinstance(raw, Mapping):
        return None
    session, number = raw.get("captureSessionId"), raw.get("matchNumber")
    side, sure = raw.get("mattSide"), raw.get("sidesSure")
    if not isinstance(session, str) or not session:
        return None
    if side not in SIDES or not isinstance(sure, bool):
        return None
    if not isinstance(number, int) or isinstance(number, bool):
        return None
    # No link was ever stored without the time of its card, so there is nothing to
    # fall back to: without it, it could lead to another match's timeline.
    queued_at = raw.get("cardCreatedAt")
    if not isinstance(queued_at, (int, float)) or isinstance(queued_at, bool):
        return None
    return {
        "captureSessionId": session,
        "matchNumber": number,
        "cardCreatedAt": queued_at,
        "mattSide": side,
        "sidesSure": sure,
    }


def _card_key(link: Link) -> CardKey:
    return link["captureSessionId"], link["matchNumber"], link["cardCreatedAt"]


class MatchLinks:
    """The links by match_id. Losing one never costs a logged match."""

    def __init__(self, data_dir: str, replace: Replace) -> None:
        self.path = os.path.join(data_dir, "vision", "match_links.json")
        os.makedirs(os.path.dirname(self.path), exist_ok=True)
        self._replace = replace
        self._lock = threading.Lock()

    def all(self) -> dict[str, Link]:
        return self._load() or {}

    def remember(self, match_id: str, card: Mapping[str, Any]) -> None:
        """Link a match to the timeline of its card, which carries the confirmed
        sides. A failure is only logged."""
        facts = _link_facts({**card, "cardCreatedAt": card.get("createdAt")})
        if facts is None:
            return
        link = {**facts, "linkedAt": datetime.now(UTC).isoformat()}
        try:
            with self._lock:
                links = self._load()
                if links is None:  # do not write over what might be repaired
                    os.replace(self.path, f"{self.path}.unreadable")
                self._write({**(links or {}), match_id: link})
        except Exception:
            logger.warning("links: could not link match %s", match_id, exc_info=True)

    def forget(self, match_id: str) -> None:
        """Drop the link of a removed match. A failure is only logged."""
        try:
            with self._lock:
                links = self._load() or {}
                if match_id in links:
                    self._write({k: v for k, v in links.items() if k != match_id})
        except Exception:
            logger.warning("links: could not unlink match %s", match_id, exc_info=True)

    def _load(self) -> dict[str, Link] | None:
        """Every well-formed link; None if there is a file but it is unreadable."""
        try:
            with open(self.path, encoding="utf-8") as f:
                raw = json.load(f)
            if not isinstance(raw, dict):
                raise ValueError("not a JSON object")
        except FileNotFoundError:
            return {}
        except (OSError, ValueError, RecursionError):
            logger.warning("links: could not read %s", self.path, exc_info=True)
            return None
        return {k: v for k, v in raw.items() if _link_facts(v)}

    def _write(self, links: Mapping[str, Link]) -> None:
        def write(path: str) -> None:
            with open(path, "w", encoding="utf-8") as f:
                json.dump(links, f)

        self._replace(self.path, write)


def create_link_blueprint(links: MatchLinks, timelines: PercentStore) -> Blueprint:
    bp = Blueprint("match_links", __name__)

    @bp.route("/api/matches/<match_id>/percents", methods=["GET"])
    def match_percents(match_id: str) -> Any:
        link = links.all().get(match_id)
        timeline = link and timelines.for_card(_card_key(link))
        if not link or not timeline:
            return jsonify({"success": False, "message": "No timeline"}), 404
        percents = {
            "matchId": match_id,
            "mattSide": link["mattSide"],
            "sidesSure": link["sidesSure"],
            "timeline": timeline,
        }
        return jsonify({"success": True, "percents": percents})

    @bp.route("/api/percents/linked", methods=["GET"])
    def linked_matches() -> Any:
        known = links.all()
        names = timelines.names_for([_card_key(link) for link in known.values()])
        ids = [match_id for match_id, name in zip(known, names, strict=True) if name]
        return jsonify({"success": True, "matchIds": ids})

    return bp
