"""Match start/end tracking and stage voting over a steady stream of frames.

One frame is weak evidence: the camera zooms, effects cover the stage, and two
pairs of stages look alike. So each gameplay frame casts one vote, and a stage
counts as confirmed only once it leads the runner-up by CONFIRM_LEAD.
"""

from __future__ import annotations

import threading
from collections.abc import Mapping
from dataclasses import dataclass, field, replace
from typing import Any

GAMEPLAY = "gameplay"
# One odd read mid-match (a blur, a full-screen effect) must not split a match.
END_AFTER_MISSES = 2
CONFIRM_LEAD = 2
# Fewer gameplay reads than this (about 30 s at one read per 5 s) is a game
# someone threw or quit, not one to log.
MIN_REAL_READS = 6


@dataclass(frozen=True)
class MatchView:
    """What is known about the current match, or the last one when idle."""

    number: int = 0
    in_match: bool = False
    votes: Mapping[str, int] = field(default_factory=dict)
    misses: int = 0
    gameplay_reads: int = 0
    seen_idle: bool = False
    joined_late: bool = False

    def _ranked(self) -> list[tuple[str, int]]:
        return sorted(self.votes.items(), key=lambda kv: kv[1], reverse=True)

    @property
    def stage(self) -> str | None:
        """The leading stage, or None with no votes or a tie for first."""
        ranked = self._ranked()
        if not ranked:
            return None
        if len(ranked) > 1 and ranked[0][1] == ranked[1][1]:
            return None
        return ranked[0][0]

    @property
    def stage_confirmed(self) -> bool:
        ranked = self._ranked()
        if not ranked:
            return False
        runner_up = ranked[1][1] if len(ranked) > 1 else 0
        return ranked[0][1] - runner_up >= CONFIRM_LEAD

    @property
    def too_short(self) -> bool:
        """A thrown game. Never true if the camera started partway through."""
        return not self.joined_late and 0 < self.gameplay_reads < MIN_REAL_READS

    def to_json(self) -> dict[str, Any]:
        return {
            "number": self.number,
            "inMatch": self.in_match,
            "stage": self.stage,
            "stageConfirmed": self.stage_confirmed,
            "stageVotes": dict(self.votes),
            "skipped": self.too_short and not self.in_match,
        }


class StageTracker:
    """Per-capture-session match state, fed one classified frame at a time."""

    def __init__(self) -> None:
        self._views: dict[str, MatchView] = {}
        self._lock = threading.Lock()

    def current(self, capture_session_id: str) -> MatchView:
        with self._lock:
            return self._views.get(capture_session_id, MatchView())

    def observe(
        self, capture_session_id: str, screen_type: str, stage: str | None
    ) -> MatchView:
        """Feed one frame. `stage` must be a canonical name, or None."""
        with self._lock:
            view = self._views.get(capture_session_id, MatchView())
            updated = self._advance(view, screen_type, stage)
            self._views[capture_session_id] = updated
            return updated

    @staticmethod
    def _advance(view: MatchView, screen_type: str, stage: str | None) -> MatchView:
        if screen_type != GAMEPLAY:
            if not view.in_match:
                return replace(view, seen_idle=True)
            misses = view.misses + 1
            return replace(
                view,
                misses=misses,
                in_match=misses < END_AFTER_MISSES,
                seen_idle=True,
            )
        if not view.in_match:
            view = MatchView(
                number=view.number + 1,
                in_match=True,
                seen_idle=view.seen_idle,
                joined_late=not view.seen_idle,
            )
        votes = dict(view.votes)
        if stage is not None:
            votes[stage] = votes.get(stage, 0) + 1
        return replace(
            view, misses=0, votes=votes, gameplay_reads=view.gameplay_reads + 1
        )
