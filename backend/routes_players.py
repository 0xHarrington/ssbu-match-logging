# routes_players.py
import logging

import pandas as pd
from flask import Blueprint, jsonify, request

from auth import canonical_player
from game_data import MIN_RATE_GAMES
from runtime import data_manager

logger = logging.getLogger("app")

bp = Blueprint("players", __name__)


@bp.route("/api/characters")
def get_characters():
    """Get character list with usage data."""
    try:
        characters = data_manager.get_characters()
        return jsonify(characters)
    except Exception as e:
        logger.error(f"Error in characters endpoint: {str(e)}")
        return jsonify({"success": False, "message": str(e)}), 500


@bp.route("/api/characters/<character>/stats")
def get_character_stats(character):
    """Get comprehensive statistics for a specific character across all players."""
    try:
        df = data_manager._load_data()

        if len(df) == 0:
            return jsonify({"success": False, "message": "No data available"})

        # Filter games where this character was played by either player
        character_games = df[
            (df["shayne_character"] == character) | (df["matt_character"] == character)
        ]

        if len(character_games) == 0:
            return jsonify(
                {
                    "success": True,
                    "character": character,
                    "total_games": 0,
                    "global_win_rate": 0,
                    "shayne_stats": {"games": 0, "wins": 0, "win_rate": 0},
                    "matt_stats": {"games": 0, "wins": 0, "win_rate": 0},
                    "best_matchups": [],
                    "worst_matchups": [],
                    "stage_performance": [],
                    "recent_performance": [],
                }
            )

        total_games = len(character_games)

        # Global win rate (when this character is played, how often do they win)
        wins_with_character = len(
            character_games[
                (
                    (character_games["shayne_character"] == character)
                    & (character_games["winner"] == "Shayne")
                )
                | (
                    (character_games["matt_character"] == character)
                    & (character_games["winner"] == "Matt")
                )
            ]
        )
        global_win_rate = (
            (wins_with_character / total_games * 100) if total_games > 0 else 0
        )

        # Per-player stats
        shayne_games = character_games[character_games["shayne_character"] == character]
        shayne_wins = len(shayne_games[shayne_games["winner"] == "Shayne"])
        shayne_stats = {
            "games": len(shayne_games),
            "wins": shayne_wins,
            "win_rate": (
                (shayne_wins / len(shayne_games) * 100) if len(shayne_games) > 0 else 0
            ),
        }

        matt_games = character_games[character_games["matt_character"] == character]
        matt_wins = len(matt_games[matt_games["winner"] == "Matt"])
        matt_stats = {
            "games": len(matt_games),
            "wins": matt_wins,
            "win_rate": (
                (matt_wins / len(matt_games) * 100) if len(matt_games) > 0 else 0
            ),
        }

        # Matchup analysis
        def get_matchup_stats(is_shayne_char=True):
            if is_shayne_char:
                games = shayne_games
                char_col = "matt_character"
                win_condition = games["winner"] == "Shayne"
            else:
                games = matt_games
                char_col = "shayne_character"
                win_condition = games["winner"] == "Matt"

            matchups = []
            for opponent in games[char_col].unique():
                opponent_games = games[games[char_col] == opponent]
                wins = len(opponent_games[win_condition])
                total = len(opponent_games)
                if total >= 3:  # Minimum 3 games for statistical relevance
                    matchups.append(
                        {
                            "opponent": opponent,
                            "games": total,
                            "wins": wins,
                            "losses": total - wins,
                            "win_rate": (wins / total * 100) if total > 0 else 0,
                        }
                    )
            return sorted(matchups, key=lambda x: x["win_rate"], reverse=True)

        shayne_matchups = get_matchup_stats(True)
        matt_matchups = get_matchup_stats(False)

        # Combine and get best/worst overall matchups
        all_matchups = {}
        for matchup in shayne_matchups + matt_matchups:
            opp = matchup["opponent"]
            if opp in all_matchups:
                all_matchups[opp]["games"] += matchup["games"]
                all_matchups[opp]["wins"] += matchup["wins"]
                all_matchups[opp]["losses"] += matchup["losses"]
            else:
                all_matchups[opp] = matchup.copy()

        # Recalculate win rates for combined matchups
        for opp in all_matchups:
            total = all_matchups[opp]["games"]
            wins = all_matchups[opp]["wins"]
            all_matchups[opp]["win_rate"] = (wins / total * 100) if total > 0 else 0

        # The mirror is left out: it counts both sides, so it is always 50%.
        ranked_matchups = sorted(
            (
                m
                for opp, m in all_matchups.items()
                if m["games"] >= MIN_RATE_GAMES and opp != character
            ),
            key=lambda x: x["win_rate"],
            reverse=True,
        )
        best_matchups = [m for m in ranked_matchups if m["win_rate"] >= 50][:5]
        worst_matchups = [m for m in reversed(ranked_matchups) if m["win_rate"] < 50][
            :5
        ]

        # Stage performance
        stage_performance = []
        for stage in character_games["stage"].unique():
            stage_games = character_games[character_games["stage"] == stage]
            stage_wins = len(
                stage_games[
                    (
                        (stage_games["shayne_character"] == character)
                        & (stage_games["winner"] == "Shayne")
                    )
                    | (
                        (stage_games["matt_character"] == character)
                        & (stage_games["winner"] == "Matt")
                    )
                ]
            )
            total = len(stage_games)
            if total >= MIN_RATE_GAMES:
                stage_performance.append(
                    {
                        "stage": stage,
                        "games": total,
                        "wins": stage_wins,
                        "win_rate": (stage_wins / total * 100) if total > 0 else 0,
                    }
                )

        stage_performance = sorted(
            stage_performance, key=lambda x: x["win_rate"], reverse=True
        )

        # Recent performance (last MIN_RATE_GAMES games with this character)
        recent_games = character_games.sort_values("timestamp", ascending=False).head(
            MIN_RATE_GAMES
        )
        recent_wins = len(
            recent_games[
                (
                    (recent_games["shayne_character"] == character)
                    & (recent_games["winner"] == "Shayne")
                )
                | (
                    (recent_games["matt_character"] == character)
                    & (recent_games["winner"] == "Matt")
                )
            ]
        )
        recent_performance = {
            "games": len(recent_games),
            "wins": recent_wins,
            "win_rate": (
                (recent_wins / len(recent_games) * 100) if len(recent_games) > 0 else 0
            ),
        }

        return jsonify(
            {
                "success": True,
                "character": character,
                "total_games": total_games,
                "global_win_rate": round(global_win_rate, 1),
                "shayne_stats": {
                    "games": shayne_stats["games"],
                    "wins": shayne_stats["wins"],
                    "win_rate": round(shayne_stats["win_rate"], 1),
                },
                "matt_stats": {
                    "games": matt_stats["games"],
                    "wins": matt_stats["wins"],
                    "win_rate": round(matt_stats["win_rate"], 1),
                },
                "best_matchups": best_matchups,
                "worst_matchups": worst_matchups,
                "stage_performance": stage_performance,
                "recent_performance": recent_performance,
                "shayne_matchups": shayne_matchups,
                "matt_matchups": matt_matchups,
            }
        )

    except Exception as e:
        logger.error(f"Error in character stats endpoint: {str(e)}")
        return jsonify({"success": False, "message": str(e)}), 500


