# runtime.py
import logging
import os

from game_data import GameDataManager
from match_links import MatchLinks
from storage import _atomic_replace

logger = logging.getLogger("app")


# Directory holding game_results.csv and backups/. Defaults to cwd (dev);
# set DATA_DIR=/data in production so match data lives on a persistent volume.
DATA_DIR = os.environ.get("DATA_DIR", ".")
os.makedirs(DATA_DIR, exist_ok=True)


# Initialize data manager
data_manager = GameDataManager(os.path.join(DATA_DIR, "game_results.csv"))

# Which percent timeline belongs to which match, beside the match log
match_links = MatchLinks(DATA_DIR, _atomic_replace)
