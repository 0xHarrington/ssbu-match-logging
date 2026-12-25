# routes_sessions.py
import logging
from datetime import datetime

import pandas as pd
from flask import Blueprint, jsonify

from auth import canonical_player
from game_data import MIN_RATE_GAMES
from runtime import data_manager

logger = logging.getLogger("app")

bp = Blueprint("sessions", __name__)


@bp.route("/api/sessions/timeline")
def get_sessions_timeline():
    """Get timeline data showing games played per session over time."""
    try:
        sessions = data_manager.get_sessions()

        if not sessions:
            return jsonify({"success": True, "data": []})

        # Format data for timeline visualization
        timeline_data = []
        for session in sessions:
            timeline_data.append(
                {
                    "session_id": session["session_id"],
                    "date": session["start_time"].split(" ")[0],  # Extract date part
                    "datetime": session["start_time"],
                    "games": session["total_games"],
                    "shayne_wins": session["shayne_wins"],
                    "matt_wins": session["matt_wins"],
                    "duration_minutes": session["duration_minutes"],
                }
            )

        # Sort by date
        timeline_data.sort(key=lambda x: x["datetime"])

        return jsonify(
            {
                "success": True,
                "data": timeline_data,
                "total_sessions": len(timeline_data),
            }
        )

    except Exception as e:
        logger.error(f"Error in sessions timeline endpoint: {str(e)}")
        return jsonify({"success": False, "message": str(e), "data": []})


@bp.route("/api/head_to_head_stats")
def get_head_to_head_stats():
    """Get comprehensive head-to-head statistics between players."""
    try:
        df = data_manager._load_data()

        if len(df) == 0:
            return jsonify({"success": False, "message": "No data available"})

        df = df.sort_values("datetime")

        # Recent form analysis
        recent_form = {}
        for n in [10, 20, 50]:
            recent_df = df.tail(n)
            recent_form[f"last_{n}"] = {
                "shayne_wins": int(len(recent_df[recent_df["winner"] == "Shayne"])),
                "matt_wins": int(len(recent_df[recent_df["winner"] == "Matt"])),
                "total_games": len(recent_df),
            }

        # Monthly breakdown
        df["month"] = pd.to_datetime(df["datetime"]).dt.strftime("%Y-%m")
        monthly_data = []
        for month in df["month"].unique():
            month_df = df[df["month"] == month]
            monthly_data.append(
                {
                    "month": month,
                    "shayne_wins": int(len(month_df[month_df["winner"] == "Shayne"])),
                    "matt_wins": int(len(month_df[month_df["winner"] == "Matt"])),
                    "total_games": len(month_df),
                }
            )
        monthly_data.sort(key=lambda x: x["month"], reverse=True)

        # Streak analysis
        current_streak_player = None
        current_streak_length = 0
        longest_win_streaks = {
            "Shayne": {"length": 0, "date": None},
            "Matt": {"length": 0, "date": None},
        }
        longest_loss_streaks = {
            "Shayne": {"length": 0, "date": None},
            "Matt": {"length": 0, "date": None},
        }

        temp_streak = {"player": None, "length": 0, "start_date": None}

        for _idx, row in df.iterrows():
            winner = row["winner"]
            date = row["datetime"]

            # Track current streak
            if current_streak_player == winner:
                current_streak_length += 1
            else:
                current_streak_player = winner
                current_streak_length = 1

            # Track temp streak for longest calculations
            if temp_streak["player"] == winner:
                temp_streak["length"] += 1
            else:
                # Save previous streak if it was a record
                if temp_streak["player"] and temp_streak["length"] > 0:
                    prev_player = temp_streak["player"]
                    if (
                        temp_streak["length"]
                        > longest_win_streaks[prev_player]["length"]
                    ):
                        longest_win_streaks[prev_player] = {
                            "length": temp_streak["length"],
                            "date": str(temp_streak["start_date"]),
                        }

                temp_streak = {"player": winner, "length": 1, "start_date": date}

        # Check final streak
        if (
            temp_streak["player"]
            and temp_streak["length"]
            > longest_win_streaks[temp_streak["player"]]["length"]
        ):
            longest_win_streaks[temp_streak["player"]] = {
                "length": temp_streak["length"],
                "date": str(temp_streak["start_date"]),
            }

        # Calculate longest loss streaks (inverse of win streaks)
        loser_streaks = {"Shayne": [], "Matt": []}
        current_loser = None
        current_loss_streak = 0
        loss_start_date = None

        for _idx, row in df.iterrows():
            winner = row["winner"]
            loser = "Matt" if winner == "Shayne" else "Shayne"
            date = row["datetime"]

            if current_loser == loser:
                current_loss_streak += 1
            else:
                if current_loser and current_loss_streak > 0:
                    loser_streaks[current_loser].append(
                        {"length": current_loss_streak, "date": loss_start_date}
                    )
                current_loser = loser
                current_loss_streak = 1
                loss_start_date = date

        # Add final loss streak
        if current_loser and current_loss_streak > 0:
            loser_streaks[current_loser].append(
                {"length": current_loss_streak, "date": loss_start_date}
            )

        for player in ["Shayne", "Matt"]:
            if loser_streaks[player]:
                longest = max(loser_streaks[player], key=lambda x: x["length"])
                longest_loss_streaks[player] = {
                    "length": longest["length"],
                    "date": str(longest["date"]),
                }

        # Average stock differential when winning
        avg_stock_diff = {}
        for player in ["Shayne", "Matt"]:
            player_wins = df[df["winner"] == player]
            if len(player_wins) > 0:
                avg_stocks = player_wins["stocks_remaining"].mean()
                avg_stock_diff[player.lower()] = (
                    round(float(avg_stocks), 2) if not pd.isna(avg_stocks) else 0
                )
            else:
                avg_stock_diff[player.lower()] = 0

        return jsonify(
            {
                "success": True,
                "recent_form": recent_form,
                "monthly_breakdown": monthly_data[:12],  # Last 12 months
                "streaks": {
                    "current_streak": {
                        "player": current_streak_player,
                        "length": current_streak_length,
                    },
                    "longest_win_streaks": longest_win_streaks,
                    "longest_loss_streaks": longest_loss_streaks,
                },
                "avg_stock_differential": avg_stock_diff,
            }
        )

    except Exception as e:
        logger.error(f"Error in head_to_head_stats endpoint: {str(e)}")
        return jsonify({"success": False, "message": str(e)}), 500


