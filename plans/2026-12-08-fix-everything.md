# Fix-everything batch — 2026-12-08

Source of truth for each unit below. Findings come from a read-only survey on
2026-12-08 against `main` @ `4f0399e`, plus one bug Matt reported the same day.
Before cutting a unit, run its **Drift check**. If the code no longer matches,
stop and report; don't improvise. Respect `docs/AUDIT-LEDGER.md`'s rejected
list (no SQLite migration, no whole-file-rewrite redesign, no `@remix-run/router`
churn).

Backend test command (fresh worktree; the checked-in `backend/venv` is x86_64
and must not be used):
`cd backend && uv venv -q .venv && uv pip install -q -p .venv -r requirements-dev.txt && .venv/bin/python -m pytest tests/ -q`
Frontend: `cd frontend && npm ci --silent && npx tsc -b && npx vitest run && npm run lint`
Baselines on 2026-12-08: pytest 65 passed; vitest 31 passed (27 + 4 from U0); eslint 0 errors / 16 warnings.

---

## U0 — Tearsheet image export (already written, uncommitted)

Branch `fix/tearsheet-clipboard`, working tree. Copy/Download on both
tearsheets failed: html2canvas 1.4.1 paints each CSS gradient into a scratch
canvas sized to the element. The 1px gradient hairlines at
`SessionTearsheet.tsx:~325/327` render at 0.998px at 90% zoom (DPR 1.8). The
scratch canvas truncates to 0 and `createPattern` throws InvalidStateError.
Fix: `frontend/src/lib/imageExport.ts` (`stripSubpixelGradients` via
`onclone`; clipboard write issued synchronously with a `Promise<Blob>` for
Safari/iOS user activation; delayed `revokeObjectURL`; inline status instead
of `alert`). Verified in Chrome locally: copy works on both pages, and the
clipboard holds a PNG. Download PNG was clicked but no file was seen in
`~/Downloads`, so download is unverified. Safari is untested.
**Action:** review the diff, commit as `fix(tearsheet): ...`, merge --no-ff to main. No council.

## U1 — Player tearsheet shows 0 wins for `matt` (USER-REPORTED, highest priority)

Confirmed: `/api/users/Matt/tearsheet` → wins 1881 / 3197; `/api/users/matt/tearsheet`
→ wins 0, losses 3197. All four `/api/users/<username>/…` routes
(`app.py:1896` stats, `2044` win-rate-timeline, `2056` heatmap, `2691` tearsheet)
compare `df["winner"] == username` case-sensitively. They also derive the
opponent as `"Matt" if username == "Shayne" else "Shayne"`, so any unknown name
yields nonsense instead of 404. The login usernames are lowercase (`matt`/`shayne`).
Also: the sidebar "Tearsheets" link (`AppShell.tsx:47`) has no `username`, and
`PlayerTearsheet.tsx:110` defaults to `'Shayne'`, not the viewer.
**Fix:** one helper `canonical_player(name) -> "Matt" | "Shayne" | None`
(case-insensitive), used by all four routes, with 404 JSON for unknown names.
Response `username` is the canonical form.
**Tests (write first):** `matt`/`MATT`/`Matt` give identical wins (non-zero on
fixture); `bob` → 404 on all four routes; the opponent is correct for each.
**Drift check:** `grep -n 'df\["winner"\] == username' backend/app.py` has hits in those four routes.
Frontend default-to-viewer is folded into U8.

## U2 — `add_game` deletes rows that are missing a character (data loss)

Confirmed by repro. `app.py:702-705`: `add_game` loads via `_load_data` (which
drops rows with an empty character), appends, and rewrites the whole CSV from
that filtered frame, with all columns, not `columns_to_save`. Update, delete,
undo and backfill already read the raw CSV to avoid this.
**Fix:** read the raw CSV, append, and save only the canonical columns, mirroring the other write paths.
**Tests:** a CSV with one row missing `shayne_character` keeps that row after
`add_game`; the column set is unchanged after `add_game`.
**Drift check:** `sed -n 690,710p backend/app.py` shows `_load_data` feeding `to_csv`.

## U3 — `log_game` has no input validation

Confirmed. `app.py:1183` and `add_game:661-671`. `winner="Nobody<script>"` and
`stage="x"` are accepted, and a missing `stocksRemaining` raises KeyError → 500.
The edit endpoint already validates through `_validate_match_updates`
(roster, `VALID_STAGES`, the Shayne/Matt winner rule).
**Fix:** validate log payloads with the same rules. Return 400 JSON with a message; never 500.
**Tests:** a bad winner, a bad stage, a missing field and out-of-range stocks each → 400, nothing written; a valid payload → 200.
Depends on U2 (same function).

