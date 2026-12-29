# routes_matches.py
import csv
import json
import logging
import os
from datetime import datetime
from typing import Any

import pandas as pd
from flask import Blueprint, jsonify, request

from game_data import EASTERN
from runtime import DATA_DIR, data_manager, match_links

logger = logging.getLogger("app")

bp = Blueprint("matches", __name__)


@bp.route("/log_game", methods=["POST"])
@bp.route("/api/log_game", methods=["POST"])
def log_game():
    """Handle game logging POST requests."""
    try:
        data = request.get_json(silent=True)
        error = _validate_log_payload(data)
        if error is not None:
            return jsonify({"success": False, "message": error}), 400

        success = data_manager.add_game(data)

        if success:
            try:
                # Get updated matchup stats
                df = data_manager._load_data()
                matchup_data = df[
                    (df["shayne_character"] == data["shayneCharacter"])
                    & (df["matt_character"] == data["mattCharacter"])
                ]

                # Prepare recent games with only needed columns and handle NaN values
                recent_games_df = matchup_data.sort_values(
                    "datetime", ascending=False
                ).head(5)
                recent_games = []
                for _, row in recent_games_df.iterrows():
                    recent_games.append(
                        {
                            "datetime": (
                                row["datetime"].strftime("%Y-%m-%d %H:%M:%S")
                                if pd.notna(row["datetime"])
                                else None
                            ),
                            "winner": (
                                row["winner"] if pd.notna(row["winner"]) else None
                            ),
                            "stocks_remaining": (
                                float(row["stocks_remaining"])
                                if pd.notna(row["stocks_remaining"])
                                else None
                            ),
                        }
                    )

                stats = {
                    "total_games": len(matchup_data),
                    "shayne_wins": len(
                        matchup_data[matchup_data["winner"] == "Shayne"]
                    ),
                    "matt_wins": len(matchup_data[matchup_data["winner"] == "Matt"]),
                    "recent_games": recent_games,
                }
            except Exception as e:
                # The row is already written; a stats failure must not become
                # a 500 that invites a duplicate retry.
                logger.error(f"Error building matchup stats: {str(e)}")
                stats = None

            return jsonify(
                {"success": True, "message": "Game logged successfully", "stats": stats}
            )
        else:
            return jsonify({"success": False, "message": "Failed to log game"}), 500

    except Exception as e:
        logger.error(f"Error in log_game endpoint: {str(e)}")
        return jsonify({"success": False, "message": str(e)}), 500


@bp.route("/api/stats", methods=["GET"])
def get_stats():
    """Return basic statistics about the games."""
    try:
        stats = data_manager.get_stats()
        return jsonify({"success": True, "stats": stats})
    except Exception as e:
        logger.error(f"Error in stats endpoint: {str(e)}")
        return jsonify({"success": False, "message": str(e)}), 500


@bp.route("/api/recent_games")
def get_recent_games():
    """Return the most recent games."""
    try:
        df = data_manager.get_recent_games(5)
        # Replace NaN values with None before converting to dict
        df = df.fillna("")
        games = df.to_dict("records")
        return jsonify({"success": True, "games": games})
    except Exception as e:
        logger.error(f"Error getting recent games: {str(e)}")
        return jsonify({"success": False, "message": str(e)}), 500