@bp.route("/api/advanced_metrics")
def get_advanced_metrics():
    """Get advanced performance metrics."""
    try:
        df = data_manager._load_data()

        if len(df) == 0:
            return jsonify({"success": False, "message": "No data available"})

        df = df.sort_values("datetime")
        total_games = len(df)

        # Two-stock wins (solid victories)
        two_stock_wins = {}
        for player in ["Shayne", "Matt"]:
            player_wins = df[df["winner"] == player]
            two_stock_count = len(player_wins[player_wins["stocks_remaining"] == 2])
            total_wins = len(player_wins)

            two_stock_wins[player.lower()] = {
                "two_stock_wins": two_stock_count,
                "total_wins": total_wins,
                "two_stock_rate": (
                    round((two_stock_count / total_wins * 100), 1)
                    if total_wins > 0
                    else 0
                ),
                "of_all_games": (
                    round((two_stock_count / total_games * 100), 1)
                    if total_games > 0
                    else 0
                ),
            }

        # Dominance factor (3-stock wins)
        dominance_factor = {}
        for player in ["Shayne", "Matt"]:
            player_wins = df[df["winner"] == player]
            three_stock_wins = len(player_wins[player_wins["stocks_remaining"] == 3])
            total_wins = len(player_wins)

            dominance_factor[player.lower()] = {
                "three_stock_wins": three_stock_wins,
                "total_wins": total_wins,
                "dominance_rate": (
                    round((three_stock_wins / total_wins * 100), 1)
                    if total_wins > 0
                    else 0
                ),
                "of_all_games": (
                    round((three_stock_wins / total_games * 100), 1)
                    if total_games > 0
                    else 0
                ),
            }

        # Consistency score (std dev of stocks remaining)
        consistency_score = {}
        for player in ["Shayne", "Matt"]:
            player_wins = df[df["winner"] == player]
            if len(player_wins) > 0:
                std_dev = player_wins["stocks_remaining"].std()
                consistency_score[player.lower()] = (
                    round(float(std_dev), 2) if not pd.isna(std_dev) else 0
                )
            else:
                consistency_score[player.lower()] = 0

        # Momentum analysis (win after win vs win after loss)
        momentum_analysis = {}
        for player in ["Shayne", "Matt"]:
            wins_after_win = 0
            games_after_win = 0
            wins_after_loss = 0
            games_after_loss = 0

            prev_winner = None
            for _idx, row in df.iterrows():
                current_winner = row["winner"]

                if prev_winner is not None:
                    if prev_winner == player:
                        games_after_win += 1
                        if current_winner == player:
                            wins_after_win += 1
                    else:
                        games_after_loss += 1
                        if current_winner == player:
                            wins_after_loss += 1

                prev_winner = current_winner

            momentum_analysis[player.lower()] = {
                "win_after_win": (
                    round((wins_after_win / games_after_win * 100), 1)
                    if games_after_win > 0
                    else 0
                ),
                "win_after_loss": (
                    round((wins_after_loss / games_after_loss * 100), 1)
                    if games_after_loss > 0
                    else 0
                ),
            }

        # Close game record (1 stock differential)
        close_game_record = {}
        for player in ["Shayne", "Matt"]:
            player_wins = df[df["winner"] == player]
            close_wins = len(player_wins[player_wins["stocks_remaining"] == 1])
            total_wins = len(player_wins)

            close_game_record[player.lower()] = {
                "wins": close_wins,
                "total_wins": total_wins,
                "win_rate": (
                    round((close_wins / total_wins * 100), 1) if total_wins > 0 else 0
                ),
                "of_all_games": (
                    round((close_wins / total_games * 100), 1) if total_games > 0 else 0
                ),
            }

        return jsonify(
            {
                "success": True,
                "two_stock_wins": two_stock_wins,
                "dominance_factor": dominance_factor,
                "consistency_score": consistency_score,
                "momentum_analysis": momentum_analysis,
                "close_game_record": close_game_record,
            }
        )

    except Exception as e:
        logger.error(f"Error in advanced_metrics endpoint: {str(e)}")
        return jsonify({"success": False, "message": str(e)}), 500