@bp.route("/api/characters/overview")
def get_all_characters_stats():
    """Get basic stats for all characters to create a tier list / overview."""
    try:
        df = data_manager._load_data()

        if len(df) == 0:
            return jsonify({"success": False, "message": "No data available"})

        characters_data = {}

        # Get all unique characters (data is already cleaned in _load_data)
        all_characters = set(df["shayne_character"].unique()) | set(
            df["matt_character"].unique()
        )

        for character in all_characters:
            character_games = df[
                (df["shayne_character"] == character)
                | (df["matt_character"] == character)
            ]

            total_games = len(character_games)
            wins = len(
                character_games[
                    (
                        (character_games["shayne_character"] == character)
                        & (character_games["winner"] == "Shayne")
                    )
                    | (
                        (character_games["matt_character"] == character)
                        & (character_games["winner"] == "Matt")
                    )
                ]
            )

            # Usage frequency
            shayne_usage = len(df[df["shayne_character"] == character])
            matt_usage = len(df[df["matt_character"] == character])
            total_usage = shayne_usage + matt_usage

            characters_data[character] = {
                "total_games": total_games,
                "total_usage": total_usage,
                "wins": wins,
                "win_rate": round(
                    (wins / total_games * 100) if total_games > 0 else 0, 1
                ),
                "usage_rate": round(
                    (total_usage / len(df) * 100) if len(df) > 0 else 0, 1
                ),
                "shayne_usage": shayne_usage,
                "matt_usage": matt_usage,
            }

        # Sort by usage rate (always a float — the len(df) == 0 case returns
        # early above, so `usage_rate` here is never None).
        sorted_characters = sorted(
            characters_data.items(),
            key=lambda item: item[1]["usage_rate"],
            reverse=True,
        )

        return jsonify(
            {
                "success": True,
                "characters": dict(sorted_characters),
                "total_matches": len(df),
            }
        )

    except Exception as e:
        logger.error(f"Error in all characters stats endpoint: {str(e)}")
        return jsonify({"success": False, "message": str(e)}), 500


