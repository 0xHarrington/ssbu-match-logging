"""CSRF same-origin enforcement for state-changing requests, and the
undo action's edit_log.csv audit row."""

import base64
from pathlib import Path

import pandas as pd
import pytest


def _basic(username: str, password: str) -> dict[str, str]:
    token = base64.b64encode(f"{username}:{password}".encode()).decode()
    return {"Authorization": f"Basic {token}"}


USERS = "matt:pw-matt,shayne:pw-shayne"


def _authed(**extra: str) -> dict[str, str]:
    return {**_basic("matt", "pw-matt"), **extra}


class TestSiteUsersCsrf:
    def test_foreign_origin_blocked_and_csv_unchanged(
        self, client, data_dir: Path, monkeypatch: pytest.MonkeyPatch
    ) -> None:
        monkeypatch.setenv("SITE_USERS", USERS)
        csv_path = data_dir / "game_results.csv"
        before = csv_path.read_bytes()
        res = client.post(
            "/api/undo_last_game",
            headers=_authed(Origin="https://evil.example"),
        )
        assert res.status_code == 403
        assert res.get_json() == {
            "success": False,
            "message": "Cross-site request blocked",
        }
        assert csv_path.read_bytes() == before

    def test_same_origin_allowed(
        self, client, data_dir: Path, monkeypatch: pytest.MonkeyPatch
    ) -> None:
        monkeypatch.setenv("SITE_USERS", USERS)
        res = client.post(
            "/api/undo_last_game",
            headers=_authed(Origin="http://localhost"),
        )
        assert res.status_code == 200 and res.get_json()["success"]
        assert res.get_json()["removed"]["match_id"] == "seedmatch0001"
        df = pd.read_csv(data_dir / "game_results.csv")
        assert len(df) == 1

    def test_origin_host_case_insensitive(
        self, client, monkeypatch: pytest.MonkeyPatch
    ) -> None:
        monkeypatch.setenv("SITE_USERS", USERS)
        res = client.post(
            "/api/undo_last_game",
            headers=_authed(Origin="http://LOCALHOST"),
        )
        assert res.status_code == 200

    def test_missing_origin_and_referer_blocked(
        self, client, monkeypatch: pytest.MonkeyPatch
    ) -> None:
        monkeypatch.setenv("SITE_USERS", USERS)
        res = client.post("/api/undo_last_game", headers=_authed())
        assert res.status_code == 403

    def test_referer_falls_back_when_origin_absent(
        self, client, monkeypatch: pytest.MonkeyPatch
    ) -> None:
        monkeypatch.setenv("SITE_USERS", USERS)
        res = client.post(
            "/api/undo_last_game",
            headers=_authed(Referer="http://localhost/session"),
        )
        assert res.status_code == 200

    def test_empty_origin_does_not_fall_back_to_referer(
        self, client, monkeypatch: pytest.MonkeyPatch
    ) -> None:
        monkeypatch.setenv("SITE_USERS", USERS)
        res = client.post(
            "/api/undo_last_game",
            headers=_authed(Origin="", Referer="http://localhost/session"),
        )
        assert res.status_code == 403

    def test_foreign_referer_blocked(
        self, client, monkeypatch: pytest.MonkeyPatch
    ) -> None:
        monkeypatch.setenv("SITE_USERS", USERS)
        res = client.post(
            "/api/undo_last_game",
            headers=_authed(Referer="https://evil.example/form"),
        )
        assert res.status_code == 403

    def test_origin_null_blocked(self, client, monkeypatch: pytest.MonkeyPatch) -> None:
        monkeypatch.setenv("SITE_USERS", USERS)
        res = client.post(
            "/api/undo_last_game",
            headers=_authed(Origin="null"),
        )
        assert res.status_code == 403

    def test_get_with_foreign_origin_unaffected(
        self, client, monkeypatch: pytest.MonkeyPatch
    ) -> None:
        monkeypatch.setenv("SITE_USERS", USERS)
        res = client.get("/api/stats", headers=_authed(Origin="https://evil.example"))
        assert res.status_code == 200

    def test_log_game_foreign_origin_writes_nothing(
        self, client, data_dir: Path, monkeypatch: pytest.MonkeyPatch
    ) -> None:
        monkeypatch.setenv("SITE_USERS", USERS)
        csv_path = data_dir / "game_results.csv"
        before = csv_path.read_bytes()
        res = client.post(
            "/api/log_game",
            headers=_authed(Origin="https://evil.example"),
            json={
                "shayneCharacter": "Fox",
                "mattCharacter": "Marth",
                "stage": "Battlefield",
                "winner": "Matt",
                "stocksRemaining": 1,
            },
        )
        assert res.status_code == 403
        assert csv_path.read_bytes() == before

    def test_vision_discard_foreign_origin_blocked(
        self, client, monkeypatch: pytest.MonkeyPatch
    ) -> None:
        monkeypatch.setenv("SITE_USERS", USERS)
        res = client.post(
            "/api/vision/pending/nonexistent/discard",
            headers=_authed(Origin="https://evil.example"),
        )
        assert res.status_code == 403

    def test_unauthenticated_still_gets_401_first(
        self, client, monkeypatch: pytest.MonkeyPatch
    ) -> None:
        monkeypatch.setenv("SITE_USERS", USERS)
        res = client.post(
            "/api/undo_last_game", headers={"Origin": "https://evil.example"}
        )
        assert res.status_code == 401


