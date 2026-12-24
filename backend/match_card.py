"""Who is who, and the confirm card for a finished match.

The game only knows player 1 (left) and player 2 (right), and the two swap
between matches. The names on the damage meters say which one is Matt.
"""

from __future__ import annotations

import re
from collections.abc import Mapping
from typing import Any, Protocol

from match_tracker import GAMEPLAY, SURE, MatchView, Sighting
from stock_reader import SIDES, Finish, Strip

# Names as the game shows them, in lower case without punctuation.
PLAYER_TAGS = {"wimwam": "Matt", "matt": "Matt", "shayne": "Shayne"}
OTHER_SIDE = {"left": "right", "right": "left"}
# Screens that still show the damage meters.
METER_SCREENS = (GAMEPLAY, "game_splash")


class ScreenRead(Protocol):
    """The parts of a frame read that say who is playing and who won."""

    @property
    def screen_type(self) -> str: ...
    @property
    def left_tag(self) -> str | None: ...
    @property
    def right_tag(self) -> str | None: ...
    @property
    def winner_side(self) -> str | None: ...


def slug(value: str) -> str:
    """Case/punctuation-insensitive key for name matching."""
    return re.sub(r"[^a-z0-9]", "", value.lower())


def matt_side_of(left_tag: str | None, right_tag: str | None) -> str | None:
    """The side Matt is on, or None if the names do not say or contradict."""
    left, right = (PLAYER_TAGS.get(slug(tag or "")) for tag in (left_tag, right_tag))
    if left == right:
        return None
    return "left" if left == "Matt" or right == "Shayne" else "right"


def sight(
    read: ScreenRead,
    stage: str | None = None,
    fighters: Mapping[str, str] | None = None,
    icons: Mapping[str, Strip] | None = None,
    picture: bytes | None = None,
) -> Sighting:
    """Combine everything read off one frame, keeping only what can be trusted.

    A side's icons count only while its name shows: full-screen effects hide the
    meters, and hidden icons would look like lost stocks.
    """
    tags = {"left": read.left_tag, "right": read.right_tag}
    named = [s for s in SIDES if tags[s] and read.screen_type in METER_SCREENS]
    playing = read.screen_type == GAMEPLAY
    return Sighting(
        screen_type=read.screen_type,
        stage=stage,
        matt_side=matt_side_of(read.left_tag, read.right_tag) if playing else None,
        fighters=fighters or {},
        icons={side: icons[side] for side in named} if icons else {},
        winner_side=None if playing else read.winner_side,
        picture=picture if len(named) == len(SIDES) else None,
    )


def _reading(end: Finish | None) -> dict[str, Any] | None:
    if end is None:
        return None
    return {
        "winnerSide": end.winner_side,
        "stocks": end.stocks,
        "winnerSure": round(end.winner_sure, 3),
        "stocksSure": round(end.stocks_sure, 3),
    }


def build_card(
    match: MatchView, capture_session_id: str, assumed_matt_side: str
) -> dict[str, Any]:
    """Fields for the confirm card. Anything uncertain is blank and listed."""
    matt = match.matt_side or assumed_matt_side
    players = {matt: "Matt", OTHER_SIDE[matt]: "Shayne"}
    end = match.finish
    winner = players[end.winner_side] if end and end.winner_sure >= SURE else None
    stocks = end.stocks if end and winner and end.stocks_sure >= SURE else None
    stage = match.stage if match.stage_confirmed else match.menu_stage
    known = {
        "players": match.matt_side,
        "fighters": match.fighters_settled,
        "winner": winner,
        "stocksRemaining": stocks,
        "stage": stage,
    }
    return {
        "captureSessionId": capture_session_id,
        "matchNumber": match.number,
        "mattSide": matt,
        "mattCharacter": match.fighter(matt),
        "shayneCharacter": match.fighter(OTHER_SIDE[matt]),
        "winner": winner,
        "stocksRemaining": stocks,
        "stage": stage,
        "confidence": (round(min(end.winner_sure, end.stocks_sure), 3) if end else 0.0),
        "needsReview": [name for name, value in known.items() if not value],
        "reading": _reading(end),
    }
