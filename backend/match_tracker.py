"""Follow matches over a steady stream of frames and gather what each one showed.

One frame is weak evidence: the camera zooms, effects cover the picture, and
menus flash by. So each frame only adds to a tally, and a stage or a fighter
counts as known once it leads the runner-up by CONFIRM_LEAD. When a match ends,
the tracker waits briefly for the results screen, works out how it finished, and
reports it once.
"""

from __future__ import annotations

import threading
from collections.abc import Mapping
from dataclasses import dataclass, field, replace
from typing import Any

from stock_reader import SIDES, Finish, Strip, finish

GAMEPLAY = "gameplay"
# One odd read mid-match (a blur, a full-screen effect) must not split a match.
END_AFTER_MISSES = 2
# How long to wait for the results screen: 20 s after play, at one read per 5 s.
LAST_CALL_MISSES = 4
CONFIRM_LEAD = 2
# Fewer gameplay reads than this (about 30 s at one read per 5 s) is a game
# someone threw or quit, not one to log.
MIN_REAL_READS = 6
# Below this the card leaves the field blank for a human.
SURE = 0.9

Votes = Mapping[str, int]


def _add(votes: Votes, choice: str | None) -> Votes:
    return votes if choice is None else {**votes, choice: votes.get(choice, 0) + 1}


def _leader(votes: Votes) -> tuple[str | None, int]:
    """The choice in front and its lead, or None with no votes or a tie."""
    ranked = sorted(votes.items(), key=lambda kv: kv[1], reverse=True)
    if not ranked:
        return None, 0
    lead = ranked[0][1] - (ranked[1][1] if len(ranked) > 1 else 0)
    return (ranked[0][0] if lead else None), lead


@dataclass(frozen=True)
class Sighting:
    """What one frame showed. Sides are "left" (P1) and "right" (P2)."""

    screen_type: str
    stage: str | None = None
    matt_side: str | None = None
    fighters: Mapping[str, str] = field(default_factory=dict)
    icons: Mapping[str, Strip] = field(default_factory=dict)
    winner_side: str | None = None
    picture: bytes | None = None


@dataclass(frozen=True)
class MatchView:
    """What is known about the current match, or the last one when idle."""

    number: int = 0
    in_match: bool = False
    votes: Votes = field(default_factory=dict)
    misses: int = 0
    gameplay_reads: int = 0
    seen_idle: bool = False
    joined_late: bool = False
    matt_sides: Votes = field(default_factory=dict)
    fighters: Mapping[str, Votes] = field(default_factory=dict)
    icons: Mapping[str, tuple[Strip, ...]] = field(default_factory=dict, compare=False)
    winner_reads: Votes = field(default_factory=dict)
    # Stage highlighted on the menu before this match, and before the next one.
    menu_stage: str | None = None
    next_stage: str | None = None
    # The last frame that showed both damage meters.
    picture: bytes | None = field(default=None, repr=False)
    finish: Finish | None = None
    closed: bool = False

    @property
    def stage(self) -> str | None:
        """The leading stage, or None with no votes or a tie for first."""
        return _leader(self.votes)[0]

    @property
    def stage_confirmed(self) -> bool:
        return _leader(self.votes)[1] >= CONFIRM_LEAD

    @property
    def matt_side(self) -> str | None:
        return _leader(self.matt_sides)[0]

    def fighter(self, side: str) -> str | None:
        """The fighter on this side, once the reads agree."""
        name, lead = _leader(self.fighters.get(side, {}))
        return name if lead >= CONFIRM_LEAD else None

    @property
    def fighters_settled(self) -> bool:
        return all(self.fighter(side) for side in SIDES)

    @property
    def too_short(self) -> bool:
        """A thrown game. Never true if the camera started partway through."""
        return not self.joined_late and 0 < self.gameplay_reads < MIN_REAL_READS

    @property
    def skipped(self) -> str | None:
        """Why a finished match is not offered for logging."""
        if self.in_match:
            return None
        if self.too_short:
            return "short"
        return "quit" if self.finish and self.finish.unfinished else None

    def to_json(self) -> dict[str, Any]:
        return {
            "number": self.number,
            "inMatch": self.in_match,
            "stage": self.stage,
            "stageConfirmed": self.stage_confirmed,
            "stageVotes": dict(self.votes),
            "skipped": self.skipped,
        }