@bp.route("/matchup_stats", methods=["GET"])
@bp.route("/api/matchup_stats", methods=["GET"])
def get_matchup_stats():
    """Get historical stats for a specific character matchup."""
    shayne_char = request.args.get("shayne_character")
    matt_char = request.args.get("matt_character")

    if not shayne_char or not matt_char:
        return jsonify({"error": "Both characters must be specified"}), 400

    # Optional rolling window: `recent_n` returns the head-to-head record over
    # the most recent N games of this matchup (redesign's on-deck "last 50" card).
    recent_n = None
    recent_n_raw = request.args.get("recent_n")
    if recent_n_raw is not None:
        try:
            recent_n = int(recent_n_raw)
        except (TypeError, ValueError):
            return jsonify({"error": "recent_n must be an integer"}), 400
        if recent_n <= 0:
            return jsonify({"error": "recent_n must be a positive integer"}), 400

    df = data_manager._load_data()

    # Filter for this specific matchup
    matchup_data = df[
        (df["shayne_character"] == shayne_char) & (df["matt_character"] == matt_char)
    ]

    if len(matchup_data) == 0:
        empty = {"total_games": 0, "shayne_wins": 0, "matt_wins": 0, "recent_games": []}
        if recent_n is not None:
            empty["recent_n"] = {
                "n": recent_n,
                "games": 0,
                "shayne_wins": 0,
                "matt_wins": 0,
            }
        return jsonify(empty)

    # Prepare recent games with only needed columns and handle NaN values
    recent_games_df = matchup_data.sort_values("datetime", ascending=False).head(5)
    recent_games = []
    for _, row in recent_games_df.iterrows():
        recent_games.append(
            {
                "datetime": (
                    row["datetime"].strftime("%Y-%m-%d %H:%M:%S")
                    if pd.notna(row["datetime"])
                    else None
                ),
                "winner": row["winner"] if pd.notna(row["winner"]) else None,
                "stocks_remaining": (
                    float(row["stocks_remaining"])
                    if pd.notna(row["stocks_remaining"])
                    else None
                ),
            }
        )

    stats = {
        "total_games": len(matchup_data),
        "shayne_wins": len(matchup_data[matchup_data["winner"] == "Shayne"]),
        "matt_wins": len(matchup_data[matchup_data["winner"] == "Matt"]),
        "recent_games": recent_games,
    }

    if recent_n is not None:
        window = matchup_data.sort_values("datetime", ascending=False).head(recent_n)
        stats["recent_n"] = {
            "n": recent_n,
            "games": len(window),
            "shayne_wins": len(window[window["winner"] == "Shayne"]),
            "matt_wins": len(window[window["winner"] == "Matt"]),
        }

    return jsonify(stats)


@bp.route("/api/character_win_rates", methods=["GET"])
def get_character_win_rates():
    """Get character win rates for both players."""
    try:
        win_rates = data_manager.get_character_win_rates()
        return jsonify(win_rates)
    except Exception as e:
        logger.error(f"Error getting character win rates: {str(e)}")
        return jsonify({"success": False, "message": str(e)}), 500


@bp.route("/api/session_stats")
def session_stats():
    try:
        # Check if a specific session_id is requested
        session_id = request.args.get("session_id")

        if session_id:
            # Return stats for specific session
            return jsonify(data_manager.get_session_stats(session_id))

        # Otherwise, return current session stats (backward compatible)
        # Get current date in Eastern time
        eastern = EASTERN
        now = datetime.now(eastern)
        today_start = eastern.localize(datetime(now.year, now.month, now.day))
        today_end = eastern.localize(datetime(now.year, now.month, now.day, 23, 59, 59))

        # Query games for today
        df = data_manager._load_data()

        # Convert datetime column to datetime objects in Eastern timezone
        df["datetime"] = pd.to_datetime(df["datetime"]).dt.tz_localize(
            "US/Eastern", ambiguous=True, nonexistent="shift_forward"
        )

        # Filter for today's games
        games = df[(df["datetime"] >= today_start) & (df["datetime"] <= today_end)]

        # Initialize stats
        total_games = len(games)
        shayne_wins = len(games[games["winner"] == "Shayne"])
        matt_wins = len(games[games["winner"] == "Matt"])
        shayne_characters = {}
        matt_characters = {}
        stage_stats = []

        # Calculate stats
        for _, row in games.iterrows():
            shayne_characters[row["shayne_character"]] = (
                shayne_characters.get(row["shayne_character"], 0) + 1
            )
            matt_characters[row["matt_character"]] = (
                matt_characters.get(row["matt_character"], 0) + 1
            )

        # Calculate stage stats
        stage_counts = games["stage"].value_counts()
        stage_stats = [
            {"stage": stage, "count": count} for stage, count in stage_counts.items()
        ]

        # Calculate matchup stats
        matchup_stats = []
        if len(games) > 0:
            matchup_counts = (
                games.groupby(["shayne_character", "matt_character"])
                .agg({"winner": lambda x: (x == "Shayne").sum(), "datetime": "count"})
                .reset_index()
            )
            matchup_counts.columns = [
                "shayne_character",
                "matt_character",
                "shayne_wins",
                "total_games",
            ]
            matchup_counts["matt_wins"] = (
                matchup_counts["total_games"] - matchup_counts["shayne_wins"]
            )
            matchup_stats = matchup_counts.to_dict("records")

        return jsonify(
            {
                "success": True,
                "total_games": total_games,
                "shayne_wins": shayne_wins,
                "matt_wins": matt_wins,
                "shayne_characters": shayne_characters,
                "matt_characters": matt_characters,
                "stage_stats": stage_stats,
                "matchup_stats": matchup_stats,
            }
        )

    except Exception as e:
        logger.error(f"Error in session_stats endpoint: {str(e)}")
        return jsonify({"success": False, "message": str(e)}), 500


