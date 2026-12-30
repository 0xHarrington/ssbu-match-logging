# Deploying to Fly.io

One Fly app, `ssbu-match-logger`, runs one machine in `ewr` and keeps its data on
a volume. Deploys are manual. CI only checks.

- **URL:** https://ssbu-match-logger.fly.dev
- **Config:** `fly.toml` and `Dockerfile`

## Deploy

From an up-to-date `main` with CI green:

```bash
fly deploy --remote-only --ha=false
```

`--ha=false` keeps it at one machine. A second one would have its own volume and
its own match log.

## Roll back

Find the image of the version you want, then deploy that image:

```bash
fly releases --image
fly deploy --ha=false --image registry.fly.io/ssbu-match-logger:deployment-<ID>
```

This changes the code only. The data on the volume stays as it is.

## Logins

The whole site is behind HTTP Basic auth. One of two secrets turns it on.

| Secret | Who gets in |
|---|---|
| `SITE_PASSWORD` | anyone with the shared password, under any username |
| `SITE_USERS` | only the listed users, each with their own password: `matt:<pw>,shayne:<pw>` |

Production uses `SITE_PASSWORD`. `SITE_USERS` wins when both are set. Either way
the username picks whose side the site shows first: `shayne` for Shayne, anything
else for Matt.

**With neither secret set, the site is open to everyone.** Set the new one before
you unset the old one.

When a login is set, a request that changes something must come from the site's own
pages, or it gets a 403. A script that posts has to send an `Origin` header that
matches the host.

## Settings

| Variable | Where | Meaning |
|---|---|---|
| `SITE_PASSWORD`, `SITE_USERS` | secret | logins, above |
| `ANTHROPIC_API_KEY` | secret | turns on `/capture`; without it `/api/vision/keyframe` answers 503 and the rest of the site works |
| `VISION_MAX_CALLS_PER_DAY` | optional | cap on model calls, 6000 by default |
| `VISION_MODEL` | optional | `claude-haiku-5-5` by default |
| `DATA_DIR`, `FLASK_DEBUG`, `PORT` | `fly.toml` | `/data`, `0`, `8080` |

Set a secret with `fly secrets set NAME='value'`. That restarts the machine.

## What's on the volume

| Path under `/data` | What it is |
|---|---|
| `game_results.csv` | the match log |
| `edit_log.csv` | every edit, delete and undo |
| `backups/` | a copy of the match log from each of the last 20 boots |
| `vision_pending.json` | capture cards waiting for a tap; they expire after 30 minutes |
| `vision/frames/` | saved frames, about the newest 2,000 |
| `vision/colour/` | colour-corrected copies, about the newest 2,000 |
| `vision/percents/` | percent timelines, the newest 5,000 |
| `vision/match_links.json` | which timeline belongs to which match |
| `vision/log.jsonl` | every read, and every confirm (with what the card said and what was logged) and discard |

On each boot the app copies the match log to `backups/`, then fills in any missing
`match_id`, `timestamp` or `session_id`.

## Backups

Fly takes a snapshot of the volume every day and keeps it for 14 days. Together with
`backups/` that covers a bad edit or a bad deploy, but both live at Fly. Pull a copy
down now and then, under a name with the date in it, because `sftp get` won't replace
a file that's already there:

```bash
fly ssh sftp get /data/game_results.csv "game_results-$(date +%F).csv"
```

## Day to day

| Task | Command |
|---|---|
| Logs | `fly logs` |
| Releases | `fly releases` |
| A shell on the machine | `fly ssh console` |

The machine stops when nobody is using the site, and the first request after that
takes a few seconds. `fly ssh` needs it running, so open the site first. To keep it
awake, set `min_machines_running = 1` in `fly.toml`. That costs a few dollars a
month.

## Check a production build locally

This runs what the container runs, on an empty data folder:

```bash
cd frontend && npm run build && cp -r dist ../backend/static && cd ../backend
DATA_DIR=$(mktemp -d) FLASK_DEBUG=0 SITE_USERS=matt:test \
  venv/bin/gunicorn --workers 1 --threads 8 --bind 127.0.0.1:8090 app:app
```

Open http://127.0.0.1:8090 and log in as `matt` with `test`. Afterwards delete
`backend/static`, or Flask keeps serving that build.

## Set up a new app

For a second pair of players, or to start over. Each app has its own volume, so
nothing is shared. The players are still called Matt and Shayne on every page.

Work in a separate clone. `fly launch` writes the new app's name into `fly.toml`, and
every later `fly` command in that folder goes to the app named there.

```bash
fly auth login
fly launch --no-deploy --copy-config --name <app-name>
fly volumes create ssbu_data --region ewr --size 1
fly secrets set SITE_USERS='matt:<pw>,shayne:<pw>'
fly deploy --remote-only --ha=false
```

To bring an existing match log, remove the empty one the first boot made, because
`sftp put` won't replace a file:

```bash
fly ssh console -C "rm /data/game_results.csv"
fly ssh sftp shell
# in the sftp shell:
put backend/game_results.csv /data/game_results.csv
```

Check the row count with `fly ssh console -C "wc -l /data/game_results.csv"`. The app
reads the file on each request, so there's nothing to restart.
