"""Which percent timeline belongs to which logged match."""

import json
import shutil
from pathlib import Path
from types import ModuleType
from typing import Any

import pandas as pd
import pytest

import game_data
from vision import PendingQueue

SESSION = "11111111-2222-3333-4444-555555555555"
CARD: dict[str, Any] = {
    "captureSessionId": SESSION,
    "matchNumber": 4,
    "mattSide": "left",
    "shayneCharacter": "Donkey Kong",
    "mattCharacter": "Captain Falcon",
    "winner": "Matt",
    "stocksRemaining": 2,
    "stage": "Battlefield",
}
LOGGED_FIELDS = (
    "shayneCharacter",
    "mattCharacter",
    "winner",
    "stocksRemaining",
    "stage",
)


class Phone:
    """The capture page and the session page, as far as the server can tell."""

    def __init__(self, appmod: ModuleType, client: Any, data_dir: Path) -> None:
        self.service = appmod.vision_service
        self.client = client
        self.csv = data_dir / "game_results.csv"

    def confirm(self, edits: dict[str, Any] | None = None, **card: Any) -> Any:
        item = self.service.queue.add({**CARD, **card}, None)
        final = {**{k: item[k] for k in LOGGED_FIELDS}, **(edits or {})}
        return self.client.post(f"/api/vision/pending/{item['id']}/confirm", json=final)

    def rows(self) -> pd.DataFrame:
        return pd.read_csv(self.csv, dtype=str, keep_default_na=False)

    def id_of(self, matt_character: str) -> str:
        rows = self.rows()
        return rows[rows["matt_character"] == matt_character]["match_id"].item()

    def confirm_event(self) -> dict[str, Any]:
        lines = Path(self.service.store.log_path).read_text().splitlines()
        return [e for e in map(json.loads, lines) if e["type"] == "confirm"][-1]


@pytest.fixture()
def phone(
    appmod: ModuleType, client: Any, data_dir: Path, monkeypatch: pytest.MonkeyPatch
) -> Phone:
    monkeypatch.setattr(appmod.vision_service, "queue", PendingQueue())
    for name in ("log.jsonl", "match_links.json"):
        (data_dir / "vision" / name).unlink(missing_ok=True)
    folder = Path(appmod.percent_store.folder)
    shutil.rmtree(folder)
    folder.mkdir()
    return Phone(appmod, client, data_dir)


# --- the id of the row just written ----------------------------------------


def test_the_id_is_right_when_another_match_is_logged_straight_after(
    phone: Phone, monkeypatch: pytest.MonkeyPatch
) -> None:
    real_write = game_data._atomic_write_csv

    def write_then_someone_else_logs(df: pd.DataFrame, path: str) -> None:
        other = {**df.iloc[-1], "matt_character": "Kirby", "match_id": "someoneelse1"}
        real_write(pd.concat([df, pd.DataFrame([other])], ignore_index=True), path)

    monkeypatch.setattr(game_data, "_atomic_write_csv", write_then_someone_else_logs)
    assert phone.confirm().status_code == 200
    assert phone.rows().iloc[-1]["match_id"] == "someoneelse1"
    assert phone.confirm_event()["matchId"] == phone.id_of("Captain Falcon")


def test_the_id_is_right_when_loading_the_log_drops_the_new_row(phone: Phone) -> None:
    # pandas reads "N/A" back as a missing name, and _load_data drops such rows.
    assert phone.confirm(edits={"mattCharacter": "N/A"}).status_code == 200
    assert phone.confirm_event()["matchId"] == phone.id_of("N/A")