## U4 — `limit` lacks a lower bound (ledger open item)

`GET /api/matches` (`api_list_matches`, ~`app.py:1556`): clamp `limit` to `>= 1`.
**Tests:** `limit=-5` and `limit=0` behave as 1 (or 400, matching `offset` handling).

## U5 — Atomic CSV writes

Plausible, not reproduced. Every `to_csv(self.csv_path)` writes in place
(`app.py` ~705, 733, 798, 824, 871, 885). A Fly stop or kill mid-write
truncates the file. **Fix:** one `_atomic_write_csv(df, path)`: write to a temp
file in the same dir, fsync, then `os.replace`. Route every write path through it.
**Tests:** a monkeypatched `to_csv` that raises midway leaves the original file
byte-identical; a grep-style test asserts no bare `to_csv(self.csv_path`
remains. Do after U2/U3 (same lines).

## U6 — Vision confirm can double-log on a double tap

Plausible. `vision.py:594-617`: `queue.get` → `add_game` → `pop`; two quick
confirms both pass `get`. **Fix:** pop-first (or check and remove under a single
lock); the second confirm gets 409/404.
**Tests:** two concurrent confirms of the same pending id → exactly one row added.

## U7 — Pending vision matches only in memory

Plausible. `vision.py:371`: the pending queue is lost on Fly scale-to-zero or
deploy. **Fix:** persist the queue to `DATA_DIR/vision_pending.json` with atomic
writes (reuse the U5 helper) and load it at startup. **Tests:** enqueue,
re-instantiate the queue from disk, and the item is present; confirm removes it from disk.
Do after U6 (same code).

## U8 — CSRF: cross-site POST can undo or discard games (SECURITY)

Plausible. `app.py:1440` `/api/undo_last_game` and `vision.py:650` discard are
body-less POSTs with no Origin check. Browsers resend cached Basic-auth
credentials, so a cross-site form can delete the latest match. Undo is not
written to `edit_log.csv`. JSON endpoints are protected only by Flask's 415.
**Fix:** in `require_site_auth`, for non-GET/HEAD/OPTIONS, require an
`Origin` (or `Referer`) whose host matches the request host. Reject with 403.
Log undo to `edit_log.csv`. The phone capture page (`/capture`) is same-origin,
so it must keep working.
**Tests:** a POST with a foreign Origin → 403 and no change; same-origin → 200;
missing Origin and Referer → 403; undo produces an edit_log row.

## U9 — CI: run the built image; lint vision.py

Confirmed. `.github/workflows/ci.yml`: the docker job builds but never runs the
image (a repeat of the vision.py-missing incident would pass), and ruff/black
cover only `app.py tests/`. **Fix:** after build, `docker run --rm -e DATA_DIR=/tmp/x <img> python -c "import app, vision"`;
extend ruff/black to `vision.py`. No test gate: in-session/delegate. Validate
locally with `docker build` if Docker is running; otherwise say it's unverified.

## U10 — Viewer migration of the remaining pages (+ U1 frontend half)

Ledger open item. `PlayerTearsheet`, `UserStats`, `SessionDetail`,
`SessionHistory`, `CharacterDetail` and `CharacterAnalytics` have no `useViewer`.
Minimum: `PlayerTearsheet` defaults `username` to `viewer.home`, and the sidebar
Tearsheets link resolves to the viewer; then denominate the other pages as
#13 did for StatsPage (read `git show 4f0399e` for the pattern). Fix the
`no-explicit-any` warning at `PlayerTearsheet.tsx:147`.
Gate: tsc + vitest + lint (no DOM test env, so it's weak); verify with the
repo's `/verify` skill. Executor: `delegate`, or in-session for taste.

## U11 — Dependency refresh

Werkzeug 3.1.3→3.1.9 and gunicorn 23→27 (patch/minor; test-gated). **Not in
this batch without Matt's yes:** anthropic 0.117→2.x (major; `vision.py` uses
it) and pandas 2.3→3.x (breaking). Also run `uvx pip-audit -r backend/requirements.txt` and report.

## U12 — Split `backend/app.py` (2908 lines)

Last, because it touches everything. Behavior-preserving split into Flask
blueprints and modules (data manager, stats, sessions, auth). Gates: the full
suite is green at the same count, the route count is identical
(`python -c "import app; print(len(list(app.app.url_map.iter_rules())))"` before and after),
and the Dockerfile `COPY` line includes every new module (see #11). Coverage is
45%, so keep the moves mechanical. Splitting `PlayerTearsheet.tsx` (910) and
`CharacterDetail.tsx` (902) is optional; skip it if time runs short.
