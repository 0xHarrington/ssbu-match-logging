"""Tests for log_game payload validation.

log_game must reject invalid payloads with a 400 JSON error and write
nothing to the CSV, accept valid ones (stocksRemaining may be null), ignore
unknown extra keys, and still return 200 with stats=None when building the
matchup stats fails after the row is written.
"""

from pathlib import Path
from typing import Any

import pandas as pd
import pytest

VALID_PAYLOAD: dict[str, Any] = {
    "shayneCharacter": "Fox",
    "mattCharacter": "Falco",
    "winner": "Matt",
    "stocksRemaining": 2,
    "stage": "Battlefield",
}


def _csv_bytes(data_dir: Path) -> bytes:
    return (data_dir / "game_results.csv").read_bytes()


def _without(key: str) -> dict[str, Any]:
    return {k: v for k, v in VALID_PAYLOAD.items() if k != key}


class TestLogGameValidation:
    @pytest.mark.parametrize(
        "payload",
        [
            {**VALID_PAYLOAD, "winner": "Nobody<script>"},
            {**VALID_PAYLOAD, "stage": "x"},
            _without("stocksRemaining"),
            _without("stage"),
            {**VALID_PAYLOAD, "stocksRemaining": 0},
            {**VALID_PAYLOAD, "stocksRemaining": 4},
            {**VALID_PAYLOAD, "stocksRemaining": "2"},
            {**VALID_PAYLOAD, "stocksRemaining": True},
            {**VALID_PAYLOAD, "shayneCharacter": "NotACharacter"},
        ],
        ids=[
            "bad-winner",
            "bad-stage",
            "missing-stocksRemaining",
            "missing-stage",
            "stocks-0",
            "stocks-4",
            "stocks-string",
            "stocks-bool",
            "unknown-character",
        ],
    )
    def test_invalid_payload_400_writes_nothing(
        self, client, data_dir: Path, payload: dict[str, Any]
    ) -> None:
        before = _csv_bytes(data_dir)
        res = client.post("/api/log_game", json=payload)
        assert res.status_code == 400, res.get_json()
        body = res.get_json()
        assert body["success"] is False
        assert isinstance(body["message"], str) and body["message"]
        assert _csv_bytes(data_dir) == before

    def test_missing_field_message_names_the_field(self, client) -> None:
        body = client.post("/api/log_game", json=_without("stocksRemaining")).get_json()
        assert "stocksRemaining" in body["message"]

    def test_json_array_body_400(self, client, data_dir: Path) -> None:
        before = _csv_bytes(data_dir)
        res = client.post("/api/log_game", json=[VALID_PAYLOAD])
        assert res.status_code == 400
        assert res.get_json()["success"] is False
        assert _csv_bytes(data_dir) == before

    def test_non_json_body_400(self, client, data_dir: Path) -> None:
        before = _csv_bytes(data_dir)
        res = client.post(
            "/api/log_game",
            data="winner=Matt",
            content_type="application/x-www-form-urlencoded",
        )
        assert res.status_code == 400
        assert res.get_json()["success"] is False
        assert _csv_bytes(data_dir) == before

    def test_valid_payload_200_adds_one_row(self, client, data_dir: Path) -> None:
        res = client.post("/api/log_game", json=VALID_PAYLOAD)
        assert res.status_code == 200
        body = res.get_json()
        assert body["success"] is True
        assert body["message"] == "Game logged successfully"
        assert body["stats"]["total_games"] == 2
        assert len(pd.read_csv(data_dir / "game_results.csv")) == 3

    def test_null_stocks_remaining_allowed(self, client, data_dir: Path) -> None:
        res = client.post(
            "/api/log_game", json={**VALID_PAYLOAD, "stocksRemaining": None}
        )
        assert res.status_code == 200 and res.get_json()["success"]
        df = pd.read_csv(data_dir / "game_results.csv")
        assert len(df) == 3
        assert df["stocks_remaining"].isna().sum() == 1

    def test_unknown_extra_keys_ignored(self, client, data_dir: Path) -> None:
        res = client.post("/api/log_game", json={**VALID_PAYLOAD, "bogus": 1})
        assert res.status_code == 200 and res.get_json()["success"]
        assert len(pd.read_csv(data_dir / "game_results.csv")) == 3

    def test_bare_alias_behaves_the_same(self, client, data_dir: Path) -> None:
        before = _csv_bytes(data_dir)
        bad = client.post("/log_game", json={**VALID_PAYLOAD, "winner": "Nobody"})
        assert bad.status_code == 400 and bad.get_json()["success"] is False
        assert _csv_bytes(data_dir) == before
        good = client.post("/log_game", json=VALID_PAYLOAD)
        assert good.status_code == 200 and good.get_json()["success"]
        assert len(pd.read_csv(data_dir / "game_results.csv")) == 3

    def test_stats_failure_still_200(
        self, client, appmod, data_dir: Path, monkeypatch
    ) -> None:
        def _boom():
            raise RuntimeError("stats exploded")

        monkeypatch.setattr(appmod.data_manager, "_load_data", _boom)
        res = client.post("/api/log_game", json=VALID_PAYLOAD)
        assert res.status_code == 200
        body = res.get_json()
        assert body["success"] is True
        assert body["message"] == "Game logged successfully"
        assert body["stats"] is None
        assert len(pd.read_csv(data_dir / "game_results.csv")) == 3


class TestUnhashableCharacterValues:
    """JSON objects/arrays as characters must 400, never 500 (unhashable
    values would raise TypeError in the roster set lookup)."""

    @pytest.mark.parametrize(
        "field, value",
        [
            ("shayneCharacter", {"a": 1}),
            ("shayneCharacter", ["Fox"]),
            ("mattCharacter", {"name": "Falco"}),
            ("mattCharacter", ["Falco"]),
        ],
        ids=["shayne-dict", "shayne-list", "matt-dict", "matt-list"],
    )
    @pytest.mark.parametrize("route", ["/api/log_game", "/log_game"])
    def test_unhashable_character_400_writes_nothing(
        self, client, data_dir: Path, field: str, value: Any, route: str
    ) -> None:
        before = _csv_bytes(data_dir)
        res = client.post(route, json={**VALID_PAYLOAD, field: value})
        assert res.status_code == 400, res.get_json()
        body = res.get_json()
        assert body["success"] is False
        assert isinstance(body["message"], str) and body["message"]
        assert _csv_bytes(data_dir) == before
