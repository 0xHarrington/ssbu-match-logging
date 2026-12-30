# Smash Bros Match Logger

A web app where two players, Matt and Shayne, log their Super Smash Bros.
Ultimate matches. A phone facing the TV can fill in most of each entry by
itself. About 3,900 matches are logged as of December 2026.

One container runs everything: a Flask API that also serves the built React app,
with the matches in a CSV file on a Fly.io volume.

**Stack:** React 19, react-router 6, TypeScript 5.8, Vite 6, SVG charts drawn
without a chart library, Flask 3.1, pandas, gunicorn, Fly.io.

```mermaid
flowchart TB
    subgraph client["Browser"]
        SPA["React app"]
        CAP["/capture on a phone<br/>straightens the TV picture, reads percents"]
    end
    subgraph fly["Fly.io, one machine in ewr"]
        GU["gunicorn<br/>1 worker, 8 threads"]
        subgraph flask["Flask"]
            AUTH["Basic auth and same-origin check"]
            API["/api/*"]
            STATIC["Built React app"]
            VIS["/api/vision/*, /api/percents"]
            DM["GameDataManager<br/>one write lock"]
        end
        VOL[("Volume /data")]
    end
    HAIKU["Claude Haiku"]
    SPA --> GU
    CAP --> GU
    GU --> AUTH
    AUTH --> API
    AUTH --> STATIC
    AUTH --> VIS
    VIS --> HAIKU
    API --> DM
    VIS -->|after a confirm tap| DM
    VIS -->|frames, timelines| VOL
    DM --> VOL
```

| Document | What it covers |
|---|---|
| [docs/DEPLOY.md](docs/DEPLOY.md) | Fly.io: first deploy, routine deploys, rollback, backups, logins |
| [docs/CAPTURE.md](docs/CAPTURE.md) | How `/capture` turns a filmed TV into a confirm card, and how to score it |
| [docs/PERCENTS.md](docs/PERCENTS.md) | The damage meter reader, what it gets wrong, and the damage chart |
| [docs/DAMAGE-STATS.md](docs/DAMAGE-STATS.md) | The damage stats of a session: what each one counts, and when a gap is clear |
| [docs/CHARTS.md](docs/CHARTS.md) | Rules every chart follows |
| [docs/ROADMAP.md](docs/ROADMAP.md) | What's next, known debt, and what was decided against |

## Features

- **Session page** (`/`): the log card, next to the live session's score, matchup
  history, match feed and stages. The fighters start as the last game's and the
  stage stays put, so a rematch takes a winner, a stock count and one tap. The
  layout follows the window's width, not the device
  (`frontend/src/hooks/layoutMode.ts`).
- **Your side first**: the logged-in player reads first on every page, and a
  positive number means they're ahead.
- **Match editor**: fix or delete any logged match. Edits, deletes and undos are
  recorded in `edit_log.csv`.
- **Auto capture** (`/capture`): prop a phone or iPad sideways facing the TV and
  drag four rings onto the TV's corners. 10 to 20 seconds after a match ends, a
  card appears with the fighters, winner, stocks left and stage. Anything the
  reads didn't settle is blank, and nothing is logged until someone taps Confirm.
- **Damage chart**: a match logged from a capture card gets a chart button on its
  row. It shows both players' percent through the match, with an ✕ at the last
  percent read before each lost stock.
- **Damage stats** (`/sessions/<id>/damage`): one session's filmed matches added
  up, from a card on that session's page. It shows the last percent read before a
  lost stock, how long stocks lasted, who led and for how long, lead changes and
  comebacks. Each stat needs 20 lost stocks from each player or 25 matches.
- **Statistics** (`/stats`), **characters** (`/characters`), **player pages**
  (`/users/<name>`) and **sessions** (`/sessions`): win rates over time, matchup
  grid, how games end, tilt and fatigue, day and hour, stage edge, a session
  calendar and a comparison of two sessions. No win rate is shown for fewer than
  25 games.
- **Tearsheets**: a session or a player on one page, to copy or download as a PNG.

