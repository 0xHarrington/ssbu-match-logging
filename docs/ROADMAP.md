# Roadmap

What's left to do, what's known to be wrong, and what was decided against. When
something is finished, delete it here and describe it in the document it belongs to.

## Next

1. **A whole session on a real iPhone.** Capture has only run on recordings and in a
   desktop browser. It would also show how long after a match the card is made, and
   how far the phone's clock is from the server's; the chart link depends on both
   ([PERCENTS.md](PERCENTS.md)).
2. **A second recorded night**, scored before anything is tuned on it. Every accuracy
   figure in [CAPTURE.md](CAPTURE.md) and [PERCENTS.md](PERCENTS.md) comes from one.
3. **An automatic copy of the match log somewhere other than Fly.** Today it's a manual
   download.
4. **Colours from CSS variables.** The pages hold about 340 hex colours that
   `index.css` already has names for. Players with other names, and any theme switch,
   need this first.
5. **The older pages on the typed API client** (`frontend/src/lib/api.ts`). Eleven
   files still call `fetch` with their own types, and five have their own date
   formatting.

## Opening it to other players

In this order, because each step needs the one before.

1. **SQLite instead of the CSV**, one file on the same volume. First record every API
   response against the real log and keep those as the test that nothing changed. It
   ends the rewrite of the whole file on each match and the one-worker limit.
   `match_id` becomes the primary key.
2. **Accounts.** Tables for users, rivalries, matches and sessions replace the two
   player names that are built into the columns and the code. Signing in with Discord
   or Google can stay in Flask, or move to Supabase together with the database.
3. **Public launch**: rate limits, a captcha on sign-up, error monitoring, a landing
   page, a domain and a privacy page.

Until then, a second pair of players gets an app of their own
([DEPLOY.md](DEPLOY.md)).

## Known debt

| What | Where |
|---|---|
| Backend packages with known advisories, checked 2026-12-30: flask, anyio, certifi and idna have fixed versions; pillow has one with no fix listed | `backend/requirements.txt` |
| react-router: `npm audit fix` clears two advisories, and four more are fixed only in version 7. They need a link built from someone else's text, server rendering, or a visitor slowing down their own tab, and the app does none of the first two | `frontend/package-lock.json` |
| `npm audit` counts 19 more packages, two of them critical. All are build and test tools that never reach the site | `frontend/package-lock.json` |
| Assigning a session id into an empty column warns that a later pandas will refuse it | `game_data.py` |
| Player names appear in API responses in three styles (`shayne_wins`, `shayne`, `Shayne`), while the pages think in home and away. Bugs about whose side is shown come from that seam, so convert a page completely or not at all | API and pages |
| Streaks are worked out separately in several places | `game_data.py`, `routes_players.py`, `routes_sessions.py` |
| Some responses are wrapped in `{success, …}` and some aren't | API |

## Decided against

| Idea | Why not |
|---|---|
| Position or heat maps from the video | the game's camera pans and zooms over moving scenery, so stage positions can't be recovered from it |
| Logging a capture without a tap | the rules have been scored on one night only |
| A chart library | plain SVG does all of it, and textured fills made line charts harder to read |
| Several gunicorn workers, or a managed database | the CSV's lock is inside the process, and SQLite comes first |
| Vercel, Railway or Cloudflare instead of Fly | more vendors and cross-origin requests, or a rewrite in JavaScript, for no gain at this size |
| mypy on the backend | noisy on code this heavy in pandas |
| Dates in the viewer's own timezone | both players are in one place |
| Damage strings (runs of hits close together) | the answer depends on the gap allowed between hits. On December 23, going from 1 s to 3 s takes the typical biggest string of a match from 34 to 54 points on Shayne's meter and from 32 to 55 on Matt's, so which meter has the bigger one flips. The times of rises in mid-stock have never been checked against the picture, and the meters can't show whether the player being hit could have escaped |
| Damage per stock won | the gap between the players is the win record again: on December 23 each player's figure is about 113 to 115 in matches won and 180 to 184 in matches lost |

An audit also checked these and found them safe: the fallback to `index.html` can't
serve files outside the build, and passwords are compared in constant time.

## Open questions

- A domain, if it goes public.
- Always awake for a few dollars a month, or asleep when idle as now.
- Sign-in inside Flask, or Supabase.