@bp.route("/api/users/<username>/stats")
def get_user_stats(username):
    try:
        canonical = canonical_player(username)
        if canonical is None:
            return (
                jsonify({"success": False, "message": f"Unknown player: {username}"}),
                404,
            )
        username = canonical

        # Read the CSV file
        df = data_manager._load_data()

        # Calculate total games and wins for the user
        total_games = len(df)
        user_wins = len(df[df["winner"] == username])
        overall_win_rate = (user_wins / total_games) * 100 if total_games > 0 else 0

        # Calculate average stocks remaining when winning
        avg_stocks = df[df["winner"] == username]["stocks_remaining"].mean()

        # Calculate win streak
        df = df.sort_values("datetime")
        current_streak = 0
        max_streak = 0
        current_streak_type = None  # 'win' or 'loss'
        max_streak_type = None

        for winner in df["winner"]:
            if winner == username:
                if current_streak_type == "win" or current_streak_type is None:
                    current_streak += 1
                    current_streak_type = "win"
                else:
                    current_streak = 1
                    current_streak_type = "win"
            else:
                if current_streak_type == "loss" or current_streak_type is None:
                    current_streak += 1
                    current_streak_type = "loss"
                else:
                    current_streak = 1
                    current_streak_type = "loss"

            if current_streak > max_streak:
                max_streak = current_streak
                max_streak_type = current_streak_type

        # Calculate recent performance (last MIN_RATE_GAMES games)
        recent_games = df.tail(MIN_RATE_GAMES)
        recent_wins = len(recent_games[recent_games["winner"] == username])
        recent_win_rate = (
            (recent_wins / len(recent_games)) * 100 if len(recent_games) > 0 else 0
        )

        # Calculate character stats
        user_char_col = f"{username.lower()}_character"
        character_stats = []

        if user_char_col in df.columns:
            char_games = df.groupby(user_char_col).size()
            char_wins = df[df["winner"] == username].groupby(user_char_col).size()

            for char in char_games.index:
                games = char_games[char]
                wins = char_wins.get(char, 0)
                win_rate = (wins / games) * 100 if games > 0 else 0

                if games >= MIN_RATE_GAMES:
                    character_stats.append(
                        {
                            "character": char,
                            "winRate": win_rate,
                            "totalGames": int(games),
                        }
                    )

            # Sort by number of games, then win rate
            character_stats.sort(key=lambda x: (-x["totalGames"], -x["winRate"]))

        # Calculate stage stats
        stage_stats = []
        stage_games = df[df["stage"] != "No Stage"].groupby("stage").size()
        stage_wins = (
            df[(df["winner"] == username) & (df["stage"] != "No Stage")]
            .groupby("stage")
            .size()
        )

        for stage in stage_games.index:
            games = stage_games[stage]
            wins = stage_wins.get(stage, 0)
            losses = games - wins
            win_rate = (wins / games) * 100 if games > 0 else 0

            if games >= MIN_RATE_GAMES:
                stage_stats.append(
                    {
                        "stage": stage,
                        "winRate": win_rate,
                        "totalGames": int(games),
                        "wins": int(wins),
                        "losses": int(losses),
                    }
                )

        # Sort by number of games, then win rate
        stage_stats.sort(key=lambda x: (-x["totalGames"], -x["winRate"]))

        # Calculate most frequent opponent character matchups
        opponent_char_col = (
            "matt_character" if username.lower() == "shayne" else "shayne_character"
        )
        opponent_chars = (
            df.groupby(opponent_char_col).size().sort_values(ascending=False)
        )
        most_faced_chars = [
            {
                "character": char,
                "games": int(count),
                "wins": int(
                    len(
                        df[(df[opponent_char_col] == char) & (df["winner"] == username)]
                    )
                ),
            }
            for char, count in opponent_chars.head(5).items()
        ]

        return jsonify(
            {
                "overallWinRate": overall_win_rate,
                "totalGames": total_games,
                "avgStocksWhenWinning": (
                    float(avg_stocks) if not pd.isna(avg_stocks) else 0
                ),
                "currentStreak": {
                    "count": int(current_streak),
                    "type": current_streak_type,
                },
                "maxStreak": {"count": int(max_streak), "type": max_streak_type},
                "recentPerformance": {
                    "games": len(recent_games),
                    "winRate": recent_win_rate,
                },
                "characterStats": character_stats,
                "stageStats": stage_stats,
                "mostFacedCharacters": most_faced_chars,
            }
        )
    except Exception as e:
        logger.error(f"Error in user stats endpoint: {str(e)}")
        return jsonify({"success": False, "message": str(e)}), 500


