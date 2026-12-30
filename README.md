# Smash Bros Match Logger

A full-stack web app for tracking Super Smash Bros Ultimate matches between two
players (Shayne vs Matt). A Flask API and a React (Vite) single-page app ship as
one container, backed by CSV storage with session grouping and rich analytics.
Roughly 3,200 historical matches are already logged.

**Stack:** React 19 · react-router 6 · Vite 6 · TypeScript 5.8 ·
hand-drawn SVG charts (`frontend/src/charts/`, no chart library) ·
Space Grotesk / IBM Plex Mono type system · Flask 3.1 · gunicorn · pandas / numpy ·
deployed on Fly.io.

## System design

One container runs everything: gunicorn fronts the Flask app, which serves both
the built React bundle (with SPA fallback) and the REST API, and reads/writes a
single CSV on a persistent volume. The whole app sits behind HTTP Basic auth
until real multi-user auth ships.

```mermaid
flowchart TB
    subgraph client["Client — browser (Matt / Shayne)"]
        SPA["React 19 SPA<br/>react-router · SVG charts"]
    end

    subgraph fly["Fly.io — single container · ewr · shared-cpu-1x 512MB"]
        GU["gunicorn<br/>1 worker · 8 threads · :8080"]
        subgraph flask["Flask (app.py + blueprints)"]
            AUTH["HTTP Basic auth gate<br/>SITE_PASSWORD"]
            API["REST API<br/>/api/*"]
            STATIC["Static + SPA fallback<br/>serves built Vite bundle"]
            DM["GameDataManager<br/>in-process write lock · boot backup"]
        end
        VOL[("Persistent volume /data<br/>game_results.csv + backups/")]
    end

    SPA -->|"HTTPS + Basic auth"| GU
    GU --> AUTH
    AUTH --> API
    AUTH --> STATIC
    API --> DM
    DM --> VOL
    STATIC -.serves bundle.-> SPA
```

Build and release pipeline — CI is a gate only; deploys are manual, mirroring
the nesty deployment pattern:

```mermaid
flowchart LR
    DEV["Local dev<br/>./dev.sh — Vite :5173 + Flask :5000"] --> PUSH["git push / PR"]
    PUSH --> CI["GitHub Actions CI<br/>lint · vitest · tsc/vite build<br/>backend ruff/black/pytest · docker build"]
    CI -->|green| MERGE["merge to main"]
    MERGE --> DEPLOY["fly deploy --remote-only<br/>(manual)"]
    DEPLOY --> PROD["ssbu-match-logger.fly.dev<br/>gunicorn + /data volume"]
```

## Features

- **Session command center** (homepage): the log card comes first at every
  window size, with the live session beside or below it. Its winner buttons
  double as the scoreboard (fighter + session score), and the whole card fits in
  the top ~305px so it stays visible above an iPad keyboard in Split View.
  Layout follows the window, not the device (`hooks/layoutMode.ts`): compact
  (<720px) stacks the card over Session / Tape / All-time / History tabs under a
  slim top bar; medium (<1048px) puts the card beside those tabs with an icon
  ribbon; wide shows the full dashboard — cinematic VS scoreboard with character
  rosters and matchup history (all-time / last-50 / this-session), both following
  the fighters currently picked in the log card, plus session
  tiles, match feed, stages, and a one-click tearsheet. The sidebar expands from
  1220px (choice persisted per browser). Resizing never drops a half-entered
  match. Global all-time stats live on the All-time tab, keeping the homepage
  session-scoped. The UI is viewer-denominated: whoever logs in reads first
  everywhere, positive momentum/lead means they're ahead, and the brand accent
  takes their player color.
- **Match logging**: fighter pickers pre-filled from the most recent game, sticky
  stage, winner + stocks, and a one-tap undo in the log card's header; logging
  refreshes the dashboard in place (no full-page reload). Every fighter picker
  (log card, match editors, capture confirm cards) lists that
  player's most-played fighters first — all-time pick counts from
  `/api/characters`, ties falling back to fighter-number order — so mains sit at
  the top instead of Mario
