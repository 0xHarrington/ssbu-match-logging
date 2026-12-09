"""Atomic CSV write guarantees: a mid-write crash leaves the CSV untouched."""

import os
import stat
from pathlib import Path

import pandas as pd
import pytest

VALID_LOG_GAME = {
    "shayneCharacter": "Fox",
    "mattCharacter": "Falco",
    "winner": "Matt",
    "stocksRemaining": 2,
    "stage": "Battlefield",
}


def _csv_path(data_dir: Path) -> Path:
    return data_dir / "game_results.csv"


def _tmp_names(data_dir: Path) -> list[str]:
    return [p.name for p in data_dir.iterdir() if p.name.endswith(".tmp")]


def _patch_to_csv_to_fail_midway(monkeypatch) -> None:
    """DataFrame.to_csv that writes partial output to its target, then dies."""

    def explode(self, path, *args, **kwargs):
        with open(path, "w") as f:
            f.write("datetime,shayne_character\npartial,row\n")
        raise RuntimeError("simulated crash mid-write")

    monkeypatch.setattr(pd.DataFrame, "to_csv", explode)


def _first_match_id(client) -> str:
    body = client.get("/api/matches").get_json()
    assert body["success"] and body["matches"]
    return body["matches"][0]["match_id"]


class TestFailedWriteLeavesCsvIntact:
    def test_log_game(self, client, monkeypatch, data_dir: Path) -> None:
        before = _csv_path(data_dir).read_bytes()
        _patch_to_csv_to_fail_midway(monkeypatch)
        client.post("/api/log_game", json=VALID_LOG_GAME)
        assert _csv_path(data_dir).read_bytes() == before
        assert _tmp_names(data_dir) == []

    def test_undo_last_game(self, client, monkeypatch, data_dir: Path) -> None:
        before = _csv_path(data_dir).read_bytes()
        _patch_to_csv_to_fail_midway(monkeypatch)
        client.post("/api/undo_last_game")
        assert _csv_path(data_dir).read_bytes() == before
        assert _tmp_names(data_dir) == []

    def test_update_match(self, client, monkeypatch, data_dir: Path) -> None:
        match_id = _first_match_id(client)
        before = _csv_path(data_dir).read_bytes()
        _patch_to_csv_to_fail_midway(monkeypatch)
        client.put(f"/api/matches/{match_id}", json={"winner": "Shayne"})
        assert _csv_path(data_dir).read_bytes() == before
        assert _tmp_names(data_dir) == []

    def test_delete_match(self, client, monkeypatch, data_dir: Path) -> None:
        match_id = _first_match_id(client)
        before = _csv_path(data_dir).read_bytes()
        _patch_to_csv_to_fail_midway(monkeypatch)
        client.delete(f"/api/matches/{match_id}")
        assert _csv_path(data_dir).read_bytes() == before
        assert _tmp_names(data_dir) == []


class TestModePreserved:
    def test_log_game_keeps_file_mode(self, client, data_dir: Path) -> None:
        os.chmod(_csv_path(data_dir), 0o640)
        res = client.post("/api/log_game", json=VALID_LOG_GAME)
        assert res.status_code == 200
        assert stat.S_IMODE(_csv_path(data_dir).stat().st_mode) == 0o640


class TestAtomicReplace:
    def test_successful_write_replaces_content(self, appmod, tmp_path: Path) -> None:
        target = tmp_path / "data.csv"
        target.write_text("old\n")
        appmod._atomic_replace(str(target), lambda t: Path(t).write_text("new\n"))
        assert target.read_text() == "new\n"
        assert _tmp_names(tmp_path) == []

    def test_failing_write_leaves_original(self, appmod, tmp_path: Path) -> None:
        target = tmp_path / "data.csv"
        target.write_text("original\n")

        def bad(_tmp: str) -> None:
            raise RuntimeError("boom")

        with pytest.raises(RuntimeError):
            appmod._atomic_replace(str(target), bad)
        assert target.read_text() == "original\n"
        assert _tmp_names(tmp_path) == []

    def test_new_file_gets_0644(self, appmod, tmp_path: Path) -> None:
        target = tmp_path / "fresh.csv"
        appmod._atomic_replace(str(target), lambda t: Path(t).write_text("x\n"))
        assert stat.S_IMODE(target.stat().st_mode) == 0o644


class TestNoBareWritesRemain:
    def test_app_has_no_in_place_csv_writes(self) -> None:
        for module in Path(__file__).resolve().parents[1].glob("*.py"):
            source = module.read_text()
            assert "to_csv(self.csv_path" not in source
