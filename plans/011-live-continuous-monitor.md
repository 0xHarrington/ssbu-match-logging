# 011 — Live continuous monitor: stage, then stocks, then percents

**Stamped against:** `9c3f57d` · 2026-12-23 · Supersedes the V1/V2 ordering in `docs/ROADMAP.md` §6

## Scope

`/capture` reads the TV continuously from a propped iPhone or iPad and reports,
in this order: the stage, each player's stocks at match end, then a percent
timeline with derived stats. Each step is scored against hand-logged matches
before the next one starts.

Not covered: player position or movement (the game camera pans and zooms),
auto-submitting without a confirm tap, any change to the match CSV schema.

## Decisions (Matt, 2026-12-23)

| Decision | Choice |
|---|---|
| Where it runs | Live in `/capture` from the start. A video file can replace the camera so a recording replays through the same code |
| Setup | Online arena, so players are identified by on-screen name tag, not by a left/right toggle |
| Test data | iPhone recordings of real sessions, scored against the rows logged by hand during them |

## Why V0 could not do this

V0 uploads a frame only after a scene change followed by 2 s of stillness, so
it never samples gameplay on purpose. Its only live run (2026-07-30, about two
minutes) produced four frames and no match. The phone was in portrait, which
left the TV about 455 px wide; the saved frame is an arena lobby read as
`results`. Its tag matching looks for "matt" and "shayne", which are not the
names an arena shows.

## Design

```mermaid
flowchart LR
  CAM[Camera or video file] --> WARP[Four-corner straighten\nWebGL, 1280x720]
  WARP -->|every 5 s| API[POST /api/vision/keyframe]
  API --> VLM[Haiku 5.5\nscreen type, names, fighters]
  API --> SM[StageMatcher\nscenery colours, local]
  SM -->|Battlefield scenery only| PL[Haiku 5.5\nplatform positions]
  VLM --> TRK[StageTracker\nmatch start/end, stage votes]
  SM --> TRK
  PL --> TRK
  TRK --> UI[Live readout]
  TRK --> ASM[MatchAssembler] --> CARD[Confirm card] --> CSV[(match log)]
```

Cost, measured on the first recording: $0.00033 per read (2,893 tokens in, 91
out, Haiku 5.5 at $0.10/M in and $0.50/M out, prices read 2026-12-23), so about
$0.85 for a 3.5 h session at one read per 5 s. Platform checks add about
$0.0002 each and stop once the stage is confirmed.

Thrown games: a match with fewer than 6 gameplay reads (about 30 s) is skipped
and never makes a confirm card, unless the camera started partway through it.
A rage quit later than that still makes a card; step 2 can catch those, because
the loser will have stocks left. Games missing from the log are expected.

## Steps

1. **Stage** (this branch, gate passed 2026-12-24). Corner calibration, straightened frames, steady
   sampling, match start/end tracking, stage votes, replay from a file with a
   JSON download. Replay never touches the confirm queue or the match log.
   *Gate:* at least 95% of matches in a recorded session get the right stage,
   and none is confirmed wrong. "Right" means the truth table below, not the
   raw log, which has mistakes of its own.
2. **Final stocks.** Read both stock counts during play and keep the last
   reading before the match ends. Map name tags to Matt and Shayne.
   *Gate:* winner and stocks match the log in at least 95% of matches.
3. **Percent timeline.** Sample the damage meters at 1 Hz or faster, clean the
   series (percent rises until a stock is lost), store one JSON file per match.
   Compare the vision model with local digit matching on the same recording.
   *Gate:* agreement with a hand-read sample of frames; target set once the
   first recording shows what is legible.
4. **Stats** from the timeline: kill percents, damage per stock, damage
   strings, first hit, lead changes, comebacks.

## First recording: 2026-12-23, 21:48:30 to 23:50:01 ET

`data/IMG_8721.MOV` in the main checkout (git-ignored, 8.6 GB, 1080p30 HEVC
HDR). The TV is about 1,270 px wide and the phone never moved, so one set of
corners fits all of it. `data/IMG_8721.truth.json` holds the corners and the
40 matches read off the picture, joined to the log by time.

- 38 logged rows fall in the recording and all 38 join to one match. Every
  winner agrees. Two logged stages were wrong and were corrected in production
  on 2026-12-24: `472b0bbdc49d` (22:43:28) Small Battlefield to Smashville, and
  `517153cad5cc` (23:01:39) Smashville to Hollow Bastion.
- Two matches have no row, both on purpose: Final Destination, Shayne's win, ending 21:49:55;
  and a 14-second Battlefield game at 23:47:30 that ended on self-destructs.
- Matches are at least 30 s apart, so 5 s sampling and the two-miss rule
  separate them.
- For step 2: `wimwam` is Matt and `Shayne` is Shayne. P1/P2 sides swap between
  matches. The game shows a large stock count ("2 - 3") after a KO, stock icons
  sit under each name, and the results screen names the winner.
- For step 3: percents are readable to the decimal. Bright stages (Battlefield,
  Hollow Bastion) wash out as the phone adjusts exposure; hit flashes hide the
  digits for a moment.

### Stage result, 2026-12-24

39 of 39 real matches right, none confirmed wrong, the thrown game skipped.
Median 5 s from match start to a confirmed stage, 35 s at worst. Each match was
left out of the references while it was scored. References from one half of the
matches also got every match in the other half right, with the two Battlefields
counted as one stage.

| Way of naming the stage | Result |
|---|---|
| Haiku, first prompt | 22 of 40 matches; Pokemon Stadium 2 read as Final Destination |
| Haiku, best of four prompt changes | 82% of sampled frames; Small Battlefield always wrong |
| Colour matcher alone | every match, but cannot separate the Battlefields |
| Colour matcher + platform heights | 39 of 39 matches |

A live camera stream is not HDR and the phone shifts its white balance, so the
session was also scored with simulated looks: ordinary colour, darker, brighter,
more vivid and warm-tinted. All 39 matches stay right in each. This is why
colour channels are levelled separately and each reference is stored twice.

Limits: one night, one camera position, two Small Battlefield matches. The
matcher returns nothing for a stage it has no frames of (Yoshi's Story and the
like), which leaves the stage blank on the card. All 641 matches logged from
2026-07-13 to 2026-12-23 were on stages it knows. Score the next recording
before adding it to the references.

Scoring a recording (about a minute and $0.50; reads are cached beside the
truth table):

```bash
# one straightened frame every 5 s, named by its second
seq 0 5 7290 | xargs -P 8 -I{} sh -c 'ffmpeg -v error -nostdin -ss {} -i IMG_8721.MOV \
  -frames:v 1 -vf "format=yuv420p,perspective=332:24:1587:34:347:777:1628:716:sense=source,scale=1280:720" \
  -q:v 3 "frames/$(printf %05d {}).jpg"'
cd backend && python tools/score_session.py FRAMES_DIR IMG_8721.truth.json
# afterwards, to teach the matcher from every recording so far
python tools/build_stage_refs.py FRAMES_1 TRUTH_1.json FRAMES_2 TRUTH_2.json
```

## Known limit until step 2

The confirm card uses the "Matt left / Matt right" switch, because the results
screen shows P1 and P2 rather than names. Sides swap between matches, so the
card has the players the wrong way round whenever the switch does not match.
Gameplay frames do show the names; step 2 should take the sides from them.

## Still open

Live use on a real iPhone, a second night of footage, and the Docker build with
Pillow and `stage_refs.npz` added.