A session is a run of games with no gap longer than 4 hours.

## Local setup

You need Python 3.12 or newer and Node 22 or newer.

```bash
git clone https://github.com/0xHarrington/ssbu-match-logging.git
cd ssbu-match-logging
python3.12 -m venv backend/venv
backend/venv/bin/pip install -r backend/requirements-dev.txt
./dev.sh
```

`dev.sh` installs the frontend's packages the first time, then starts the API on
http://127.0.0.1:5000 and the site on http://localhost:5173. It uses `nvm` when
there is one. If the API can't import numpy, `backend/venv` was made with another
Python or for another kind of chip: delete it and make it again. The app creates an
empty `backend/game_results.csv` on first run. Without a login configured, every
request counts as Matt; `DEV_USER=shayne` switches sides.

To start them separately, run the API from `backend/`, because it looks for its
files there:

```bash
cd backend && venv/bin/python app.py    # terminal 1
cd frontend && npm run dev              # terminal 2
```

Settings are environment variables, listed in `backend/.env.example`. Nothing
loads that file for you.

## Tests

```bash
(cd backend && venv/bin/python -m pytest tests -q)
(cd backend && venv/bin/ruff check *.py tests/ && venv/bin/black --check *.py tests/)
(cd frontend && npm test && npm run lint && npm run build)
```

CI runs all of these on every push to `main` and every pull request. It also
builds the Docker image and imports the app inside it. It never deploys.

## Layout

```
backend/
  app.py                wires the blueprints together, serves the built site
  auth.py               logins, same-origin check, /api/me
  game_data.py          GameDataManager: the match log, sessions, backups
  runtime.py            DATA_DIR and the shared GameDataManager
  storage.py            atomic file writes
  routes_matches.py     log, undo, edit and delete matches; core stats
  routes_sessions.py    sessions, head to head, advanced metrics, tearsheet data
  routes_players.py     characters and per-player stats
  routes_charts.py      /api/game_log, the whole log in compact columns
  vision.py             capture: frames in, confirm cards out
  vision_prompt.py      capture: prompts and output schemas
  match_tracker.py      capture: when a match starts and ends, votes
  match_card.py         capture: who is on which side, and the card
  stage_matcher.py      capture: the stage, from its colours
  stock_reader.py       capture: stock icons, and how a match ended
  percent_timelines.py  capture: stores percent timelines, checks stock counts
  match_links.py        capture: which timeline belongs to a logged match
  frame_colour.py       capture: colour-corrected copies of saved frames
  stage_refs.npz        what stage_matcher compares against
  characters.json       the roster
  tools/                score a recording; build stage_refs.npz and the digit shapes
frontend/
  src/App.tsx           routes
  src/session/          the session page
  src/capture/          TV corners, straightening, percent reader
  src/charts/           every chart
  src/components/       app shell, shared page parts, pickers, match editor
  src/hooks/            live session data, window sizes, linked timelines, damage stats
  src/lib/              API client, stage pictures
  tools/                read the percents of a recording again and score them
```

The pages themselves (`StatsPage.tsx`, `SessionDetail.tsx` and so on) sit directly
in `frontend/src/`.

## Match log

`game_results.csv`, in `DATA_DIR`. The column list is `GameDataManager.columns`.

| Column | Meaning |
|---|---|
| `datetime` | when it was logged, US Eastern |
| `shayne_character`, `matt_character` | fighters |
| `winner` | `Shayne` or `Matt` |
| `stocks_remaining` | the winner's stocks left, 1 to 3, or empty |
| `stage` | stage name, or `No Stage` |
| `timestamp` | the same moment in Unix time |
| `session_id` | the session it belongs to |
| `match_id` | 12 hex digits that never change |

About 220 games from October and November 2025 have a Unix timestamp where the
stage should be. `/api/game_log` serves them as `No Stage`.

Keep gunicorn at one worker: the lock that protects this file lives inside the
process, so a second worker could overwrite the first one's matches.

## License

MIT. See [LICENSE](LICENSE).
