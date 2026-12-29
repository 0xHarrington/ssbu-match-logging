# game_data.py
import glob
import json
import logging
import os
import shutil
import threading
import uuid
from datetime import datetime
from typing import Any

import pandas as pd
import pytz

from storage import _atomic_write_csv

# A fighter, stage or matchup needs this many games before the site gives it a
# win rate or ranks it by one. Matches MIN_GAMES in frontend/src/charts/minGames.ts.
MIN_RATE_GAMES = 25

logger = logging.getLogger("app")


# Session IDs and other Eastern-local timestamps are always generated from
# this fixed zone, independent of the host/container's process timezone
# (the Fly container runs UTC; dev machines are typically already ET).
EASTERN = pytz.timezone("US/Eastern")


class GameDataManager:
    """Manages game data storage and retrieval using pandas."""

    def __init__(self, csv_path: str):
        self.csv_path = csv_path
        self.characters_path = "characters.json"
        self.columns = [
            "datetime",
            "shayne_character",
            "matt_character",
            "winner",
            "stocks_remaining",
            "stage",
            "timestamp",  # Unix timestamp for easier time-based operations
            "session_id",  # Session identifier
            "match_id",  # Stable per-match identifier (uuid4 hex prefix)
        ]
        self.session_gap_hours = 4  # Hours of inactivity before starting new session
        # Serializes CSV read-modify-write cycles; pandas to_csv is not atomic
        self._write_lock = threading.Lock()
        self._ensure_csv_exists()
        self._ensure_characters_file_exists()
        self._create_session_backup()
        self._backfill_match_ids_and_timestamps()
        self._backfill_session_ids()

    def _ensure_csv_exists(self) -> None:
        """Create CSV file with headers if it doesn't exist."""
        if not os.path.exists(self.csv_path):
            logger.info(f"Creating new CSV file at {self.csv_path}")
            _atomic_write_csv(pd.DataFrame(columns=self.columns), self.csv_path)

    def _ensure_characters_file_exists(self):
        """Ensure the characters file exists with default characters."""
        if not os.path.exists(self.characters_path):
            default_characters = [
                # Original 8
                "Mario",
                "Donkey Kong",
                "Link",
                "Samus",
                "Dark Samus",
                "Yoshi",
                "Kirby",
                "Fox",
                "Pikachu",
                # Remaining Base Roster
                "Luigi",
                "Ness",
                "Captain Falcon",
                "Jigglypuff",
                "Peach",
                "Daisy",
                "Bowser",
                "Ice Climbers",
                "Sheik",
                "Zelda",
                "Dr. Mario",
                "Pichu",
                "Falco",
                "Marth",
                "Lucina",
                "Young Link",
                "Ganondorf",
                "Mewtwo",
                "Roy",
                "Chrom",
                "Mr. Game & Watch",
                "Meta Knight",
                "Pit",
                "Dark Pit",
                "Zero Suit Samus",
                "Wario",
                "Snake",
                "Ike",
                "Pokemon Trainer",
                "Diddy Kong",
                "Lucas",
                "Sonic",
                "King Dedede",
                "Olimar",
                "Lucario",
                "R.O.B.",
                "Toon Link",
                "Wolf",
                "Villager",
                "Mega Man",
                "Wii Fit Trainer",
                "Rosalina & Luma",
                "Little Mac",
                "Greninja",
                "Mii Brawler",
                "Mii Swordfighter",
                "Mii Gunner",
                "Palutena",
                "Pac-Man",
                "Robin",
                "Shulk",
                "Bowser Jr.",
                "Duck Hunt",
                "Ryu",
                "Ken",
                "Cloud",
                "Corrin",
                "Bayonetta",
                "Inkling",
                "Ridley",
                "Simon",
                "Richter",
                "King K. Rool",
                "Isabelle",
                "Incineroar",
                # Fighters Pass Vol. 1
                "Piranha Plant",
                "Joker",
                "Hero",
                "Banjo & Kazooie",
                "Terry",
                "Byleth",
                # Fighters Pass Vol. 2
                "Min Min",
                "Steve",
                "Sephiroth",
                "Pyra/Mythra",
                "Kazuya",
                "Sora",
            ]
            with open(self.characters_path, "w") as f:
                json.dump(default_characters, f)

    def _create_session_backup(self) -> None:
        """Create a timestamped backup of the CSV file once per application session."""
        try:
            # Only create backup if CSV file exists and has content
            if not os.path.exists(self.csv_path):
                logger.info("CSV file does not exist yet, skipping backup")
                return

            # Check if file has content (more than just headers)
            try:
                df = pd.read_csv(self.csv_path, dtype={"match_id": "string"})
                if len(df) == 0:
                    logger.info("CSV file is empty, skipping backup")
                    return
            except Exception as e:
                logger.warning(f"Could not read CSV for backup check: {str(e)}")
                return

            # Create backups directory alongside the CSV (persists with the
            # volume in prod)
            backup_dir = os.path.join(os.path.dirname(self.csv_path) or ".", "backups")
            if not os.path.exists(backup_dir):
                os.makedirs(backup_dir)
                logger.info(f"Created backup directory: {backup_dir}")

            # Generate timestamped backup filename
            timestamp = datetime.now().strftime("%Y%m%d_%H%M%S")
            backup_filename = f"game_results_backup_{timestamp}.csv"
            backup_path = os.path.join(backup_dir, backup_filename)

            # Copy the CSV file to backup location
            shutil.copy2(self.csv_path, backup_path)
            logger.info(f"Session backup created: {backup_path}")

            # Prune old backups: fly.toml scale-to-zero means every couch
            # session is a boot, so backups/ grows unbounded without this.
            # Filenames are `game_results_backup_YYYYMMDD_HHMMSS.csv`, which
            # sort lexicographically in chronological order.
            backup_files = sorted(
                glob.glob(os.path.join(backup_dir, "game_results_backup_*.csv"))
            )
            retain = 20
            stale = backup_files[:-retain] if len(backup_files) > retain else []
            for stale_path in stale:
                try:
                    os.remove(stale_path)
                except OSError as e:
                    logger.warning(f"Could not prune old backup {stale_path}: {str(e)}")
            if stale:
                logger.info(f"Pruned {len(stale)} old backup(s), kept newest {retain}")

        except Exception as e:
            logger.error(f"Error creating session backup: {str(e)}")
            # Don't raise - backup failure shouldn't prevent app from starting

    def _load_data(self) -> pd.DataFrame:
        """Load the current CSV data into a pandas DataFrame."""
        try:
            df = pd.read_csv(self.csv_path, dtype={"match_id": "string"})
            # Convert datetime column to datetime type
            df["datetime"] = pd.to_datetime(df["datetime"])
            # Ensure timestamp is numeric
            df["timestamp"] = pd.to_numeric(df["timestamp"], errors="coerce")
            # Handle if there are any games with no stages
            df["stage"] = df["stage"].fillna("No Stage")

            # Clean up character names - remove any NaN or empty values
            df["shayne_character"] = df["shayne_character"].fillna("").astype(str)
            df["matt_character"] = df["matt_character"].fillna("").astype(str)

            # Filter out rows with missing character data
            df = df[
                (df["shayne_character"] != "")
                & (df["matt_character"] != "")
                & (df["shayne_character"] != "nan")
                & (df["matt_character"] != "nan")
            ]

            # Handle session_id column - add if missing
            if "session_id" not in df.columns:
                df["session_id"] = None

            return df
        except pd.errors.EmptyDataError:
            return pd.DataFrame(columns=self.columns)
        except Exception as e:
            logger.error(f"Error loading data: {str(e)}")
            raise

    def _generate_session_id(self, game_datetime: datetime) -> str:
        """Generate a session ID based on the game datetime."""
        return game_datetime.strftime("%Y-%m-%d-%H")

    def _get_or_create_session_id(self, game_timestamp: float) -> str:
        """
        Determine the session ID for a new game.
        Creates a new session if more than session_gap_hours have passed
        since last game.
        """
        try:
            df = self._load_data()

            if len(df) == 0:
                # First game ever - create new session
                game_time = datetime.fromtimestamp(game_timestamp, tz=EASTERN)
                return self._generate_session_id(game_time)

            # Get the most recent game
            df = df.sort_values("timestamp", ascending=False)
            last_game = df.iloc[0]
            last_timestamp = float(last_game["timestamp"])
            last_session_id = last_game.get("session_id")

            # Calculate time gap
            time_gap_hours = (game_timestamp - last_timestamp) / 3600

            if time_gap_hours > self.session_gap_hours:
                # Start new session
                game_time = datetime.fromtimestamp(game_timestamp, tz=EASTERN)
                new_session_id = self._generate_session_id(game_time)
                logger.info(
                    f"Starting new session: {new_session_id} "
                    f"(gap: {time_gap_hours:.1f}h)"
                )
                return new_session_id
            else:
                # Continue current session
                if last_session_id and pd.notna(last_session_id):
                    return str(last_session_id)
                else:
                    # Last game doesn't have session_id, create one based on its time
                    last_game_time = datetime.fromtimestamp(last_timestamp, tz=EASTERN)
                    return self._generate_session_id(last_game_time)

        except Exception as e:
            logger.error(f"Error determining session ID: {str(e)}")
            # Fallback to creating new session
            game_time = datetime.fromtimestamp(game_timestamp, tz=EASTERN)
            return self._generate_session_id(game_time)

    def get_sessions(self) -> list:
        """Get a list of all sessions with summary statistics."""
        try:
            df = self._load_data()

            if len(df) == 0:
                return []

            # Ensure all games have session IDs (in-memory only; the startup
            # repair pass persists them — a read must never rewrite the CSV)
            df = self._assign_missing_session_ids(df)

            # Group by session
            sessions = []
            for session_id in df["session_id"].unique():
                if pd.isna(session_id):
                    continue

                session_games = df[df["session_id"] == session_id].sort_values(
                    "datetime"
                )

                if len(session_games) == 0:
                    continue

                start_time = session_games.iloc[0]["datetime"]
                end_time = session_games.iloc[-1]["datetime"]
                duration_minutes = int((end_time - start_time).total_seconds() / 60)

                shayne_wins = len(session_games[session_games["winner"] == "Shayne"])
                matt_wins = len(session_games[session_games["winner"] == "Matt"])

                sessions.append(
                    {
                        "session_id": str(session_id),
                        "start_time": start_time.strftime("%Y-%m-%d %H:%M:%S"),
                        "end_time": end_time.strftime("%Y-%m-%d %H:%M:%S"),
                        "total_games": len(session_games),
                        "shayne_wins": int(shayne_wins),
                        "matt_wins": int(matt_wins),
                        "duration_minutes": duration_minutes,
                    }
                )

            # Sort by start time, most recent first
            sessions.sort(key=lambda x: x["start_time"], reverse=True)
            return sessions

        except Exception as e:
            logger.error(f"Error getting sessions: {str(e)}")
            return []

    def _assign_missing_session_ids(self, df: pd.DataFrame) -> pd.DataFrame:
        """Assign session IDs to any games that don't have them."""
        if len(df) == 0:
            return df

        # Ensure timestamp is numeric
        df["timestamp"] = pd.to_numeric(df["timestamp"], errors="coerce")
        df = df.sort_values("timestamp")

        current_session_id = None
        last_timestamp = None

        for idx, row in df.iterrows():
            if pd.notna(row.get("session_id")):
                current_session_id = row["session_id"]
                last_timestamp = float(row["timestamp"])
                continue

            timestamp = float(row["timestamp"])

            if last_timestamp is None:
                # First game
                game_time = datetime.fromtimestamp(timestamp, tz=EASTERN)
                current_session_id = self._generate_session_id(game_time)
            else:
                # Check time gap
                time_gap_hours = (timestamp - last_timestamp) / 3600
                if time_gap_hours > self.session_gap_hours:
                    # New session
                    game_time = datetime.fromtimestamp(timestamp, tz=EASTERN)
                    current_session_id = self._generate_session_id(game_time)

            df.at[idx, "session_id"] = current_session_id
            last_timestamp = timestamp

        return df

    def get_session_stats(self, session_id: str) -> dict[str, Any]:
        """Get detailed statistics for a specific session."""
        try:
            df = self._load_data()

            if len(df) == 0:
                return {"success": False, "message": "No data available"}

            # Ensure all games have session IDs
            df = self._assign_missing_session_ids(df)

            # Filter for specific session
            session_games = df[df["session_id"] == session_id]

            if len(session_games) == 0:
                return {"success": False, "message": f"Session {session_id} not found"}

            # Calculate stats (same as session_stats endpoint)
            total_games = len(session_games)
            shayne_wins = len(session_games[session_games["winner"] == "Shayne"])
            matt_wins = len(session_games[session_games["winner"] == "Matt"])

            shayne_characters = {}
            matt_characters = {}

            for _, row in session_games.iterrows():
                shayne_characters[row["shayne_character"]] = (
                    shayne_characters.get(row["shayne_character"], 0) + 1
                )
                matt_characters[row["matt_character"]] = (
                    matt_characters.get(row["matt_character"], 0) + 1
                )

            # Stage stats
            stage_counts = session_games["stage"].value_counts()
            stage_stats = [
                {"stage": stage, "count": int(count)}
                for stage, count in stage_counts.items()
            ]

            # Matchup stats
            matchup_stats = []
            if len(session_games) > 0:
                matchup_counts = (
                    session_games.groupby(["shayne_character", "matt_character"])
                    .agg(
                        {"winner": lambda x: (x == "Shayne").sum(), "datetime": "count"}
                    )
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

            # Session metadata
            start_time = session_games.iloc[0]["datetime"]
            end_time = session_games.iloc[-1]["datetime"]

            return {
                "success": True,
                "session_id": session_id,
                "start_time": start_time.strftime("%Y-%m-%d %H:%M:%S"),
                "end_time": end_time.strftime("%Y-%m-%d %H:%M:%S"),
                "total_games": int(total_games),
                "shayne_wins": int(shayne_wins),
                "matt_wins": int(matt_wins),
                "shayne_characters": shayne_characters,
                "matt_characters": matt_characters,
                "stage_stats": stage_stats,
                "matchup_stats": matchup_stats,
            }

        except Exception as e:
            logger.error(f"Error getting session stats: {str(e)}")
            return {"success": False, "message": str(e)}

    def get_user_win_rate_timeline(self, username: str) -> dict[str, Any]:
        """
        Get win rate timeline data for a user showing average win rate
        across 20-game windows.

        Returns:
        - game_numbers: List of game indices (1-100)
        - win_rates: List of win rates for each 20-game window
        - total_games: Total games in dataset

        Each data point represents the win rate across 20 games.
        100 data points cover the last 2000 games (or fewer if not enough games exist).
        """
        try:
            df = self._load_data()

            if len(df) == 0:
                return {"success": False, "message": "No data available", "data": []}

            # Sort by timestamp
            df = df.sort_values("timestamp")

            # Get last 2000 games (or all games if fewer)
            max_games = 2000
            recent_games = df.tail(max_games)

            if len(recent_games) < 20:
                return {
                    "success": False,
                    "message": "Not enough games (need at least 20)",
                    "data": [],
                }

            game_numbers = []
            win_rates = []
            date_ranges = []

            # Calculate win rate for each 20-game window
            num_windows = len(recent_games) // 20

            for i in range(num_windows):
                start_idx = i * 20
                end_idx = start_idx + 20
                window = recent_games.iloc[start_idx:end_idx]

                wins = len(window[window["winner"] == username])
                win_rate = (wins / 20) * 100

                # Get date range for this window
                start_dt = window.iloc[0]["datetime"]
                end_dt = window.iloc[-1]["datetime"]

                # Format dates as mm/dd or mm/dd/yy
                start_year = start_dt.year
                end_year = end_dt.year

                if start_year != end_year:
                    # Different years - include year in both dates
                    start_date = (
                        f"{start_dt.month}/{start_dt.day}/{start_dt.year % 100}"
                    )
                    end_date = f"{end_dt.month}/{end_dt.day}/{end_dt.year % 100}"
                else:
                    # Same year - omit year
                    start_date = f"{start_dt.month}/{start_dt.day}"
                    end_date = f"{end_dt.month}/{end_dt.day}"

                game_numbers.append(i + 1)  # 1-indexed window number
                win_rates.append(round(win_rate, 1))
                date_ranges.append(f"{start_date} to {end_date}")

            return {
                "success": True,
                "data": {
                    "game_numbers": game_numbers,
                    "win_rates": win_rates,
                    "date_ranges": date_ranges,
                },
                "total_games": len(df),
                "windows": num_windows,
            }

        except Exception as e:
            logger.error(f"Error getting win rate timeline: {str(e)}")
            return {"success": False, "message": str(e), "data": []}

    def get_user_heatmap_data(
        self, username: str, character: str | None = None
    ) -> dict[str, Any]:
        """
        Get heatmap data for a user showing win rate and game count by day
        of week and hour.
        Optionally filter by character.

        Args:
            username: The player name
            character: Optional character name to filter by

        Returns a 7x24 grid where each cell contains:
        - day: 0-6 (Sunday-Saturday)
        - hour: 0-23
        - win_rate: percentage (0-100)
        - game_count: number of games played in that slot
        """
        try:
            df = self._load_data()

            if len(df) == 0:
                return {"success": False, "message": "No data available", "data": []}

            # Filter by character if specified
            if character:
                user_char_col = f"{username.lower()}_character"
                df = df[df[user_char_col] == character]

                if len(df) == 0:
                    return {
                        "success": False,
                        "message": f"No games found for {username} playing {character}",
                        "data": [],
                    }

            # Convert datetime and add day of week and hour columns
            df["datetime"] = pd.to_datetime(df["datetime"])
            df["day_of_week"] = df["datetime"].dt.dayofweek  # Monday=0, Sunday=6
            df["day_of_week"] = (
                df["day_of_week"] + 1
            ) % 7  # Convert to Sunday=0, Saturday=6
            df["hour"] = df["datetime"].dt.hour

            # Group by day and hour
            heatmap_data = []

            for day in range(7):  # 0=Sunday, 6=Saturday
                for hour in range(24):  # 0-23
                    # Filter games for this time slot
                    slot_games = df[(df["day_of_week"] == day) & (df["hour"] == hour)]
                    game_count = len(slot_games)

                    if game_count > 0:
                        wins = len(slot_games[slot_games["winner"] == username])
                        win_rate = (wins / game_count) * 100
                    else:
                        win_rate = 0

                    heatmap_data.append(
                        {
                            "hour": hour,
                            "day": day,
                            "win_rate": round(win_rate, 1),
                            "game_count": game_count,
                        }
                    )

            return {
                "success": True,
                "data": heatmap_data,
                "total_games": len(df),
                "filtered_by_character": character,
            }

        except Exception as e:
            logger.error(f"Error getting heatmap data: {str(e)}")
            return {"success": False, "message": str(e), "data": []}

    def add_game(self, game_data: dict[str, Any]) -> bool:
        """Add a new game record to the CSV file. False if that failed."""
        return self.add_game_with_id(game_data) is not None

    def add_game_with_id(self, game_data: dict[str, Any]) -> str | None:
        """
        Add a new game record to the CSV file.

        Args:
            game_data: Dictionary containing game information

        Returns:
            The match_id of the row just written, or None if it was not logged.
            Looking it up afterwards can find another match instead.
        """
        try:
            # Log the incoming game data
            logger.info(f"Received game data: {game_data}")

            # Validate required fields
            required_fields = ["shayneCharacter", "mattCharacter", "winner", "stage"]
            for field in required_fields:
                if field not in game_data:
                    logger.error(f"Missing required field: {field}")
                    return None
                if not game_data[field]:
                    logger.error(f"Empty value for required field: {field}")
                    return None

            # Additional validation for stage
            stage_value = str(game_data["stage"]).strip()
            if not stage_value:
                logger.error("Stage value is empty after stripping")
                return None

            # Create a new entry with Eastern time
            eastern = EASTERN
            now = datetime.now(eastern)
            timestamp = now.timestamp()

            # Determine session ID
            session_id = self._get_or_create_session_id(timestamp)

            match_id = uuid.uuid4().hex[:12]
            new_game = {
                "datetime": now.strftime("%Y-%m-%d %H:%M:%S"),
                "shayne_character": game_data["shayneCharacter"],
                "matt_character": game_data["mattCharacter"],
                "winner": game_data["winner"],
                "stocks_remaining": game_data["stocksRemaining"] or None,
                "stage": stage_value,
                "timestamp": timestamp,
                "session_id": session_id,
                "match_id": match_id,
            }

            # Log the processed game data
            logger.info(f"Processed game data: {new_game}")

            # Read-append-write the RAW CSV under the write lock so rows that
            # _load_data would drop (e.g. a missing character) survive and
            # only the canonical columns are written
            with self._write_lock:
                try:
                    df = pd.read_csv(self.csv_path, dtype={"match_id": "string"})
                except pd.errors.EmptyDataError:
                    df = pd.DataFrame(columns=self.columns)
                df = pd.concat([df, pd.DataFrame([new_game])], ignore_index=True)
                columns_to_save = [c for c in self.columns if c in df.columns]
                _atomic_write_csv(df[columns_to_save], self.csv_path)

            logger.info(f"Successfully logged game: {new_game}")
            return match_id

        except Exception as e:
            logger.error(f"Error adding game: {str(e)}")
            logger.error(f"Game data that caused error: {game_data}")
            return None

    def undo_last_game(self) -> dict[str, Any] | None:
        """
        Remove the most recently logged game (by timestamp) from the CSV file.

        Returns:
            The removed game as a plain JSON-serializable dict, or None if
            there are no games to undo.
        """
        with self._write_lock:
            df = pd.read_csv(self.csv_path, dtype={"match_id": "string"})
            if len(df) == 0:
                return None

            df["timestamp"] = pd.to_numeric(df["timestamp"], errors="coerce")
            last_idx = df["timestamp"].idxmax()
            removed_row = df.loc[last_idx]

            df = df.drop(index=last_idx)
            _atomic_write_csv(df, self.csv_path)

        removed: dict[str, Any] = {}
        for key, value in removed_row.items():
            if pd.isna(value):
                removed[str(key)] = None
            elif hasattr(value, "item"):
                # Convert numpy scalar types to native Python types
                removed[str(key)] = value.item()
            else:
                removed[str(key)] = value
        return removed

    @staticmethod
    def _row_to_dict(row: pd.Series) -> dict[str, Any]:
        """Convert a DataFrame row to a plain JSON-serializable dict."""
        out: dict[str, Any] = {}
        for key, value in row.items():
            if pd.isna(value):
                out[str(key)] = None
            elif hasattr(value, "item"):
                out[str(key)] = value.item()
            else:
                out[str(key)] = value
        return out

    def _backfill_match_ids_and_timestamps(self) -> None:
        """Idempotent startup repair pass (mirrors the lazy session-id backfill):
        derive missing unix timestamps from datetime strings, and assign a
        match_id to every row that lacks one. Reads the raw CSV so no rows are
        silently dropped by _load_data's cleaning."""
        try:
            with self._write_lock:
                df = pd.read_csv(self.csv_path, dtype={"match_id": "string"})
                if len(df) == 0:
                    return
                changed = False
                if "match_id" not in df.columns:
                    df["match_id"] = pd.NA
                    changed = True

                df["timestamp"] = pd.to_numeric(df["timestamp"], errors="coerce")
                eastern = EASTERN
                missing_ts = df["timestamp"].isna() & df["datetime"].notna()
                for idx in df.index[missing_ts]:
                    try:
                        dt = datetime.strptime(
                            str(df.at[idx, "datetime"]), "%Y-%m-%d %H:%M:%S"
                        )
                        df.at[idx, "timestamp"] = eastern.localize(dt).timestamp()
                        changed = True
                    except ValueError:
                        logger.warning(f"Backfill: unparseable datetime at row {idx}")

                ids = df["match_id"].astype("string")
                missing_id = ids.isna() | (ids.str.strip() == "")
                n_missing_ids = int(missing_id.sum())
                if n_missing_ids:
                    df.loc[missing_id, "match_id"] = [
                        uuid.uuid4().hex[:12] for _ in range(n_missing_ids)
                    ]
                    changed = True

                if changed:
                    columns_to_save = [c for c in self.columns if c in df.columns]
                    _atomic_write_csv(df[columns_to_save], self.csv_path)
                    logger.info(
                        f"Backfill: filled {int(missing_ts.sum())} timestamps, "
                        f"{n_missing_ids} match_ids"
                    )
        except Exception as e:
            # Never block startup on the repair pass
            logger.error(f"Error during match-id/timestamp backfill: {str(e)}")

    def _backfill_session_ids(self) -> None:
        """Idempotent startup repair pass (mirrors the match-id backfill):
        assign a session_id to every row that lacks one. Reads the raw CSV so
        no rows are silently dropped by _load_data's cleaning, and writes back
        only when at least one session_id was actually missing."""
        try:
            with self._write_lock:
                df = pd.read_csv(self.csv_path, dtype={"match_id": "string"})
                if len(df) == 0:
                    return
                if "session_id" not in df.columns:
                    df["session_id"] = None
                df["timestamp"] = pd.to_numeric(df["timestamp"], errors="coerce")
                n_missing = int(df["session_id"].isna().sum())
                if n_missing:
                    df = self._assign_missing_session_ids(df)
                    columns_to_save = [c for c in self.columns if c in df.columns]
                    _atomic_write_csv(df[columns_to_save], self.csv_path)
                    logger.info(f"Backfill: filled {n_missing} session_ids")
        except Exception as e:
            # Never block startup on the repair pass
            logger.error(f"Error during session-id backfill: {str(e)}")

    @staticmethod
    def _find_row_index(df: pd.DataFrame, match_id: str) -> Any | None:
        """Locate the DataFrame index of a match by its match_id."""
        if "match_id" not in df.columns:
            return None
        hits = df.index[df["match_id"].astype(str) == str(match_id)]
        return hits[0] if len(hits) else None

    def get_matches(
        self,
        session_id: str | None = None,
        limit: int = 50,
        offset: int = 0,
    ) -> dict[str, Any]:
        """Paginated match list, newest first, optionally scoped to a session."""
        df = self._load_data()
        df["timestamp"] = pd.to_numeric(df["timestamp"], errors="coerce")
        if session_id:
            df = df[df["session_id"] == session_id]
        df = df.sort_values("timestamp", ascending=False)
        total = len(df)
        page = df.iloc[offset : offset + limit].fillna("")
        return {"matches": page.to_dict("records"), "total": total}

    def update_match(
        self, match_id: str, updates: dict[str, Any]
    ) -> dict[str, dict[str, Any]] | None:
        """Apply pre-validated column updates to one match.

        Returns {"before": ..., "after": ...} or None if the id is unknown.
        Reads the raw CSV so unrelated malformed rows are never dropped.
        """
        with self._write_lock:
            df = pd.read_csv(self.csv_path, dtype={"match_id": "string"})
            idx = self._find_row_index(df, match_id)
            if idx is None:
                return None
            before = self._row_to_dict(df.loc[idx])
            for col, value in updates.items():
                df.at[idx, col] = value
            columns_to_save = [c for c in self.columns if c in df.columns]
            _atomic_write_csv(df[columns_to_save], self.csv_path)
            after = self._row_to_dict(df.loc[idx])
        return {"before": before, "after": after}

    def delete_match(self, match_id: str) -> dict[str, Any] | None:
        """Remove one match by id. Returns the removed row or None if unknown."""
        with self._write_lock:
            df = pd.read_csv(self.csv_path, dtype={"match_id": "string"})
            idx = self._find_row_index(df, match_id)
            if idx is None:
                return None
            removed = self._row_to_dict(df.loc[idx])
            df = df.drop(index=idx)
            columns_to_save = [c for c in self.columns if c in df.columns]
            _atomic_write_csv(df[columns_to_save], self.csv_path)
        return removed

    def get_character_roster(self) -> list:
        """The raw character list used for validation and pickers."""
        with open(self.characters_path) as f:
            return json.load(f)

    def get_recent_games(self, n: int = 5) -> pd.DataFrame:
        """Get the n most recent games."""
        df = self._load_data()
        return df.sort_values("timestamp", ascending=False).head(n)

    def get_stats(self) -> dict[str, Any]:
        """Calculate and return basic statistics about the games."""
        df = self._load_data()
        if len(df) == 0:
            return {
                "total_games": 0,
                "shayne_wins": 0,
                "matt_wins": 0,
                "shayne_win_rate": 0,
                "matt_win_rate": 0,
                "most_played_shayne": None,
                "most_played_matt": None,
                "last_game_date": None,
                "games_this_week": 0,
                "current_streak": None,
                "monthly_activity": [],
                "top_matchups": [],
                "top_shayne_chars": [],
                "top_matt_chars": [],
                "avg_stocks_shayne": 0,
                "avg_stocks_matt": 0,
            }

        # Basic stats
        stats = {
            "total_games": len(df),
            "shayne_wins": len(df[df["winner"] == "Shayne"]),
            "matt_wins": len(df[df["winner"] == "Matt"]),
            "most_played_shayne": (
                df["shayne_character"].mode().iloc[0]
                if not df["shayne_character"].empty
                else None
            ),
            "most_played_matt": (
                df["matt_character"].mode().iloc[0]
                if not df["matt_character"].empty
                else None
            ),
        }

        # Calculate win rates
        stats["shayne_win_rate"] = (
            round(stats["shayne_wins"] / stats["total_games"] * 100, 1)
            if stats["total_games"] > 0
            else 0
        )
        stats["matt_win_rate"] = (
            round(stats["matt_wins"] / stats["total_games"] * 100, 1)
            if stats["total_games"] > 0
            else 0
        )

        # Character usage stats
        shayne_chars = df["shayne_character"].value_counts().head(5).to_dict()
        matt_chars = df["matt_character"].value_counts().head(5).to_dict()

        stats["top_shayne_chars"] = [
            {"character": char, "games": count} for char, count in shayne_chars.items()
        ]
        stats["top_matt_chars"] = [
            {"character": char, "games": count} for char, count in matt_chars.items()
        ]

        # Average stocks remaining
        stats["avg_stocks_shayne"] = (
            round(df[df["winner"] == "Shayne"]["stocks_remaining"].mean(), 1)
            if len(df[df["winner"] == "Shayne"]) > 0
            else 0
        )
        stats["avg_stocks_matt"] = (
            round(df[df["winner"] == "Matt"]["stocks_remaining"].mean(), 1)
            if len(df[df["winner"] == "Matt"]) > 0
            else 0
        )

        # Recent activity
        stats["last_game_date"] = df["datetime"].max() if not df.empty else None

        # Convert timestamp to float for comparison
        df["timestamp"] = pd.to_numeric(df["timestamp"], errors="coerce")
        one_week_ago = datetime.now().timestamp() - (7 * 24 * 60 * 60)
        stats["games_this_week"] = len(df[df["timestamp"] > one_week_ago])

        # Win streak analysis
        df["date"] = pd.to_datetime(df["datetime"])
        df = df.sort_values("date")

        # Calculate current win streaks
        shayne_streak = 0
        matt_streak = 0
        for winner in df.sort_values("date")["winner"].tolist()[::-1]:
            if winner == "Shayne":
                if matt_streak > 0:
                    break
                shayne_streak += 1
            else:
                if shayne_streak > 0:
                    break
                matt_streak += 1

        stats["current_streak"] = (
            {
                "player": "Shayne" if shayne_streak > 0 else "Matt",
                "length": shayne_streak if shayne_streak > 0 else matt_streak,
            }
            if shayne_streak > 0 or matt_streak > 0
            else None
        )

        # Monthly activity
        df["month"] = df["date"].dt.strftime("%Y-%m")
        monthly_games = (
            df.groupby("month").size().sort_index().to_dict()
        )  # Show all months with data, sorted chronologically
        stats["monthly_activity"] = [
            {"month": month, "games": count} for month, count in monthly_games.items()
        ]

        # Character matchup stats
        matchup_stats = (
            df.groupby(["shayne_character", "matt_character"])
            .agg({"winner": lambda x: (x == "Shayne").sum(), "datetime": "count"})
            .reset_index()
        )
        matchup_stats.columns = [
            "shayne_character",
            "matt_character",
            "shayne_wins",
            "total_games",
        ]
        matchup_stats["matt_wins"] = (
            matchup_stats["total_games"] - matchup_stats["shayne_wins"]
        )

        # Get top 6 most played matchups
        top_matchups = matchup_stats.nlargest(6, "total_games")
        stats["top_matchups"] = top_matchups.to_dict("records")

        return stats

    def get_characters(self) -> dict:
        """Get the list of characters with their usage data per player."""
        try:
            with open(self.characters_path) as f:
                characters = json.load(f)

            # Get character usage from game data
            df = self._load_data()
            shayne_chars = df["shayne_character"].value_counts().to_dict()
            matt_chars = df["matt_character"].value_counts().to_dict()

            # Create character usage data structure
            char_data = {"shayne": {}, "matt": {}, "all_characters": characters}

            # Fill in usage data for each character
            for char in characters:
                char_data["shayne"][char] = shayne_chars.get(char, 0)
                char_data["matt"][char] = matt_chars.get(char, 0)

            return char_data
        except Exception as e:
            logger.error(f"Error loading characters: {str(e)}")
            return {"shayne": {}, "matt": {}, "all_characters": []}

    def get_character_win_rates(self) -> dict[str, Any]:
        """Calculate and return character win rates for both players."""
        df = self._load_data()
        if len(df) == 0:
            return {"success": True, "shayne": {}, "matt": {}}

        # Calculate win rates for Shayne's characters
        shayne_chars = {}
        for char in df["shayne_character"].unique():
            char_games = df[df["shayne_character"] == char]
            wins = int(len(char_games[char_games["winner"] == "Shayne"]))
            total = int(len(char_games))
            shayne_chars[str(char)] = {
                "wins": wins,
                "losses": total - wins,
                "total": total,
            }

        # Calculate win rates for Matt's characters
        matt_chars = {}
        for char in df["matt_character"].unique():
            char_games = df[df["matt_character"] == char]
            wins = int(len(char_games[char_games["winner"] == "Matt"]))
            total = int(len(char_games))
            matt_chars[str(char)] = {
                "wins": wins,
                "losses": total - wins,
                "total": total,
            }

        return {"success": True, "shayne": shayne_chars, "matt": matt_chars}