@bp.route("/api/matchup_matrix")
def get_matchup_matrix():
    """Get character matchup matrix with win rates."""
    try:
        df = data_manager._load_data()

        if len(df) == 0:
            return jsonify({"success": False, "message": "No data available"})

        # Build matchup matrix
        matchup_matrix = {}
        matchup_list = []

        for _, row in df.iterrows():
            shayne_char = row["shayne_character"]
            matt_char = row["matt_character"]
            winner = row["winner"]

            matchup_key = f"{shayne_char}_vs_{matt_char}"

            if matchup_key not in matchup_matrix:
                matchup_matrix[matchup_key] = {
                    "shayne_character": shayne_char,
                    "matt_character": matt_char,
                    "total_games": 0,
                    "shayne_wins": 0,
                    "matt_wins": 0,
                }

            matchup_matrix[matchup_key]["total_games"] += 1
            if winner == "Shayne":
                matchup_matrix[matchup_key]["shayne_wins"] += 1
            else:
                matchup_matrix[matchup_key]["matt_wins"] += 1

        # Calculate win rates and create list
        for _key, data in matchup_matrix.items():
            data["shayne_win_rate"] = round(
                (data["shayne_wins"] / data["total_games"] * 100), 1
            )
            data["matt_win_rate"] = round(
                (data["matt_wins"] / data["total_games"] * 100), 1
            )
            matchup_list.append(data)

        # Sort by total games
        matchup_list.sort(key=lambda x: x["total_games"], reverse=True)

        # Get best/worst matchups for each player
        qualified_matchups = [
            m for m in matchup_list if m["total_games"] >= MIN_RATE_GAMES
        ]

        best_matchups_shayne = sorted(
            qualified_matchups, key=lambda x: x["shayne_win_rate"], reverse=True
        )[:10]
        worst_matchups_shayne = sorted(
            qualified_matchups, key=lambda x: x["shayne_win_rate"]
        )[:10]
        best_matchups_matt = sorted(
            qualified_matchups, key=lambda x: x["matt_win_rate"], reverse=True
        )[:10]
        worst_matchups_matt = sorted(
            qualified_matchups, key=lambda x: x["matt_win_rate"]
        )[:10]

        return jsonify(
            {
                "success": True,
                "matrix": matchup_matrix,
                "top_matchups": matchup_list[:20],  # Top 20 most played
                "best_matchups": {
                    "shayne": best_matchups_shayne,
                    "matt": best_matchups_matt,
                },
                "worst_matchups": {
                    "shayne": worst_matchups_shayne,
                    "matt": worst_matchups_matt,
                },
            }
        )

    except Exception as e:
        logger.error(f"Error in matchup_matrix endpoint: {str(e)}")
        return jsonify({"success": False, "message": str(e)}), 500