class TestLegacySitePasswordCsrf:
    def test_foreign_origin_blocked(
        self, client, monkeypatch: pytest.MonkeyPatch
    ) -> None:
        monkeypatch.setenv("SITE_PASSWORD", "shared-pw")
        res = client.post(
            "/api/undo_last_game",
            headers={**_basic("matt", "shared-pw"), "Origin": "https://evil.example"},
        )
        assert res.status_code == 403

    def test_same_origin_allowed(self, client, monkeypatch: pytest.MonkeyPatch) -> None:
        monkeypatch.setenv("SITE_PASSWORD", "shared-pw")
        res = client.post(
            "/api/undo_last_game",
            headers={**_basic("matt", "shared-pw"), "Origin": "http://localhost"},
        )
        assert res.status_code == 200


class TestDevModeUnchanged:
    def test_post_without_origin_still_works(self, client, data_dir: Path) -> None:
        res = client.post(
            "/api/log_game",
            json={
                "shayneCharacter": "Fox",
                "mattCharacter": "Marth",
                "stage": "Battlefield",
                "winner": "Matt",
                "stocksRemaining": 1,
            },
        )
        assert res.status_code == 200 and res.get_json()["success"]
        df = pd.read_csv(data_dir / "game_results.csv")
        assert len(df) == 3


class TestUndoEditLog:
    def test_undo_writes_edit_log_row(
        self, client, data_dir: Path, monkeypatch: pytest.MonkeyPatch
    ) -> None:
        monkeypatch.setenv("SITE_USERS", USERS)
        res = client.post(
            "/api/undo_last_game", headers=_authed(Origin="http://localhost")
        )
        assert res.status_code == 200
        log = pd.read_csv(data_dir / "edit_log.csv")
        assert len(log) == 1
        assert log.iloc[0]["action"] == "undo"
        assert log.iloc[0]["match_id"] == "seedmatch0001"
        assert log.iloc[0]["editor"] == "matt"
        assert pd.isna(log.iloc[0]["after"])

    def test_undo_with_nothing_to_remove_logs_nothing(
        self, client, data_dir: Path, monkeypatch: pytest.MonkeyPatch
    ) -> None:
        monkeypatch.setenv("SITE_USERS", USERS)
        headers = _authed(Origin="http://localhost")
        # The seed holds two matches: both undos succeed and log a row each.
        assert client.post("/api/undo_last_game", headers=headers).status_code == 200
        assert client.post("/api/undo_last_game", headers=headers).status_code == 200
        third = client.post("/api/undo_last_game", headers=headers)
        assert third.status_code == 404
        log = pd.read_csv(data_dir / "edit_log.csv")
        assert len(log) == 2
