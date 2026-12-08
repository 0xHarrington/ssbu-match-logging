"""Tests for case-insensitive /api/users/<username>/ routes.

The four player routes (stats, win-rate-timeline, heatmap, tearsheet) must
resolve any casing of "matt"/"shayne" to the canonical spelling stored in
game_results.csv ("Matt"/"Shayne") and return 404 JSON for unknown names.
The 2-row seed (see conftest) has Matt winning 1 and Shayne winning 1.
"""

from pathlib import Path

import pandas as pd


def _write_rows(data_dir: Path, rows: list[dict]) -> None:
    pd.DataFrame(rows).to_csv(data_dir / "game_results.csv", index=False)


def _timeline_rows(count: int) -> list[dict]:
    """count games all won by canonical "Matt", timestamps 1 min apart."""
    base = 1767225600.0  # 2026-01-01 00:00:00 UTC
    return [
        {
            "datetime": f"2026-01-{1 + i // (24 * 60):02d} 00:{i % 60:02d}:00",
            "shayne_character": "Fox",
            "matt_character": "Falco",
            "winner": "Matt",
            "stocks_remaining": 2,
            "stage": "Battlefield",
            "timestamp": base + i * 60,
            "session_id": "2026-01-01-00",
            "match_id": None,
        }
        for i in range(count)
    ]


class TestCanonicalPlayer:
    def test_known_names_any_casing(self, appmod) -> None:
        assert appmod.canonical_player("matt") == "Matt"
        assert appmod.canonical_player("MATT") == "Matt"
        assert appmod.canonical_player("Matt") == "Matt"
        assert appmod.canonical_player("shayne") == "Shayne"
        assert appmod.canonical_player("SHAYNE") == "Shayne"
        assert appmod.canonical_player("sHaYnE") == "Shayne"

    def test_strips_surrounding_whitespace(self, appmod) -> None:
        assert appmod.canonical_player("  matt  ") == "Matt"
        assert appmod.canonical_player("\tShayne\n") == "Shayne"

    def test_unknown_names_return_none(self, appmod) -> None:
        for name in ["", "   ", "bob", "matt2", "shayne."]:
            assert appmod.canonical_player(name) is None


class TestUserStats:
    def test_any_casing_gives_seed_totals(self, client) -> None:
        for username in ["matt", "MATT", "Matt"]:
            res = client.get(f"/api/users/{username}/stats")
            assert res.status_code == 200
            body = res.get_json()
            assert body["totalGames"] == 2
            assert body["overallWinRate"] == 50.0

    def test_bodies_identical_across_casings(self, client) -> None:
        bodies = [
            client.get(f"/api/users/{u}/stats").get_json()
            for u in ["matt", "MATT", "Matt"]
        ]
        assert bodies[0] == bodies[1] == bodies[2]

    def test_shayne_casing_variants(self, client) -> None:
        for username in ["shayne", "SHAYNE", "Shayne"]:
            res = client.get(f"/api/users/{username}/stats")
            body = res.get_json()
            assert res.status_code == 200
            assert body["totalGames"] == 2
            assert body["overallWinRate"] == 50.0


class TestUserTearsheet:
    def test_any_casing_gives_nonzero_wins(self, client) -> None:
        for username in ["matt", "MATT", "Matt"]:
            res = client.get(f"/api/users/{username}/tearsheet")
            assert res.status_code == 200
            body = res.get_json()
            assert body["overall_stats"]["wins"] == 1
            assert body["overall_stats"]["losses"] == 1
            assert body["overall_stats"]["win_rate"] == 50.0

    def test_bodies_identical_across_casings(self, client) -> None:
        bodies = [
            client.get(f"/api/users/{u}/tearsheet").get_json()
            for u in ["matt", "MATT", "Matt"]
        ]
        assert bodies[0] == bodies[1] == bodies[2]

    def test_opponent_is_the_other_player(self, client) -> None:
        matt = client.get("/api/users/matt/tearsheet").get_json()
        assert matt["username"] == "Matt"
        assert matt["opponent"] == "Shayne"
        shayne = client.get("/api/users/SHAYNE/tearsheet").get_json()
        assert shayne["username"] == "Shayne"
        assert shayne["opponent"] == "Matt"


class TestUserWinRateTimeline:
    def test_bodies_identical_across_casings(self, client) -> None:
        # The 2-row seed has fewer than 20 games, so the timeline returns
        # its not-enough-games body; casings must still be identical.
        bodies = [
            client.get(f"/api/users/{u}/win-rate-timeline").get_json()
            for u in ["matt", "MATT", "Matt"]
        ]
        assert bodies[0] == bodies[1] == bodies[2]

    def test_full_window_win_rate_any_casing(self, client, data_dir) -> None:
        _write_rows(data_dir, _timeline_rows(20))
        for username in ["matt", "MATT", "Matt"]:
            res = client.get(f"/api/users/{username}/win-rate-timeline")
            assert res.status_code == 200
            body = res.get_json()
            assert body["success"] is True
            assert body["windows"] == 1
            assert body["data"]["win_rates"] == [100.0]


class TestUserHeatmap:
    def test_seed_win_visible_any_casing(self, client) -> None:
        # Matt's seed win is at 21:05; with the URL name lowercased the
        # slot would show a 0.0 win rate instead of 100.0.
        for username in ["matt", "MATT", "Matt"]:
            res = client.get(f"/api/users/{username}/heatmap")
            assert res.status_code == 200
            body = res.get_json()
            played = [slot for slot in body["data"] if slot["game_count"] > 0]
            assert len(played) == 2
            assert any(slot["win_rate"] == 100.0 for slot in played)

    def test_bodies_identical_across_casings(self, client) -> None:
        bodies = [
            client.get(f"/api/users/{u}/heatmap").get_json()
            for u in ["matt", "MATT", "Matt"]
        ]
        assert bodies[0] == bodies[1] == bodies[2]


class TestUnknownPlayer:
    def test_stats_404(self, client) -> None:
        res = client.get("/api/users/bob/stats")
        assert res.status_code == 404
        body = res.get_json()
        assert body["success"] is False
        assert body["message"] == "Unknown player: bob"

    def test_win_rate_timeline_404(self, client) -> None:
        res = client.get("/api/users/bob/win-rate-timeline")
        assert res.status_code == 404
        body = res.get_json()
        assert body["success"] is False
        assert body["message"] == "Unknown player: bob"

    def test_heatmap_404(self, client) -> None:
        res = client.get("/api/users/bob/heatmap")
        assert res.status_code == 404
        body = res.get_json()
        assert body["success"] is False
        assert body["message"] == "Unknown player: bob"

    def test_tearsheet_404(self, client) -> None:
        res = client.get("/api/users/bob/tearsheet")
        assert res.status_code == 404
        body = res.get_json()
        assert body["success"] is False
        assert body["message"] == "Unknown player: bob"

    def test_message_echoes_raw_username(self, client) -> None:
        res = client.get("/api/users/BOB/tearsheet")
        assert res.get_json()["message"] == "Unknown player: BOB"