@bp.route("/api/sessions")
def get_sessions_list():
    """Get list of all sessions with summary data."""
    try:
        sessions = data_manager.get_sessions()
        return jsonify({"success": True, "sessions": sessions})
    except Exception as e:
        logger.error(f"Error in sessions endpoint: {str(e)}")
        return jsonify({"success": False, "message": str(e)}), 500


@bp.route("/api/sessions/<session_id>")
def get_session_detail(session_id):
    """Get detailed stats for a specific session."""
    try:
        stats = data_manager.get_session_stats(session_id)
        return jsonify(stats)
    except Exception as e:
        logger.error(f"Error in session detail endpoint: {str(e)}")
        return jsonify({"success": False, "message": str(e)}), 500


@bp.route("/api/sessions/current")
def get_current_session():
    """Get the current active session information."""
    try:
        df = data_manager._load_data()

        if len(df) == 0:
            return jsonify(
                {
                    "success": True,
                    "session_id": None,
                    "start_time": None,
                    "game_count": 0,
                    "is_active": False,
                }
            )

        # Get the most recent game
        df = df.sort_values("timestamp", ascending=False)
        last_game = df.iloc[0]
        last_timestamp = float(last_game["timestamp"])

        # Check if session is still active (less than 4 hours since last game)
        now = datetime.now().timestamp()
        time_gap_hours = (now - last_timestamp) / 3600
        is_active = time_gap_hours < data_manager.session_gap_hours

        # Get or create session ID
        session_id = data_manager._get_or_create_session_id(last_timestamp)

        # Count games in current session
        df = data_manager._assign_missing_session_ids(df)
        session_games = df[df["session_id"] == session_id]

        start_time = (
            session_games.iloc[0]["datetime"] if len(session_games) > 0 else None
        )

        return jsonify(
            {
                "success": True,
                "session_id": session_id,
                "start_time": (
                    start_time.strftime("%Y-%m-%d %H:%M:%S") if start_time else None
                ),
                "game_count": len(session_games),
                "is_active": is_active,
            }
        )

    except Exception as e:
        logger.error(f"Error in current session endpoint: {str(e)}")
        return jsonify({"success": False, "message": str(e)}), 500


