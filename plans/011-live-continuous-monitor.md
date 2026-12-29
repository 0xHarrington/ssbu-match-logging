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
  API --> VLM[Haiku 5.5\nscreen type, names, who came first]
  API --> SM[StageMatcher\nscenery colours, local]
  SM -->|Battlefield scenery only| PL[Haiku 5.5\nplatform positions]
  API --> SR[stock_reader\nstock icons, local]
  API -->|until settled| FI[Haiku 5.5\nfighters from a portrait crop]
  VLM --> TRK[MatchTracker\nmatch start/end, votes, how it ended]
  SM --> TRK
  PL --> TRK
  SR --> TRK
  FI --> TRK
  TRK --> UI[Live readout]
  TRK -->|once per match| CARD[match_card\nconfirm card] --> CSV[(match log)]
```

Cost, measured on the first recording at $0.10/M in and $0.50/M out (Haiku 5.5,
prices read 2026-12-23): $0.00026 per read (2,276 tokens in, 58 out), so about
$0.65 for a 3.5 h session at one read per 5 s. The fighter and platform checks
cost about $0.00024 each and stop once they are settled, a few cents a session.

Skipped games: a match with fewer than 6 gameplay reads (about 30 s) never makes
a confirm card, unless the camera started partway through it. Neither does one
that stops with two or more stocks left on both sides and no winner shown, which
is a quit. The capture page lists both with the reason. Games missing from the
log are expected.

## Steps

1. **Stage** (PR #16, gate passed 2026-12-24). Corner calibration, straightened frames, steady
   sampling, match start/end tracking, stage votes, replay from a file with a
   JSON download. Replay never touches the confirm queue or the match log.
   *Gate:* at least 95% of matches in a recorded session get the right stage,
   and none is confirmed wrong. "Right" means the truth table below, not the
   raw log, which has mistakes of its own.
2. **Final stocks, winner and sides** (gate passed 2026-12-24). Count both
   players' stock icons through the match, take the sides from the names on the
   damage meters, and build the card when the match ends.
   *Gate:* winner and stocks match the log in at least 95% of matches, and no
   card field is wrong.
3. **Percent timeline** (built 2026-12-24, see `plans/012-percent-reader.md`). Sample the
   damage meters at 1 Hz or faster, clean the series (percent rises until a
   stock is lost), store one JSON file per match.
   Compare the vision model with local digit matching on the same recording.
   *Gate:* agreement with a hand-read sample of frames; target set once the
   first recording shows what is legible.
   Linked to the logged match and drawn as a damage chart on 2026-12-29
   (`plans/012`, "Link and chart").
4. **Stats** from the timeline: kill percents, damage per stock, damage
   strings, first hit, lead changes, comebacks.
   Not before the reader catches the hit that takes a stock: on the first
   recording, one night, the last percent read before a knockout is low in one
   of eight, down from one of three (`plans/012`, "The last hit before a
   knockout").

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
- `wimwam` is Matt and `Shayne` is Shayne. P1/P2 sides swap between matches.
- In the straightened 1280x720 picture the stock icons sit at x 329, 346 and 364,
  y 697 for player 1, and 485 px further right for player 2. The damage meters
  are 250 px wide from x 250 and x 735.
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

### Stocks, winner and sides, 2026-12-24

37 logged matches have their ending on the recording. Scored through the live
code, with a fresh read of every frame:

| Card field | Right | Blank | Wrong |
|---|---|---|---|
| Winner | 37 | 0 | 0 |
| Stocks left | 36 | 1 | 0 |
| Matt's fighter | 37 | 0 | 0 |
| Shayne's fighter | 37 | 0 | 0 |

The card appears 10 s after play stops, 20 s at worst. The blank is a match where
both players fell in the last exchange (23:43:30), so the winner's own last stock
went in the final second.

How it works, and what did not:

- The results screen alone is not enough. At one read per 5 s about nine of the
  39 matches never gave a usable read of it, and the first prompt named the wrong
  winner in three. Asking for the side with the gold number 1, which the arena
  lobby also shows, gave 91 right of 92.
- The three stock icons are the same picture within a match, so a frame where all
  three places look alike (and unlike the gaps between them) teaches the reader
  the icon and its exact spot. With corners up to 7 px off every answer stayed
  right, and at most two more were unsure.
- Nobody plays on with zero stocks, so zero is believed only in the last frame,
  and not even then if the icon was already washed out.
- Fighters: Haiku was right by majority in 72 of 76 cases on the full frame and
  in 76 of 76 on an enlarged portrait crop with answers limited to the roster.
- Stocks and winner were also scored with simulated looks (ordinary colour,
  darker, brighter, warm). Every answer stayed right.
- The percent reader counts stocks independently, from resets to 0% and blank
  meters. It agrees with the log in 37 of the 38 logged matches and leaves one
  open, so the two can check each other. The card warns when they differ.

Limits: one night, and the rules were worked out on that same night. No match in
it was quit after 30 s, so the quit rule has only been tested on made-up frames.
A camera started mid-match has no frame with three icons, so the stocks stay
blank for that match. Stopping the monitor within 10 to 20 s of the last match
loses its card. New name tags go in `PLAYER_TAGS` in `match_card.py`; when no
name can be read, the "Matt left / Matt right" switch decides and the card says
so.

## Still open

Live use on a real iPhone and a second night of footage. The first live session
also settles two things the link depends on: how long after play a card is
queued (a timeline counts as a card's only if it ended from 45 s before the
card to 5 s after), and how far the phone's clock is from the server's.
