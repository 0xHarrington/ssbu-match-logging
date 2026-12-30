# Auto capture

`/capture` reads the TV through a propped phone or iPad and puts up a confirm card
after each match. Nothing reaches the match log without a tap. It also reads both
damage meters, which [PERCENTS.md](PERCENTS.md) covers.

It doesn't track where players are on the stage: the game's camera pans and zooms,
and a filmed screen can't give positions back.

## Using it

1. Prop the device sideways, facing the TV, and open `/capture`.
2. Drag the four rings onto the TV's corners.
3. Check the card after each match. Fill in what's blank, then confirm or discard.

Leave it running for 20 seconds after the last match, or that match gets no card.

"Replay a video" runs a recording through the same code. It logs nothing, makes no
cards, and exports its reads as JSON.

## How it works

```mermaid
flowchart LR
  CAM[Camera or video] --> WARP[Straighten from four corners<br/>WebGL, 1280x720]
  WARP -->|every 5 s| API[POST /api/vision/keyframe]
  API --> VLM[Haiku<br/>kind of screen, names, who came first]
  API --> SM[stage_matcher<br/>scenery colours]
  SM -->|Battlefield scenery only| PL[Haiku<br/>platform heights]
  API --> SR[stock_reader<br/>stock icons]
  API -->|until settled| FI[Haiku<br/>fighters from their portraits]
  VLM --> TRK[MatchTracker<br/>start, end, votes]
  SM --> TRK
  PL --> TRK
  SR --> TRK
  FI --> TRK
  TRK --> UI[Live readout]
  TRK -->|once per match| CARD[match_card<br/>confirm card]
  CARD -->|confirm| CSV[(Match log)]
```

- **One frame is weak evidence.** Each frame adds a vote. A stage or fighter counts
  as known once it leads the runner-up by two. A match ends after two frames in a
  row without gameplay.
- **Stage.** Local code compares the scenery's colours with labelled thumbnails in
  `stage_refs.npz`. Battlefield and Small Battlefield share their scenery, so the
  model is asked where the platforms are. When this doesn't settle it, as on a stage
  with no thumbnails, the card takes the stage picked on the stage-select screen, or
  stays blank if that wasn't seen.
- **Stocks.** The three stock icons are the same picture within a match. A frame
  where all three places look alike teaches the reader that icon and its exact spot.
  Nobody plays on with zero stocks, so zero is believed only in the last frame.
- **Winner.** It comes from the stocks and from the results screen together, because
  at one frame every 5 seconds the results screen is sometimes missed.
- **Sides.** Names on the damage meters decide who is on the left. They are matched
  against `PLAYER_TAGS` in `backend/match_card.py`; add new name tags there. When no
  name can be read, the page's "Matt left / Matt right" switch decides, and the card
  says so.
- **Skipped matches.** A match with fewer than 6 gameplay frames (about 30 seconds)
  gets no card, unless the camera joined partway through. Neither does one that stops
  with two or more stocks left on both sides and no winner shown, which is a quit.
  The page lists both with the reason.
- **Waiting cards** survive a restart, expire after 30 minutes, and log a match once
  however often Confirm is tapped.

A frame costs about $0.00026, so a 3.5 hour session costs about $0.65, plus a few
cents for the fighter and platform questions. `VISION_MAX_CALLS_PER_DAY` caps it.

## How well it reads

Measured on one recording: 40 matches on 2026-12-23, filmed from one spot.

| | Right | Blank | Wrong |
|---|---|---|---|
| Stage, 39 matches | 39 | 0 | 0 |
| Winner, 37 matches with their ending filmed | 37 | 0 | 0 |
| Stocks left | 36 | 1 | 0 |
| Matt's fighter | 37 | 0 | 0 |
| Shayne's fighter | 37 | 0 | 0 |

The 40th was a game thrown after 14 seconds, and it was skipped. The stage is settled
5 seconds into a typical match and 35 at worst. The card appears 10 seconds after
play stops, 20 at worst. The blank is a match where both players fell in the last
exchange.

Each match was kept out of the stage thumbnails while it was scored. Every stage,
winner and stock count stayed right with the picture made darker, brighter and warmer.
With corners up to 7 px off no stock count was wrong, and at most two more were left
unsure.

## Limits

- One night and one camera position. The rules were worked out on the recording
  they were scored on, so a second night is the fair test.
- It hasn't been used for a whole live session on an iPhone or iPad.
- A camera started mid-match may leave the stocks blank.
- The quit rule has only been tested on made-up frames.
- Only two of the scored matches were on Small Battlefield.

## Score a recording

This takes about a minute and $0.50. Reads are cached beside the truth table, so a
second run is free. You need `ffmpeg`, `ANTHROPIC_API_KEY` and a truth table.

The first recording is `data/IMG_8721.MOV`, with `data/IMG_8721.truth.json` beside
it. Both are too big or too private for git and exist only on Matt's Mac. The truth
table holds the TV's corners (`quadPx`), the start time, and each match as read off
the picture, with the logged row it belongs to. Two of its 40 matches were left out
of the log on purpose, so their logged fields are empty.

```bash
# one straightened frame every 5 s, named by its second; the numbers are quadPx
cd data && mkdir -p frames
seq 0 5 7290 | xargs -P 8 -I{} sh -c 'ffmpeg -v error -nostdin -ss {} -i IMG_8721.MOV \
  -frames:v 1 -vf "format=yuv420p,perspective=332:24:1587:34:347:777:1628:716:sense=source,scale=1280:720" \
  -q:v 3 "frames/$(printf %05d {}).jpg"'
cd ../backend && venv/bin/python tools/score_session.py ../data/frames ../data/IMG_8721.truth.json
```

Score a new recording before teaching the matcher from it. Then rebuild the
thumbnails from every recording so far:

```bash
venv/bin/python tools/build_stage_refs.py FRAMES_1 TRUTH_1.json FRAMES_2 TRUTH_2.json
```

## Tried and dropped

| Idea | What happened |
|---|---|
| Asking the model for the stage | right in 22 of 40 matches; the best prompt got 82% of frames, and Small Battlefield always wrong |
| The winner from the results screen alone | about nine of 39 matches never gave a usable read |
| Fighters from the full frame | 72 of 76 right, against 76 of 76 from an enlarged portrait |