- **Match editor**: fix mislogged matches (characters, winner, stage, stocks) or
  delete bogus rows from the session feed's see-all/edit modals; every edit,
  delete and undo is recorded in an audit log (`edit_log.csv`). New logs are
  validated with the same rules (roster, stage list, winner, stocks 1–3); bad
  input gets a 400 and writes nothing
- **Auto capture**: prop a phone or iPad sideways facing the TV on `/capture`,
  drag four rings onto the TV's corners, and it reads the game every 5 seconds.
  Each frame is straightened on the device. On the server Claude Haiku vision
  reads the screen, the names and who came first, and names the fighters from
  their portraits; local code names the stage from its colours and counts the
  stock icons. The on-screen names decide which side is Matt. 10 to 20 seconds
  after a match ends a confirm card appears with both fighters, the winner, the
  stocks left and the stage; whatever the reads did not settle is left blank,
  and nothing is logged until you approve it. Games thrown within about 30
  seconds, or quit with stocks to spare on both sides, are skipped. Pending
  cards survive a server restart or deploy
  (`DATA_DIR/vision_pending.json`), and a double tap on Confirm logs the match
  once. "Replay a video" runs a recording through the same code without logging
  anything and exports the reads as JSON. Requires the `ANTHROPIC_API_KEY`
  secret. Next steps are in `plans/011-live-continuous-monitor.md`.
- **Percent reader**: while capture runs, the page also reads both damage meters
  ten times a second on the device, with no API calls, and stores one percent
  timeline per match in `DATA_DIR/vision/percents/`. The timeline counts stocks
  on its own, and the confirm card warns when the two counts contradict each
  other. Saved frames get a colour-corrected copy that uses the white percent
  digits as reference. Design, results and limits: `plans/012-percent-reader.md`.
- **Damage chart**: confirming a capture card links the logged match to its
  percent timeline (`DATA_DIR/vision/match_links.json`; the match CSV is
  unchanged). A linked match's row gets a chart button, in the session feed,
  the see-all list and past sessions. It opens two stepped lines over a picture
  of the stage, one line per player: up with each hit, and an ✕ at the last
  percent read before each lost stock. Pointing at the plot, or tapping it, puts
  the time over the cursor and shows both players' percent and stocks left at
  that moment in panels under the plot. The percent at an ✕ can be low, because
  the hit that takes a stock is sometimes too quick to read: on the first
  recording, one night, 6 of the 48 checked were. A misread can also make it too
  high, though none of the 48 was. A timeline that joined late, was interrupted,
  or did not see the end says so and claims less. Deleting or undoing a match
  drops its link.
- **Session tracking**: games auto-group into sessions (a 4+ hour gap starts a
  new one)
- **Statistics dashboard**: H2H tug of war (all-time against the last 50), the
  running score over every game, rolling and monthly win rates, how games end by
  stocks, tilt and fatigue, matchup grid, games by month, day/time grid, hourly
  rates, and stage edge (win rate against what the matchups played there predict)
- **25-game minimum**: nothing shows or is ranked by a win rate from fewer than 25
  games, and charts say how many they left out. The number lives in
  `backend/game_data.py` (`MIN_RATE_GAMES`) and `frontend/src/charts/minGames.ts`
- **Per-player stats**: rolling and monthly win rates, day/time grid and hourly
  rates filterable by fighter, a ranked fighter list, stage stats, tearsheets.
  `/api/users/<name>/…` accepts any
  casing of `matt`/`shayne` and 404s unknown names; the sidebar Tearsheets link
  opens the logged-in player's own tearsheet
- **Character analytics**: roster ranked by win rate with S/A/B/C tier badges,
  each player's fighters with 95% ranges, per-character matchup/stage/usage detail
