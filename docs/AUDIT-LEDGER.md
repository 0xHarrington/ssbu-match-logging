# Audit ledger — 2026-07-14 `/improve` audit of `main` @ `40329f3`

The audit produced 10 executable plans (001–009 fixes, 010 auto-logging V0) in a
`plans/` directory, all of which were **executed and merged**:

- Plans 001–009 → squash-merged as **PR #7** (`65ac301`, "Post-redesign
  hardening"): 43 commits, 3/3 independent code-review APPROVEs, gates green
  (pytest 33/33, ruff/black clean, vitest 20/20, tsc/build clean; app.py
  coverage baseline 43%).
- Plan 010 → **PR #9** (auto-logging V0: hands-free phone capture + VLM
  extraction) + **PR #11** (docker fix), deployed.

The plan files were deleted after execution (2026-07-24). This ledger preserves
the two parts with standing value: findings that were **considered and
rejected** (so future audits don't re-litigate them) and the **open
follow-ups** that never blocked the merge.

## Open follow-ups (as of 2026-07-24)

- [x] `limit` lower-bound clamp in `GET /api/matches`: fixed in the
      2026-12-08 batch (U4).
- [x] Auto-logging V0 live-fire tuning (plan 010 step 6): dropped 2026-12-23.
      The one live run (2026-07-30) produced four frames and no match, and the
      stillness trigger it would have tuned is replaced by continuous sampling
      (`plans/011-live-continuous-monitor.md`).
- [ ] Pre-existing pandas `FutureWarning` in `_assign_missing_session_ids`
      (string assigned into an all-NaN float column) — fold into the P2 SQLite
      migration, not worth a standalone fix.
- [x] **Viewer-blind pages outside the Session screens**: all seven pages
      converted in the 2026-12-08 batch (U10). No page names a player
      literally any more except through home/away lookups.
- Note: alternating arm64/x86_64 shells in `frontend/` needs a manual
  `npm install` (rollup optional-dependency npm bug); `dev.sh` intentionally no
  longer runs `npm install` unconditionally.

## 2026-12-08 batch

Thirteen units (U0–U12) from `plans/2026-12-08-fix-everything.md`, each merged
`--no-ff` to local main before the next began. Units with a test gate ran
through delegate-council (GLM 5.3 Flash candidates, hidden spec tests, review
council, Opus judge with repair); U0, U9, U10 and U11 were done in-session.
Council spend for the batch: $3.10 on OpenRouter (including $0.13 for a U1 run
lost to a test-command bug). The plan file was deleted once everything merged.

| Unit | Merge | Tests | Notes |
|---|---|---|---|
| U0 | `8ac7d2c` | vitest 31 (27+4) | in-session; Chrome-verified copy; download unverified; Safari untested |
| U1 | `836c3f8` | pytest 83 (65+18) | council 20261208T163546-f3fb88 cand-2 accept 0 blocking $0.28; first run 161955 died on test-cmd venv bug (infra) |
| U2 | `3fcace0` | pytest 90 (83+7) | council 20261208T170341-6819a5 cand-3 accept 0 blocking $0.20; black reformat of 1 test line in-session; advisory: NA-string/float-timestamp coercion on raw read (pre-existing, shared with undo/backfill) not fixed |
| U3 | `f0dc300` | pytest 115 (90+25) | council 20261208T172740-26c7f7 cand-5, judge repair (3 blocking = same defect: unhashable character -> 500); repaired, all repros fixed, post-repair gate pass $0.33; validation lives in route so /capture unchanged |
| U4 | `de87f72` | pytest 117 (115+2) | council 20261208T175957-ea43bf cand-3 accept 0 blocking $0.10 |
| U5 | `c22d106` | pytest 126 (117+9) | council 20261208T181251-e7af4e cand-3 accept 0 blocking $0.28; advisory: characters.json still written in place at boot (only when missing) - not fixed |
| U6 | `a30d8fe` | pytest 131 (126+5) | council 20261208T185238-709f58 cand-4 accept 0 blocking $0.40; advisory: discard/TTL race between get and pop returns 409 'Already confirmed' (no double-log; retry gives 404) |
| U7 | `ff6b175` | pytest 140 (131+9) | council 20261208T193023-87bc90 cand-4, judge repair (2 blocking = same defect: deeply nested JSON -> RecursionError crashes startup); repaired, recheck fixed, gate pass $0.36 |
| U8 | `277991c` | pytest 157 (140+17) | council 20261208T200807-30d34f cand-2, judge repair (2 blocking = same strict-contract point: empty Origin fell back to Referer; not exploitable); repaired, recheck fixed, gate pass $0.31; check only when SITE_USERS/SITE_PASSWORD set (dev + existing tests send no Origin) |
| U9 | `d0b35bc` | pytest 157 (no test change) | in-session; yaml parses; ruff/black/py_compile on vision.py pass locally; docker run step UNVERIFIED (Docker not installed on this Mac); 37 routes |
| U10 | `e0cdfd3` | vitest 31; tsc clean; lint 15 warnings (was 16) | in-session (delegate aborted: wrapper resolved worktree to main checkout); verified in headless Chromium as matt and shayne on a temp DATA_DIR copy; 7 pages converted |
| U11 | `46b9a4e` | pytest 157 | in-session; Werkzeug 3.1.9, gunicorn 27.0.1; gunicorn smoke test OK; pip-audit leftovers: flask 3.1.3, anyio 4.14.2, certifi 2026.10.18, idna 3.15 (not bumped, out of scope) |
| U12 | `c59c9c7` | pytest 157 (unchanged) | council 20261208T203926-0542fe cand-1 (5/5 gate pass, 10/10 spec), judge repair (1 blocking: data_manager built before logging.basicConfig, boot INFO logs dropped); repaired, recheck fixed, gate pass $0.71; independently checked: 50/50 top-level defs AST-identical, 37 routes before and after, gunicorn smoke test OK; Dockerfile now COPY backend/*.py |

Not deployed: prod (Fly v11) predates PR #13 and this whole batch.

Advisories recorded, not fixed:

- The raw CSV read in `add_game` (U2) coerces NA-like strings to blanks and
  timestamps to floats, same as the existing undo/backfill paths.
- `characters.json` is still written in place at boot (only when missing; U5).
- A vision discard or TTL expiry racing a confirm returns 409 "Already
  confirmed" instead of 404 (no double log; U6).
- pip-audit still flags flask 3.1.2, anyio, certifi and idna (fixes in
  flask 3.1.3, anyio 4.14.2, certifi 2026.10.18, idna 3.15). U11 bumped only
  Werkzeug and gunicorn; anthropic 2.x and pandas 3.x majors stay deferred.
- The CI Docker import step (U9) has never run locally; Docker isn't installed
  on the dev Mac. First CI run on push is its test.
- Tooling: `delegate --cwd <git worktree>` edited the main checkout instead of
  the worktree (opencode resolves to the main `.git`). Don't point delegate at
  a worktree until that's fixed.

## Found in the unaudited surface (post-`40329f3`)

Bugs found in the PR #8–#10 surface the audit never covered, recorded here so
the pattern is visible to the next `/improve` run rather than just living in
git history.

| Fixed | Finding |
|---|---|
| 2026-08-03 | `StatsPage` never consumed the viewer context PR #10 introduced: three per-user fetches pinned to `/api/users/Shayne/*` plus literal Shayne-first ordering throughout, so `/stats` reported from Shayne's point of view for both users. The heatmap, stage win rates and rolling timeline are genuinely single-player views, so Matt was shown Shayne's numbers outright. Recent Form had also drifted into self-contradiction — Shayne-first labels above a viewer-aware `SplitBar` that ordered home-first. |

**Pattern worth generalizing:** the API is denominated in fixed player names
(`shayne_wins`, `{shayne, matt}`, `longest_win_streaks.Shayne` — three key
conventions for the same two players) while the UI is denominated in
home/away. Every viewer bug lives at that boundary. Converting a page means
routing all of it through lookups at that seam, not sprinkling ternaries;
a half-converted page is worse than an unconverted one because the parts
disagree with each other. The P3 two-player generalization should collapse the
API side of this seam.

## Considered and rejected (do not re-litigate)

| Verdict | Item | Reason |
|---|---|---|
| Not a bug | CSV storage, whole-file rewrite on append, single gunicorn worker | Locked decisions until P2 SQLite migration (`docs/ROADMAP.md` §3) |
| Not a bug | Two-player schema hardcoding, shared-password Basic auth, no rate limiting | Phase-gated: P3 / P3 / P6 respectively (per-user logins since shipped in PR #10; the underlying single-tenant assumption remains P3) |
| Not a bug | SPA fallback path traversal | Verified safe: raw `os.path.join` only feeds an `isfile` check; serving goes through `send_from_directory` (safe_join + 404) |
| Not a bug | Timing-unsafe password compare | Verified `hmac.compare_digest` in the auth gate |
| Not worth doing | react-router v7 migration for the `@remix-run/router` advisory | Advisory class (SSR/loader spoofing) unreachable in a plain client `BrowserRouter`; v7 is a real migration cost. All other npm-audit vulns are dev-toolchain, never bundled |
| Not worth doing | Removing `motion` (only importer: dither tooltip) | Bundle win too small to justify touching vendored code |
| Not worth doing (now) | mypy on the backend | Noisy on pandas-heavy single-file code; revisit at the P2 module split |
| Not worth doing (now) | Timezone-aware client-side date formatting | Single-locale couch app by design until P3 |
| Deferred, recorded | Six duplicate date formatters in older pages (SessionDetail/Tearsheet/History/Comparison/MatchEditorModal) | Belongs to the typed-API/older-page sweep (ROADMAP §4 backlog #2) |
| Deferred, recorded | `no-explicit-any` → error re-promotion | ROADMAP §4 backlog #2 (after typed-API sweep) |
| Deferred, recorded | Bare `/log_game` + `/matchup_stats` route removal | Aliased; remove at P3 auth cutover |
| Deferred, recorded | `requirements.in`/pip-tools split of the flat pinned freeze | Nice-to-have; P2 module split is the natural moment |
| Kept as-is | `backend/spare data/jaspy.csv` and other untracked local CSVs | Data, not code; jaspy.csv is a planned P1 seed |
| Kept as-is (default) | Dither-kit unused chart types | Pruned in the hygiene pass as optional surface reduction with an explicit revert hatch |

## Audit surface note

The audit was stamped against `40329f3`. Everything that landed after —
session UI redesign (PR #8), auto-logging (PR #9), per-user logins (PR #10) —
has **never been audited**. A future `/improve` run should target that surface;
new plans go back into `plans/` (the `.gitignore` allowlist `!plans/` is kept
for exactly this).

The bugs surfacing from it so far (see "Found in the unaudited surface" above)
are all one shape: PR #10 introduced a viewer abstraction and converted only
the screens it touched. Incomplete-migration sweeps are the highest-yield thing
to point that run at.