@bp.route("/api/users/<username>/tearsheet")
def get_user_tearsheet(username):
    """Get comprehensive tearsheet data for a specific player."""
    try:
        canonical = canonical_player(username)
        if canonical is None:
            return (
                jsonify({"success": False, "message": f"Unknown player: {username}"}),
                404,
            )
        username = canonical

        df = data_manager._load_data()

        if len(df) == 0:
            return jsonify({"success": False, "message": "No data available"})

        df["datetime"] = pd.to_datetime(df["datetime"])
        df = df.sort_values("datetime")

        # Basic stats
        total_games = len(df)
        user_wins = len(df[df["winner"] == username])
        overall_win_rate = (user_wins / total_games) * 100 if total_games > 0 else 0

        # Opponent info
        opponent = "Matt" if username == "Shayne" else "Shayne"
        opponent_wins = total_games - user_wins

        # Average stocks remaining when winning
        avg_stocks = df[df["winner"] == username]["stocks_remaining"].mean()
        avg_stocks = float(avg_stocks) if not pd.isna(avg_stocks) else 0

        # Calculate streaks
        current_streak = 0
        max_win_streak = 0
        current_streak_type = None
        temp_win_streak = 0

        for winner in df["winner"]:
            if winner == username:
                if current_streak_type == "win" or current_streak_type is None:
                    current_streak += 1
                    temp_win_streak += 1
                    current_streak_type = "win"
                else:
                    current_streak = 1
                    temp_win_streak = 1
                    current_streak_type = "win"
                max_win_streak = max(max_win_streak, temp_win_streak)
            else:
                if current_streak_type == "loss" or current_streak_type is None:
                    current_streak += 1
                    current_streak_type = "loss"
                else:
                    current_streak = 1
                    current_streak_type = "loss"
                temp_win_streak = 0

        # Recent form (last 100 games)
        last_100 = df.tail(100)
        last_100_wins = len(last_100[last_100["winner"] == username])
        last_100_rate = (
            (last_100_wins / len(last_100) * 100) if len(last_100) > 0 else 0
        )

        # Dominance stats
        user_char_col = f"{username.lower()}_character"
        three_stock_wins = len(
            df[(df["winner"] == username) & (df["stocks_remaining"] == 3)]
        )
        two_stock_wins = len(
            df[(df["winner"] == username) & (df["stocks_remaining"] == 2)]
        )
        two_stock_rate = (two_stock_wins / user_wins * 100) if user_wins > 0 else 0

        # Top characters
        if user_char_col in df.columns:
            char_games = df.groupby(user_char_col).size()
            char_wins = df[df["winner"] == username].groupby(user_char_col).size()

            character_usage = []
            for char in char_games.index:
                games = int(char_games[char])
                if games < MIN_RATE_GAMES:
                    continue
                wins = int(char_wins.get(char, 0))
                win_rate = (wins / games) * 100

                character_usage.append(
                    {
                        "character": char,
                        "games": games,
                        "wins": wins,
                        "win_rate": round(win_rate, 1),
                    }
                )

            # Sort by games played
            character_usage.sort(key=lambda x: (-x["games"], -x["win_rate"]))
        else:
            character_usage = []

        # Stage performance
        stage_games = df[df["stage"] != "No Stage"].groupby("stage").size()
        stage_wins = (
            df[(df["winner"] == username) & (df["stage"] != "No Stage")]
            .groupby("stage")
            .size()
        )

        stage_stats = []
        for stage in stage_games.index:
            games = int(stage_games[stage])
            if games < MIN_RATE_GAMES:
                continue
            wins = int(stage_wins.get(stage, 0))
            win_rate = (wins / games) * 100

            stage_stats.append(
                {
                    "stage": stage,
                    "games": games,
                    "wins": wins,
                    "win_rate": round(win_rate, 1),
                }
            )

        # Sort by games played
        stage_stats.sort(key=lambda x: (-x["games"], -x["win_rate"]))

        # Best and worst matchups (opponent characters)
        opponent_char_col = (
            "matt_character" if username == "Shayne" else "shayne_character"
        )
        opp_char_games = df.groupby(opponent_char_col).size()
        opp_char_wins = df[df["winner"] == username].groupby(opponent_char_col).size()

        matchup_stats = []
        for char in opp_char_games.index:
            games = int(opp_char_games[char])
            wins = int(opp_char_wins.get(char, 0))
            losses = games - wins
            win_rate = (wins / games) * 100 if games > 0 else 0

            if games >= MIN_RATE_GAMES:
                matchup_stats.append(
                    {
                        "opponent_character": char,
                        "games": games,
                        "wins": wins,
                        "losses": losses,
                        "win_rate": round(win_rate, 1),
                    }
                )

        # Sort by win rate for best/worst
        matchup_stats.sort(key=lambda x: -x["win_rate"])
        best_matchups = matchup_stats[:5]
        worst_matchups = sorted(matchup_stats, key=lambda x: x["win_rate"])[:5]

        return jsonify(
            {
                "success": True,
                "username": username,
                "opponent": opponent,
                "overall_stats": {
                    "total_games": total_games,
                    "wins": user_wins,
                    "losses": opponent_wins,
                    "win_rate": round(overall_win_rate, 1),
                    "avg_stocks_when_winning": round(avg_stocks, 2),
                },
                "streaks": {
                    "current_streak": {
                        "count": current_streak,
                        "type": current_streak_type,
                    },
                    "max_win_streak": max_win_streak,
                },
                "recent_form": {
                    "last_100": {
                        "wins": last_100_wins,
                        "games": len(last_100),
                        "win_rate": round(last_100_rate, 1),
                    }
                },
                "dominance": {
                    "three_stock_wins": three_stock_wins,
                    "two_stock_wins": two_stock_wins,
                    "two_stock_rate": round(two_stock_rate, 1),
                },
                "character_usage": character_usage[:10],  # Top 10 characters
                "stage_stats": stage_stats[:9],  # Top 9 stages
                "best_matchups": best_matchups,
                "worst_matchups": worst_matchups,
            }
        )

    except Exception as e:
        logger.error(f"Error in user tearsheet endpoint: {str(e)}")
        return jsonify({"success": False, "message": str(e)}), 500
