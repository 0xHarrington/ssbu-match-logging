# routes_charts.py
"""The whole match log in one compact response, for the frontend's charts.

The charts (frontend/src/charts/) each group the same games a different way,
so they share this one read and do the grouping in tested TypeScript.
"""

import logging
from typing import Any

import pandas as pd
from flask import Blueprint, jsonify

from runtime import data_manager

logger = logging.getLogger("app")

bp = Blueprint("charts", __name__)

MINUTE = pd.Timedelta(minutes=1)
EPOCH = pd.Timestamp(0)
NO_STAGE = "No Stage"


def compact_game_log(df: pd.DataFrame) -> dict[str, Any]:
    """Column arrays, oldest game first, with names replaced by list indexes.

    `t` counts minutes from 1970 on the logged wall clock, with no timezone:
    read it back as UTC to get the local time the game was played at.
    """
    df = df[df["winner"].isin(["Matt", "Shayne"])].sort_values(
        "datetime", kind="stable"
    )
    # Games from Oct-Nov 2025 have a unix timestamp where the stage should be.
    misplaced = df["stage"].astype(str).str.fullmatch(r"\d+(\.\d+)?")
    df = df.assign(stage=df["stage"].mask(misplaced, NO_STAGE))
    fighters = sorted(set(df["matt_character"]) | set(df["shayne_character"]))
    stages = sorted(set(df["stage"]))
    sessions = list(dict.fromkeys(df["session_id"].astype(str)))

    def indexes(column: str, names: list[str]) -> list[int]:
        lookup = {name: i for i, name in enumerate(names)}
        return [lookup[name] for name in df[column].astype(str)]

    stocks = pd.to_numeric(df["stocks_remaining"], errors="coerce")
    return {
        "fighters": fighters,
        "stages": stages,
        "sessions": sessions,
        "games": {
            "t": [int((when - EPOCH) // MINUTE) for when in df["datetime"]],
            "matt": indexes("matt_character", fighters),
            "shayne": indexes("shayne_character", fighters),
            "matt_won": [int(winner == "Matt") for winner in df["winner"]],
            "stocks": [None if pd.isna(left) else int(left) for left in stocks],
            "stage": indexes("stage", stages),
            "session": indexes("session_id", sessions),
        },
    }


@bp.route("/api/game_log")
def get_game_log() -> Any:
    """Every logged game, compact enough to load on a phone."""
    try:
        df = data_manager._assign_missing_session_ids(data_manager._load_data())
        return jsonify({"success": True, **compact_game_log(df)})
    except Exception as e:
        logger.error(f"Error in game log endpoint: {str(e)}")
        return jsonify({"success": False, "message": "Could not load the games"}), 500