@bp.route("/api/undo_last_game", methods=["POST"])
def undo_last_game() -> Any:
    """Remove the most recently logged match."""
    try:
        removed = data_manager.undo_last_game()
        if removed is None:
            return jsonify({"success": False, "message": "No matches to undo"}), 404
        logger.info(f"Undid last game: {removed}")
        match_id = str(removed.get("match_id") or "")
        _append_edit_log("undo", match_id, removed, None)
        match_links.forget(match_id)
        return jsonify({"success": True, "removed": removed})
    except Exception as e:
        logger.error(f"Error in undo_last_game endpoint: {str(e)}")
        return jsonify({"success": False, "message": str(e)}), 500


# All stages that can appear on a match: the 8 currently-selectable stages,
# Yoshi's Story (historical matches), and the no-stage placeholder.
VALID_STAGES = {
    "Battlefield",
    "Small Battlefield",
    "Final Destination",
    "Pokemon Stadium 2",
    "Smashville",
    "Town & City",
    "Kalos Pokemon League",
    "Yoshi's Story",
    "Hollow Bastion",
    "No Stage",
}

# Request-body field -> CSV column for match edits
MATCH_EDIT_FIELDS = {
    "shayneCharacter": "shayne_character",
    "mattCharacter": "matt_character",
    "winner": "winner",
    "stage": "stage",
    "stocksRemaining": "stocks_remaining",
}


def _validate_match_updates(
    data: dict[str, Any],
) -> tuple[dict[str, Any] | None, str | None]:
    """Validate an edit payload. Returns (column_updates, None) or (None, error)."""
    if not data:
        return None, "No fields provided"
    unknown = [k for k in data if k not in MATCH_EDIT_FIELDS]
    if unknown:
        return None, f"Unknown fields: {', '.join(unknown)}"
    roster = set(data_manager.get_character_roster())
    updates: dict[str, Any] = {}
    for key, value in data.items():
        if key in ("shayneCharacter", "mattCharacter"):
            if value not in roster:
                return None, f"Unknown character: {value}"
        elif key == "winner":
            if value not in ("Shayne", "Matt"):
                return None, "winner must be 'Shayne' or 'Matt'"
        elif key == "stage":
            # Canonicalize the editor's empty-string "no stage" to the CSV convention
            value = value or "No Stage"
            if value not in VALID_STAGES:
                return None, f"Unknown stage: {value}"
        elif key == "stocksRemaining":
            if value is not None and (
                not isinstance(value, int)
                or isinstance(value, bool)
                or not 1 <= value <= 3
            ):
                return None, "stocksRemaining must be 1-3 or null"
        updates[MATCH_EDIT_FIELDS[key]] = value
    return updates, None


# Fields every log_game payload must provide
_REQUIRED_LOG_FIELDS = (
    "shayneCharacter",
    "mattCharacter",
    "winner",
    "stage",
    "stocksRemaining",
)


