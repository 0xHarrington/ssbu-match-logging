"""Tests for the chart game log and the site-wide minimum for win rates."""

from pathlib import Path

import pandas as pd
import pytest

from game_data import MIN_RATE_GAMES


def _rows(
    count: int,
    *,
    day: int = 1,
    shayne: str = "Fox",
    matt: str = "Falco",
    stage: str = "Battlefield",
    matt_wins: int = 0,
    stocks: int | None = 2,
) -> list[dict]:
    """`count` games on one January 2026 day, the first `matt_wins` won by Matt."""
    base = pd.Timestamp(2026, 1, day, 20, 0)
    return [
        {
            "datetime": (base + pd.Timedelta(minutes=i)).strftime("%Y-%m-%d %H:%M:%S"),
            "shayne_character": shayne,
            "matt_character": matt,
            "winner": "Matt" if i < matt_wins else "Shayne",
            "stocks_remaining": stocks,
            "stage": stage,
            "timestamp": (base + pd.Timedelta(hours=5, minutes=i)).timestamp(),
            "session_id": f"2026-01-{day:02d}-20",
            "match_id": f"m{day}-{i}",
        }
        for i in range(count)
    ]


def _write(data_dir: Path, rows: list[dict]) -> None:
    pd.DataFrame(rows).to_csv(data_dir / "game_results.csv", index=False)


class TestGameLog:
    def test_a_timestamp_in_the_stage_column_counts_as_no_stage(
        self, client, data_dir
    ) -> None:
        _write(
            data_dir,
            _rows(1, stage="1761432843.660541")
            + _rows(1, day=2, stage="Smashville")
            + _rows(1, day=3, stage="No Stage"),
        )
        body = client.get("/api/game_log").get_json()
        assert [body["stages"][i] for i in body["games"]["stage"]] == [
            "No Stage",
            "Smashville",
            "No Stage",
        ]

    def test_columns_line_up_oldest_first(self, client) -> None:
        body = client.get("/api/game_log").get_json()
        assert body["success"] is True
        fighters, games = body["fighters"], body["games"]
        assert [fighters[i] for i in games["matt"]] == ["Kirby", "Falco"]
        assert [fighters[i] for i in games["shayne"]] == ["Donkey Kong", "Fox"]
        assert games["matt_won"] == [0, 1]
        assert games["stocks"] == [1, 2]
        assert [body["stages"][i] for i in games["stage"]] == [
            "Smashville",
            "Battlefield",
        ]
        assert [body["sessions"][i] for i in games["session"]] == [
            "2025-10-25-18",
            "2025-12-11-21",
        ]

    def test_time_is_wall_clock_minutes(self, client) -> None:
        """Read back as UTC, `t` must give the clock time that was logged."""
        games = client.get("/api/game_log").get_json()["games"]
        assert pd.Timestamp(games["t"][1], unit="m") == pd.Timestamp("2025-12-11 21:05")

    def test_missing_stocks_and_stage(self, client, data_dir) -> None:
        rows = _rows(1, stocks=None)
        _write(data_dir, [{**rows[0], "stage": None}])
        body = client.get("/api/game_log").get_json()
        assert body["games"]["stocks"] == [None]
        assert body["stages"] == ["No Stage"]

    def test_rows_without_a_known_winner_are_left_out(self, client, data_dir) -> None:
        rows = _rows(2, matt_wins=1)
        _write(data_dir, [rows[0], {**rows[1], "winner": ""}])
        assert client.get("/api/game_log").get_json()["games"]["matt_won"] == [1]

    def test_no_games(self, client, data_dir) -> None:
        pd.DataFrame(columns=list(_rows(1)[0])).to_csv(
            data_dir / "game_results.csv", index=False
        )
        body = client.get("/api/game_log").get_json()
        assert body["success"] is True
        assert body["games"]["t"] == []


class TestMinimumGames:
    """Nothing is given a win rate or ranked by one under MIN_RATE_GAMES."""

    @pytest.fixture()
    def split_log(self, data_dir) -> None:
        """One opponent, fighter and stage at the minimum, one a game short."""
        _write(
            data_dir,
            _rows(MIN_RATE_GAMES, day=1, matt_wins=20)
            + _rows(
                MIN_RATE_GAMES - 1,
                day=2,
                shayne="Snake",
                matt="Kirby",
                stage="Smashville",
                matt_wins=24,
            ),
        )

    def test_user_stats(self, client, split_log) -> None:
        body = client.get("/api/users/Matt/stats").get_json()
        assert [c["character"] for c in body["characterStats"]] == ["Falco"]
        assert [s["stage"] for s in body["stageStats"]] == ["Battlefield"]
        assert body["recentPerformance"]["games"] == MIN_RATE_GAMES

    def test_tearsheet(self, client, split_log) -> None:
        body = client.get("/api/users/Matt/tearsheet").get_json()
        assert [c["character"] for c in body["character_usage"]] == ["Falco"]
        assert [s["stage"] for s in body["stage_stats"]] == ["Battlefield"]
        assert [m["opponent_character"] for m in body["best_matchups"]] == ["Fox"]
        assert [m["opponent_character"] for m in body["worst_matchups"]] == ["Fox"]

    def test_matchup_matrix_rankings(self, client, split_log) -> None:
        body = client.get("/api/matchup_matrix").get_json()
        assert [m["shayne_character"] for m in body["best_matchups"]["matt"]] == ["Fox"]
        # The full matrix still counts every game.
        assert len(body["matrix"]) == 2

    def test_character_matchups_split_at_even(self, client, data_dir) -> None:
        n = MIN_RATE_GAMES
        _write(
            data_dir,
            _rows(n, day=1, shayne="Fox", matt_wins=20)
            + _rows(n, day=2, shayne="Snake", matt_wins=5)
            + _rows(n, day=3, shayne="Falco", matt_wins=5)  # mirror
            + _rows(n - 1, day=4, shayne="Ike", matt_wins=0),
        )
        body = client.get("/api/characters/Falco/stats").get_json()
        assert [m["opponent"] for m in body["best_matchups"]] == ["Fox"]
        assert [m["opponent"] for m in body["worst_matchups"]] == ["Snake"]

    def test_character_stages(self, client, split_log) -> None:
        falco = client.get("/api/characters/Falco/stats").get_json()
        kirby = client.get("/api/characters/Kirby/stats").get_json()
        assert [s["stage"] for s in falco["stage_performance"]] == ["Battlefield"]
        assert kirby["stage_performance"] == []