- **Session history**: a calendar of every night played, margin per session,
  game-by-game story of each session, session comparison,
  and a shareable PNG session tearsheet. Copy and Download work on both
  tearsheets (sub-pixel gradient hairlines are stripped before the html2canvas
  render; the clipboard write starts inside the click for Safari/iOS)
- **Consistent design language**: every interior page shares the redesign's shell,
  type system, and charts (shared primitives in `components/ui.tsx`)
- **Local CSV storage**: timestamped entries with an automatic backup on each
  boot; every rewrite is atomic (temp file + fsync + `os.replace`), so a stop
  mid-write can't truncate the match file
- **Dark UI**: Gruvbox palette, elevated with a Space Grotesk / IBM Plex Mono type
  system; responsive shell (sidebar / icon ribbon / top bar + drawer)

## Live deployment (Fly.io)

Production is a single Fly.io app in `ewr` serving the API and the built frontend
from one container, gated by HTTP Basic auth. Per-user logins come from the
`SITE_USERS` secret (`fly secrets set SITE_USERS="matt:<pw>,shayne:<pw>"`); the
logged-in username picks whose view the UI denominates. The legacy `SITE_PASSWORD`
secret (any username + shared password) still works when `SITE_USERS` is unset.
Match data lives on a persistent volume (`DATA_DIR=/data`), never in the image,
with 14-day volume snapshots plus a boot-time CSV backup.

- **URL**: `https://ssbu-match-logger.fly.dev` (log in as `matt` or `shayne`)
- **Deploy**: `fly deploy --remote-only --ha=false`
- **Full runbook** (first deploy, seeding data, rollback, backups): [docs/DEPLOY.md](docs/DEPLOY.md)
- **Roadmap** (public-launch plan, data-layer migration): [docs/ROADMAP.md](docs/ROADMAP.md)

Scale-to-zero is on (`min_machines_running = 0`): the machine sleeps when idle and
cold-starts in a few seconds on the first request — right for a bursty session logger.

## Local setup

1. Clone the repository:

   ```bash
   git clone https://github.com/0xHarrington/ssbu-match-logging.git
   cd ssbu-match-logging
   ```

2. Set up the backend:

   ```bash
   python3 -m venv backend/venv
   source backend/venv/bin/activate  # Windows: backend\venv\Scripts\activate
   pip install -r backend/requirements.txt
   ```

3. Set up the frontend:

   ```bash
   cd frontend && npm install && cd ..
   ```

4. Run both servers (uses `nvm` if available, otherwise falls back to system
   Node with a warning):

   ```bash
   ./dev.sh
   ```

   - Backend: http://127.0.0.1:5000
   - Frontend: http://localhost:5173

   Or run them separately — **backend must run from `backend/`** so CSV and config
   paths resolve:

   ```bash
   source backend/venv/bin/activate
   cd backend && python3 app.py     # terminal 1
   cd frontend && npm run dev        # terminal 2
   ```

## Project structure