def _validate_log_payload(data: Any) -> str | None:
    """Validate a log_game payload. Returns None when valid, else the error.

    Characters must be strings (checked here: the editor's roster lookup
    requires hashable values). Winner and stocks follow the same per-field
    rules as the match editor (via _validate_match_updates). Stage is checked
    separately because the editor canonicalizes '' to "No Stage" while
    log_game writes the stage verbatim, so '' is rejected here. Unknown
    extra keys are ignored.
    """
    if not isinstance(data, dict):
        return "Request body must be a JSON object"
    for field in _REQUIRED_LOG_FIELDS:
        if field not in data:
            return f"Missing required field: {field}"
    for field in ("shayneCharacter", "mattCharacter"):
        value = data[field]
        if not isinstance(value, str):
            return f"Unknown character: {value!r}"
    editable = {key: data[key] for key in _REQUIRED_LOG_FIELDS if key != "stage"}
    _, error = _validate_match_updates(editable)
    if error:
        return error
    stage = data["stage"]
    if not isinstance(stage, str) or stage not in VALID_STAGES:
        return f"Unknown stage: {stage}"
    return None


def _append_edit_log(
    action: str,
    match_id: str,
    before: dict[str, Any] | None,
    after: dict[str, Any] | None,
) -> None:
    """Audit trail for match edits/deletes: one CSV row per action.

    Editor is the Basic-auth username (empty in dev). Failures are logged,
    never raised — the edit itself has already succeeded.
    """
    try:
        auth = request.authorization
        editor = auth.username if auth and auth.username else ""
        log_path = os.path.join(DATA_DIR, "edit_log.csv")
        with data_manager._write_lock:
            new_file = not os.path.exists(log_path)
            with open(log_path, "a", newline="") as f:
                writer = csv.writer(f)
                if new_file:
                    writer.writerow(
                        ["edited_at", "editor", "action", "match_id", "before", "after"]
                    )
                writer.writerow(
                    [
                        datetime.now(EASTERN).strftime("%Y-%m-%d %H:%M:%S"),
                        editor,
                        action,
                        match_id,
                        json.dumps(before),
                        json.dumps(after),
                    ]
                )
    except Exception as e:
        logger.error(f"Error writing edit log: {str(e)}")


@bp.route("/api/matches", methods=["GET"])
def api_list_matches() -> Any:
    """Paginated match list, newest first; filterable by session_id."""
    try:
        session_id = request.args.get("session_id")
        try:
            limit = max(min(int(request.args.get("limit", 50)), 200), 1)
            offset = max(int(request.args.get("offset", 0)), 0)
        except ValueError:
            return jsonify({"error": "limit and offset must be integers"}), 400
        result = data_manager.get_matches(
            session_id=session_id, limit=limit, offset=offset
        )
        return jsonify({"success": True, **result})
    except Exception as e:
        logger.error(f"Error listing matches: {str(e)}")
        return jsonify({"success": False, "message": str(e)}), 500


@bp.route("/api/matches/<match_id>", methods=["PUT"])
def api_update_match(match_id: str) -> Any:
    """Edit a match's characters, winner, stage, or stocks."""
    try:
        updates, err = _validate_match_updates(request.json or {})
        if err:
            return jsonify({"success": False, "message": err}), 400
        result = data_manager.update_match(match_id, updates or {})
        if result is None:
            return jsonify({"success": False, "message": "Match not found"}), 404
        _append_edit_log("update", match_id, result["before"], result["after"])
        return jsonify({"success": True, "match": result["after"]})
    except Exception as e:
        logger.error(f"Error updating match {match_id}: {str(e)}")
        return jsonify({"success": False, "message": str(e)}), 500


@bp.route("/api/matches/<match_id>", methods=["DELETE"])
def api_delete_match(match_id: str) -> Any:
    """Delete a mislogged match entirely (recorded in the edit log)."""
    try:
        removed = data_manager.delete_match(match_id)
        if removed is None:
            return jsonify({"success": False, "message": "Match not found"}), 404
        _append_edit_log("delete", match_id, removed, None)
        match_links.forget(match_id)
        return jsonify({"success": True, "removed": removed})
    except Exception as e:
        logger.error(f"Error deleting match {match_id}: {str(e)}")
        return jsonify({"success": False, "message": str(e)}), 500
