# app.py
import logging

# Configure logging before any import that constructs GameDataManager at module
# level, so the constructor's INFO logs (CSV creation, backups, backfill) are
# emitted through the configured root logger.
logging.basicConfig(level=logging.INFO)

import os  # noqa: E402
from typing import Any  # noqa: E402

from flask import Flask, jsonify, send_from_directory  # noqa: E402

from auth import bp as auth_bp  # noqa: E402
from auth import (  # noqa: E402
    canonical_player,  # noqa: F401
    require_site_auth,
)
from game_data import EASTERN, GameDataManager  # noqa: F401, E402
from match_links import create_link_blueprint  # noqa: E402
from percent_timelines import (  # noqa: E402
    PercentStore,
    create_percent_blueprint,
)
from routes_charts import bp as charts_bp  # noqa: E402
from routes_matches import bp as matches_bp  # noqa: E402
from routes_players import bp as players_bp  # noqa: E402
from routes_sessions import bp as sessions_bp  # noqa: E402
from runtime import DATA_DIR, data_manager, match_links  # noqa: E402
from storage import _atomic_replace, _atomic_write_csv  # noqa: F401, E402
from vision import create_vision_service  # noqa: E402

app = Flask(__name__)

# Built frontend (vite build output) served in production; absent in dev,
# where Vite's dev server proxies /api to this app instead.
FRONTEND_DIST = os.path.join(os.path.dirname(os.path.abspath(__file__)), "static")

logger = logging.getLogger(__name__)

# Auto-logging V0 (plans/010): /api/vision/* keyframe -> extract -> confirm.
# Module-level so tests can swap vision_service.extractor for a fake.
# Percent timelines read by the capture page (plans/012) check its cards.
percent_store = PercentStore(DATA_DIR, _atomic_replace)
vision_service = create_vision_service(
    data_manager, DATA_DIR, percent_store, match_links, atomic_replace=_atomic_replace
)
app.register_blueprint(vision_service.blueprint)
app.register_blueprint(create_percent_blueprint(percent_store))
app.register_blueprint(create_link_blueprint(match_links, percent_store))

app.register_blueprint(auth_bp)
app.register_blueprint(charts_bp)
app.register_blueprint(matches_bp)
app.register_blueprint(players_bp)
app.register_blueprint(sessions_bp)

app.before_request(require_site_auth)


@app.route("/", methods=["GET"])
@app.route("/<path:path>", methods=["GET"])
def serve_frontend(path: str = "index.html") -> Any:
    """Serve the built React app (production). API routes above take precedence;
    unknown paths fall back to index.html for client-side routing."""
    if os.path.isfile(os.path.join(FRONTEND_DIST, path)):
        return send_from_directory(FRONTEND_DIST, path)
    if os.path.isfile(os.path.join(FRONTEND_DIST, "index.html")):
        return send_from_directory(FRONTEND_DIST, "index.html")
    return (
        jsonify(
            {
                "success": False,
                "message": "Frontend build not found; "
                "use the Vite dev server in development",
            }
        ),
        404,
    )


if __name__ == "__main__":
    app.run(
        debug=os.environ.get("FLASK_DEBUG", "1") == "1",
        host=os.environ.get("HOST", "127.0.0.1"),
    )
