"""Tests that add_game preserves rows the cleaning filter would drop.

add_game must read the RAW CSV (not _load_data, which drops rows with an
empty character and rewrites blank stages to "No Stage"), append the new
row, and write back only the canonical columns. These tests exercise the
data-loss case, the value-fidelity cases, and the header normalization.
"""

from pathlib import Path
from typing import Any

import pandas as pd

VALID_PAYLOAD: dict[str, Any] = {
    "shayneCharacter": "Fox",
    "mattCharacter": "Falco",
    "winner": "Matt",
    "stocksRemaining": 2,
    "stage": "Battlefield",
}


def _write_rows(data_dir: Path, rows: list[dict[str, Any]]) -> None:
    pd.DataFrame(rows).to_csv(data_dir / "game_results.csv", index=False)


def _read_raw(data_dir: Path) -> pd.DataFrame:
    return pd.read_csv(data_dir / "game_results.csv", dtype={"match_id": "string"})


def _base_rows() -> list[dict[str, Any]]:
    return [
        {
            "datetime": "2025-12-11 21:05:18",
            "shayne_character": "Fox",
            "matt_character": "Falco",
            "winner": "Matt",
            "stocks_remaining": 2,
            "stage": "Battlefield",
            "timestamp": 1765505118.0,
            "session_id": "2025-12-11-21",
            "match_id": "addgametest01",
        },
        {
            # Row the cleaning filter would drop: missing a character
            "datetime": "2025-10-25 18:54:03",
            "shayne_character": None,
            "matt_character": "Kirby",
            "winner": "Shayne",
            "stocks_remaining": 1,
            "stage": "Smashville",
            "timestamp": 1761444843.0,
            "session_id": "2025-10-25-18",
            "match_id": "addgametest02",
        },
    ]


class TestAddGamePreservesRows:
    def test_row_missing_shayne_character_survives(
        self, client, data_dir: Path
    ) -> None:
        _write_rows(data_dir, _base_rows())
        res = client.post("/api/log_game", json=VALID_PAYLOAD)
        assert res.status_code == 200 and res.get_json()["success"]
        df = _read_raw(data_dir)
        assert len(df) == 3
        broken = df.set_index("match_id").loc["addgametest02"]
        assert pd.isna(broken["shayne_character"])
        assert broken["matt_character"] == "Kirby"
        assert broken["winner"] == "Shayne"

    def test_row_missing_matt_character_survives(self, client, data_dir: Path) -> None:
        rows = _base_rows()
        rows[1]["shayne_character"] = "Kirby"
        rows[1]["matt_character"] = None
        _write_rows(data_dir, rows)
        res = client.post("/api/log_game", json=VALID_PAYLOAD)
        assert res.status_code == 200 and res.get_json()["success"]
        df = _read_raw(data_dir)
        assert len(df) == 3
        broken = df.set_index("match_id").loc["addgametest02"]
        assert broken["shayne_character"] == "Kirby"
        assert pd.isna(broken["matt_character"])

    def test_blank_stage_stays_blank(self, client, data_dir: Path) -> None:
        rows = _base_rows()
        rows[1]["stage"] = ""
        _write_rows(data_dir, rows)
        res = client.post("/api/log_game", json=VALID_PAYLOAD)
        assert res.status_code == 200 and res.get_json()["success"]
        df = _read_raw(data_dir)
        preserved = df.set_index("match_id").loc["addgametest02"]
        assert pd.isna(preserved["stage"])
        assert "No Stage" not in set(df["stage"].dropna())

    def test_datetime_text_preserved(self, client, data_dir: Path) -> None:
        rows = _base_rows()
        # Non-padded hour: parses fine (session lookup uses _load_data) but a
        # round-trip through datetime objects would rewrite it as "09:05:18"
        rows[1]["datetime"] = "2025-12-11 9:05:18"
        _write_rows(data_dir, rows)
        res = client.post("/api/log_game", json=VALID_PAYLOAD)
        assert res.status_code == 200 and res.get_json()["success"]
        df = _read_raw(data_dir)
        preserved = df.set_index("match_id").loc["addgametest02"]
        assert preserved["datetime"] == "2025-12-11 9:05:18"

    def test_stray_column_dropped_header_canonical(
        self, client, appmod, data_dir: Path
    ) -> None:
        rows = _base_rows()
        for row in rows:
            row["notes"] = "stray"
        _write_rows(data_dir, rows)
        res = client.post("/api/log_game", json=VALID_PAYLOAD)
        assert res.status_code == 200 and res.get_json()["success"]
        with open(data_dir / "game_results.csv") as f:
            header = f.readline().strip().split(",")
        assert header == appmod.data_manager.columns

    def test_missing_canonical_column_filled_header_canonical(
        self, client, appmod, data_dir: Path
    ) -> None:
        rows = [
            {k: v for k, v in row.items() if k != "session_id"} for row in _base_rows()
        ]
        _write_rows(data_dir, rows)
        res = client.post("/api/log_game", json=VALID_PAYLOAD)
        assert res.status_code == 200 and res.get_json()["success"]
        with open(data_dir / "game_results.csv") as f:
            header = f.readline().strip().split(",")
        assert header == appmod.data_manager.columns
        assert len(_read_raw(data_dir)) == 3

    def test_empty_file_gets_header_and_row(
        self, client, appmod, data_dir: Path
    ) -> None:
        (data_dir / "game_results.csv").write_text("")
        res = client.post("/api/log_game", json=VALID_PAYLOAD)
        assert res.status_code == 200 and res.get_json()["success"]
        with open(data_dir / "game_results.csv") as f:
            header = f.readline().strip().split(",")
        assert header == appmod.data_manager.columns
        assert len(_read_raw(data_dir)) == 1