def _more_icons(view: MatchView, seen: Sighting) -> Mapping[str, tuple[Strip, ...]]:
    added = {s: (*view.icons.get(s, ()), strip) for s, strip in seen.icons.items()}
    return {**view.icons, **added}


def _play(view: MatchView, seen: Sighting) -> MatchView:
    fighters = {
        side: _add(view.fighters.get(side, {}), seen.fighters.get(side))
        for side in SIDES
    }
    return replace(
        view,
        misses=0,
        gameplay_reads=view.gameplay_reads + 1,
        votes=_add(view.votes, seen.stage),
        matt_sides=_add(view.matt_sides, seen.matt_side),
        fighters=fighters,
        icons=_more_icons(view, seen),
        picture=seen.picture or view.picture,
    )


def _idle(view: MatchView, seen: Sighting) -> MatchView:
    misses = view.misses + 1
    awaiting = view.number > 0 and not view.closed
    return replace(
        view,
        misses=misses,
        in_match=view.in_match and misses < END_AFTER_MISSES,
        seen_idle=True,
        next_stage=seen.stage or view.next_stage,
        # The GAME! screen still shows the meters.
        icons=_more_icons(view, seen) if view.in_match else view.icons,
        winner_reads=_add(view.winner_reads, seen.winner_side if awaiting else None),
    )


def _close(view: MatchView, last_call: bool) -> tuple[MatchView, MatchView | None]:
    """Finish off an ended match once its result is clear or time is up.

    Returns the view to keep and, once per match worth logging, the full view.
    """
    if view.number == 0 or view.in_match or view.closed:
        return view, None
    if view.too_short:
        return replace(view, closed=True, icons={}, picture=None), None
    if not last_call and not view.winner_reads:
        return view, None
    left, right = (view.icons.get(side, ()) for side in SIDES)
    end = finish(left, right, view.winner_reads)
    sure = end is not None and min(end.winner_sure, end.stocks_sure) >= SURE
    if not last_call and not sure:
        return view, None
    done = replace(view, finish=end, closed=True)
    kept = replace(done, icons={}, picture=None)
    glimpse = end is None and view.gameplay_reads < MIN_REAL_READS
    return kept, None if kept.skipped or glimpse else done


class MatchTracker:
    """Per-capture-session match state, fed one classified frame at a time."""

    def __init__(self) -> None:
        self._views: dict[str, MatchView] = {}
        self._lock = threading.Lock()

    def current(self, capture_session_id: str) -> MatchView:
        with self._lock:
            return self._views.get(capture_session_id, MatchView())

    def observe(
        self, capture_session_id: str, seen: Sighting
    ) -> tuple[MatchView, MatchView | None]:
        """Feed one frame. Also returns a match, once, when it is ready to log."""
        with self._lock:
            view = self._views.get(capture_session_id, MatchView())
            updated, ended = self._advance(view, seen)
            self._views[capture_session_id] = updated
            return updated, ended

    @staticmethod
    def _advance(view: MatchView, seen: Sighting) -> tuple[MatchView, MatchView | None]:
        if seen.screen_type != GAMEPLAY:
            view = _idle(view, seen)
            return _close(view, last_call=view.misses >= LAST_CALL_MISSES)
        ended = None
        if not view.in_match:
            _, ended = _close(view, last_call=True)
            view = MatchView(
                number=view.number + 1,
                in_match=True,
                seen_idle=view.seen_idle,
                joined_late=not view.seen_idle,
                menu_stage=view.next_stage,
            )
        return _play(view, seen), ended