```
backend/
  app.py                # Flask app: wires blueprints, auth hook, vision, SPA fallback
  auth.py               # Basic auth (SITE_USERS / SITE_PASSWORD), same-origin gate, /api/me
  game_data.py          # GameDataManager: CSV load/append/edit, sessions, backups
  runtime.py            # DATA_DIR and the shared data_manager instance
  storage.py            # atomic file replace (_atomic_replace / _atomic_write_csv)
  routes_matches.py     # log/undo/edit/delete matches, match list, core stats
  routes_charts.py      # /api/game_log: the whole match log, compact, for the charts
  routes_players.py     # characters + per-player (/api/users/<name>/…) endpoints
  routes_sessions.py    # sessions, head-to-head, advanced metrics, tearsheet data
  vision.py             # auto-capture: frame extraction + pending confirm queue
  vision_prompt.py      # auto-capture: prompts and output schemas
  stage_matcher.py      # auto-capture: stage from scenery colours + platform heights
  stage_refs.npz        # labelled 16x9 thumbnails the matcher compares against
  stock_reader.py       # auto-capture: counts stock icons, works out how a match ended
  match_tracker.py      # auto-capture: match start/end, votes, when a match is settled
  match_card.py         # auto-capture: who is on which side, and the confirm card
  percent_timelines.py  # auto-capture: stores percent timelines, checks stock counts
  match_links.py        # auto-capture: which timeline belongs to a logged match
  frame_colour.py       # auto-capture: colour-corrected copies of saved frames
  tools/                # build stage_refs.npz and the digit shapes; score a session
  characters.json       # character roster / metadata
  game_results.csv      # match store (dev; on the Fly volume in prod)
  .env.example          # SITE_PASSWORD, DATA_DIR, FLASK_DEBUG
frontend/src/
  App.tsx               # router (routes are code-split); wraps pages in AppShell
  session/              # Session command center: SessionPage, SessionDetails,
                        #   components/ (LogCard…), narrow/, useLogForm, format,
                        #   characterOrder (per-player fighter picker ordering)
  hooks/                # useLiveSession (derives the live session), layoutMode, useMediaQuery
  capture/              # auto-capture: TV corners, straightening, percent reader
  lib/api.ts            # typed API client (new screens); lib/stages.ts stage map
  types.ts              # shared domain types for the redesign
  StatsPage / Session*  # dashboards, session views, tearsheets
  CharacterAnalytics/Detail.tsx
  components/shell/     # AppShell (sidebar / ribbon / top bar + drawer), nav icons
  components/ui.tsx     # shared page primitives (PageColumn, Card, StatTile, TierBadge…)
  components/           # CharacterDisplay, Feedback, stats/
  charts/               # every chart. GameCharts loads /api/game_log once per page;
                        #   stats.ts + overTime.ts do the maths (tested), frame.tsx draws;
                        #   damage.ts + damageLayout.ts + Damage*.tsx: one match's damage chart
frontend/tools/         # replay-percents.mjs: percent timelines and a score from a recording
docs/DEPLOY.md          # Fly.io runbook
docs/ROADMAP.md         # public-launch roadmap
Dockerfile              # 2-stage build: Vite bundle -> Python runtime
fly.toml                # Fly config (ewr, volume mount, scale-to-zero)
.github/workflows/ci.yml
```

## Data format

Match data is stored in `game_results.csv` (on `/data` in production) with columns:

| Column | Meaning |
|---|---|
| `datetime` | match timestamp |
| `shayne_character` / `matt_character` | characters used |
| `winner` | `Shayne` or `Matt` |
| `stocks_remaining` | winner's stocks left (optional) |
| `stage` | stage name (or `No Stage`) |
| `timestamp` | Unix timestamp |
| `session_id` | session identifier, derived from time gaps |
| `match_id` | stable 12-hex match identity; backfilled idempotently at boot |

Authoritative column list: `GameDataManager.columns` in `backend/game_data.py`.

## Development notes

- `backend/venv` is gitignored; activate it before running or developing the backend.
- After adding Python deps: run `pip freeze > requirements.txt` from `backend/` and
  commit `backend/requirements.txt`.
- **Keep gunicorn at `--workers 1`**: the CSV write lock is in-process, so multiple
  workers would reintroduce lost-write races. Lift this only after the data layer
  moves to SQLite/Postgres (see [docs/ROADMAP.md](docs/ROADMAP.md)).
- CI gates every push/PR (frontend lint + vitest + `tsc` + `vite build`; backend
  `ruff check` + `black --check` over every backend module + pytest with coverage
  reporting, plus a compile/import smoke test; the Docker job builds the image
  and imports `app` and `vision` inside it). It never deploys — deploys stay
  manual.
- The Dockerfile copies `backend/*.py`, so a new backend module ships without
  touching the COPY line.

## License

MIT License — use and modify as you like.
