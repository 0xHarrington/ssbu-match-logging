# auth.py
import hmac
import logging
import os
from typing import Any
from urllib.parse import urlsplit

from flask import Blueprint, Response, jsonify, request

logger = logging.getLogger("app")

bp = Blueprint("auth", __name__)


# Basic-auth usernames -> canonical player names. The frontend denominates the
# whole UI around the logged-in player (their side reads first everywhere).
KNOWN_PLAYERS: dict[str, str] = {"matt": "Matt", "shayne": "Shayne"}


def canonical_player(name: str) -> str | None:
    """Canonical spelling ("Matt"/"Shayne") for any casing of a known player
    name, or None for anything else.

    Player routes accept names case-insensitively and strip surrounding
    whitespace (login usernames are lowercase), while game_results.csv
    stores the canonical spellings.
    """
    if not isinstance(name, str):
        return None
    return KNOWN_PLAYERS.get(name.strip().lower())


def _configured_users() -> dict[str, str]:
    """Per-user credentials from SITE_USERS ('user:pass,user2:pass2').

    Empty when SITE_USERS is unset (dev, or legacy SITE_PASSWORD deployments).
    Usernames are case-insensitive; passwords may contain ':' but not ','.
    """
    users: dict[str, str] = {}
    for pair in os.environ.get("SITE_USERS", "").split(","):
        pair = pair.strip()
        if ":" not in pair:
            continue
        username, password = pair.split(":", 1)
        if username.strip() and password:
            users[username.strip().lower()] = password
    return users


def _authed_username() -> str | None:
    """The verified Basic-auth username, or None if the request isn't authed.

    Three modes:
    - SITE_USERS set: username+password must match a configured user.
    - Legacy SITE_PASSWORD only: any/blank username, shared password ('' when
      no username was sent).
    - Neither (dev): every request passes as DEV_USER (default 'matt').
    """
    users = _configured_users()
    legacy_password = os.environ.get("SITE_PASSWORD")
    auth = request.authorization
    if users:
        if not auth or not auth.username or not auth.password:
            return None
        expected = users.get(auth.username.strip().lower())
        if expected is not None and hmac.compare_digest(auth.password, expected):
            return auth.username.strip().lower()
        return None
    if legacy_password:
        password = auth.password if auth else None
        if password and hmac.compare_digest(password, legacy_password):
            return (auth.username or "").strip().lower()
        return None
    return os.environ.get("DEV_USER", "matt").strip().lower()


def _same_origin(req: Any) -> bool:
    """Whether the request's Origin (or, only when absent, Referer) header
    points at this host — the browser's attestation that a state-changing
    request was made from a page we served, not a cross-site form.

    Scheme is ignored (Fly terminates TLS, so the app sees http). "null",
    an unparseable value, an empty Origin, or both headers missing count
    as cross-origin.
    """
    origin = req.headers.get("Origin")
    source = origin if origin is not None else req.headers.get("Referer")
    if not source:
        return False
    try:
        netloc = urlsplit(source).netloc
    except ValueError:
        return False
    return bool(netloc) and netloc.lower() == req.host.lower()


def require_site_auth() -> Response | tuple[Any, int] | None:
    """Gate the whole app behind HTTP Basic auth when credentials are configured.

    SITE_USERS gives per-user logins; SITE_PASSWORD is the legacy shared gate.
    Both unset in dev (no-op via _authed_username's DEV_USER fallback).

    When credentials are configured, state-changing requests must also be
    same-origin: browsers resend cached Basic-auth credentials on cross-site
    form posts, so auth alone can't tell them apart. Skipped in dev, where
    no browser-cached credentials exist to be abused.
    """
    if _authed_username() is not None:
        site_auth_configured = bool(_configured_users()) or bool(
            os.environ.get("SITE_PASSWORD")
        )
        if (
            request.method not in ("GET", "HEAD", "OPTIONS")
            and site_auth_configured
            and not _same_origin(request)
        ):
            return (
                jsonify({"success": False, "message": "Cross-site request blocked"}),
                403,
            )
        return None
    return Response(
        "Authentication required",
        401,
        {"WWW-Authenticate": 'Basic realm="ssbu-match-logger"'},
    )


@bp.route("/api/me")
def get_me():
    """Who is logged in, as the frontend's home player.

    Unknown usernames (legacy shared-password logins, dev overrides) fall back
    to Matt so the UI always has a home player.
    """
    username = _authed_username() or ""
    player = KNOWN_PLAYERS.get(username, "Matt")
    return jsonify({"success": True, "username": username, "player": player})