@bp.route("/api/users/<username>/win-rate-timeline")
def get_user_win_rate_timeline(username):
    """Get win rate timeline data for a user showing trailing 50-game
    average over last 100 games."""
    try:
        canonical = canonical_player(username)
        if canonical is None:
            return (
                jsonify({"success": False, "message": f"Unknown player: {username}"}),
                404,
            )
        result = data_manager.get_user_win_rate_timeline(canonical)
        return jsonify(result)
    except Exception as e:
        logger.error(f"Error in win rate timeline endpoint: {str(e)}")
        return jsonify({"success": False, "message": str(e), "data": []})


@bp.route("/api/users/<username>/heatmap")
def get_user_heatmap(username):
    """Get heatmap data for a user showing performance by day and hour.
    Optionally filter by character."""
    try:
        character = request.args.get("character", None)
        canonical = canonical_player(username)
        if canonical is None:
            return (
                jsonify({"success": False, "message": f"Unknown player: {username}"}),
                404,
            )
        result = data_manager.get_user_heatmap_data(canonical, character)
        return jsonify(result)
    except Exception as e:
        logger.error(f"Error in heatmap endpoint: {str(e)}")
        return jsonify({"success": False, "message": str(e), "data": []})


@bp.route("/api/characters/<character>/heatmap")
def get_character_heatmap(character):
    """Get heatmap data for a character showing performance by day and
    hour across all players."""
    try:
        # Get heatmap data for both players and combine
        shayne_result = data_manager.get_user_heatmap_data("Shayne", character)
        matt_result = data_manager.get_user_heatmap_data("Matt", character)

        # Combine the data
        combined_data = []
        if shayne_result.get("success") and matt_result.get("success"):
            shayne_data = {(d["day"], d["hour"]): d for d in shayne_result["data"]}
            matt_data = {(d["day"], d["hour"]): d for d in matt_result["data"]}

            for day in range(7):
                for hour in range(24):
                    key = (day, hour)
                    shayne_slot = shayne_data.get(key, {"win_rate": 0, "game_count": 0})
                    matt_slot = matt_data.get(key, {"win_rate": 0, "game_count": 0})

                    total_games = shayne_slot["game_count"] + matt_slot["game_count"]
                    if total_games > 0:
                        # Calculate combined win rate
                        shayne_wins = (shayne_slot["win_rate"] / 100) * shayne_slot[
                            "game_count"
                        ]
                        matt_wins = (matt_slot["win_rate"] / 100) * matt_slot[
                            "game_count"
                        ]
                        combined_win_rate = (
                            (shayne_wins + matt_wins) / total_games
                        ) * 100
                    else:
                        combined_win_rate = 0

                    combined_data.append(
                        {
                            "hour": hour,
                            "day": day,
                            "win_rate": round(combined_win_rate, 1),
                            "game_count": total_games,
                        }
                    )

            return jsonify(
                {
                    "success": True,
                    "data": combined_data,
                    "total_games": shayne_result.get("total_games", 0)
                    + matt_result.get("total_games", 0),
                    "character": character,
                }
            )
        else:
            return jsonify(
                {"success": False, "message": "No data available", "data": []}
            )

    except Exception as e:
        logger.error(f"Error in character heatmap endpoint: {str(e)}")
        return jsonify({"success": False, "message": str(e), "data": []})


@bp.route("/api/characters/<character>/timeline")
def get_character_timeline(character):
    """Get timeline data showing games played per session for a specific character."""
    try:
        df = data_manager._load_data()

        if len(df) == 0:
            return jsonify(
                {"success": False, "message": "No data available", "data": []}
            )

        # Assign session IDs
        df = data_manager._assign_missing_session_ids(df)

        # Filter for games where this character was played
        character_games = df[
            (df["shayne_character"] == character) | (df["matt_character"] == character)
        ]

        if len(character_games) == 0:
            return jsonify({"success": True, "data": [], "character": character})

        # Group by session and count games
        session_data = []
        for session_id in character_games["session_id"].unique():
            session_games = character_games[character_games["session_id"] == session_id]

            # Get session start time
            start_time = session_games["datetime"].min()

            session_data.append(
                {
                    "session_id": session_id,
                    "date": start_time.strftime("%Y-%m-%d"),
                    "datetime": start_time.strftime("%Y-%m-%d %H:%M:%S"),
                    "games": len(session_games),
                }
            )

        # Sort by date
        session_data.sort(key=lambda x: x["datetime"])

        return jsonify(
            {
                "success": True,
                "data": session_data,
                "character": character,
                "total_sessions": len(session_data),
                "total_games": len(character_games),
            }
        )

    except Exception as e:
        logger.error(f"Error in character timeline endpoint: {str(e)}")
        return jsonify({"success": False, "message": str(e), "data": []})
