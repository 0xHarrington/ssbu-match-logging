"""Tests for case-insensitive /api/users/<username>/ routes.

The player routes (stats, tearsheet) must resolve any casing of
"matt"/"shayne" to the canonical spelling stored in game_results.csv
("Matt"/"Shayne") and return 404 JSON for unknown names.
The 2-row seed (see conftest) has Matt winning 1 and Shayne winning 1.
"""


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


class TestUnknownPlayer:
    def test_stats_404(self, client) -> None:
        res = client.get("/api/users/bob/stats")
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
