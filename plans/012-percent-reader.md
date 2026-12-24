# 012 — Local percent reader and frame colour

**Stamped against:** `d1f9963` · 2026-12-24 · Step 3 of `plans/011`

## Scope

Read both damage meters ten times a second in the browser, with no model call,
and store one percent timeline per match. Correct the colours of saved frames.

Not covered: stats from the timeline (plan 011 step 4), player position,
logging a match without a confirm tap.

## Decisions (Matt, 2026-12-24)

| Decision | Choice |
|---|---|
| How percents are read | Plain computer vision, not a language model, far faster than one read per 5 s |
| Stocks | Two readings: stock icons (plan 011 step 2) and this timeline. The confirm card flags a contradiction |
| Colour | Correct the saved copy only. The frame sent to `/api/vision/keyframe` stays as filmed, because the stage references depend on it |

## Design

```mermaid
flowchart LR
  VID[Camera or video] -->|10 per s, WebGL| CROP[Red channel of both meters]
  CROP --> LOCK[meterLock\nfinds each meter]
  LOCK --> READ[percentReader\ncompares digit shapes]
  READ --> GATE[percentMonitor\nholds back soft reads]
  GATE --> TL[percentTimeline\none timeline per match]
  TL --> OUT[timelineOutbox\nsends, and retries]
  OUT --> POST[POST /api/percents\nDATA_DIR/vision/percents]
  POST --> CARD[Confirm card\nwarns on a contradiction]
  GATE -->|percents with each frame| COL[frame_colour\nlearns white]
```

- **Reading.** White, yellow, orange and red digits all look white with a black
  outline in the red channel, and the four digit slots never move. Each slot is
  compared with ten shapes by weighted correlation. An unclear digit anywhere
  gives no reading.
- **Finding the meters.** Corners dragged by finger are several pixels out and
  the reader allows two or three. Six sightings of the ones digit in one place
  settle where each meter is. Nothing is read before that. Three seconds without
  a read that can be trusted starts the search again, so a nudged phone recovers
  by itself in about five seconds.
- **Focus.** Sharp digits score 0.93 or more; wrong ones start to appear at about
  0.89. Reads are held back when the better of the two meters falls below 0.91.
  One meter alone often does in good footage, because of bright scenery.
- **Timeline.** A percent counts once it repeats; a fall must hold for a second.
  A lost stock always blanks the meter for 1.4 s or more, and the meter comes
  back at 0.0. The last stock never does: the loser's meter goes blank and the
  winner's stays for about four seconds. If both go within a second, both lost a
  stock.
- **Not watching is not the same as blank.** Only meters seen to be blank can end
  a match. Digits that show but cannot be read still rule out a lost stock, unless
  they follow a blank and stay unread for two seconds. After a hidden page, a
  moved phone or a blocked TV the same match carries on, marked `interrupted`, and
  its stock count is left open. A match makes no claim at all (`endSeen` false)
  when its end was not seen, or when unread digits leave it unclear which meter
  went blank first.
- **Card check.** `disagreement` compares the timeline with the card's own reading
  only where both are sure (`SURE`, 0.9). It never fills in a blank field.
- **Colour.** Digits are drawn white below 20%, with a black outline. The page
  sends the percents it sees with each frame, so the server knows which digits
  are white. Each colour channel is stretched until they are white and black.
  Guessing from the picture alone does not work: pale scenery around an orange
  digit passes for white. A tint under 8% is left alone.

## Results on IMG_8721.MOV

Templates come from 158 hand-read moments in 8 of the 40 matches.

| Check | Result |
|---|---|
| Fresh hand-read frames from the other matches, 147 readable | 143 right, 1 no reading, 3 wrong, each by 0.4 or less |
| Blank or covered meters, 12 | none given a number |
| Match starts and ends, whole recording | 40 of 40 matches, none extra |
| Winner's stocks against the match log | 37 of 38 right, 1 left open, none wrong |
| Every corner off by up to 16 px | always found; 794 of 882 reads right, 6 wrong |
| Match 37 as a live webcam in Chromium | 10 reads a second, right result; dragging a corner mid-match keeps one timeline |
| White banner after a knockout, 23 checked | average colour cast 10.8% filmed, 5.6% corrected; Battlefield 30% to 8% |

The one match left open is the last: the recording stops as it ends.

Simulated trouble, one random disturbance of 1.5 to 12 s in each match, 3,700
cases of each kind (about one in seven reaches the end of the match):

| Disturbance | Right | Left open | Wrong |
|---|---|---|---|
| Page hidden | 514 | 3,186 | 0 |
| Picture too soft to trust | 3,317 | 383 | 0 |
| Digits show but cannot be read | 3,231 | 461 | 8, right winner each time |
| Whole TV blocked | 650 | 3,000 | 50, right winner each time |
| One meter blocked | 6,765 of 7,400 | 578 | 57, 30 with the wrong winner |

The whole-night rows run the monitor's own logic on stored digit reads. They do
not re-run the search for the meters, because the phone never moved.

After the 147-frame check the tenths digit was made stricter (lead 0.01 to
0.025), which removes every known wrong read and turns 7 of 277 good ones into
no reading. The rules for focus, interruptions and match ends were also worked
out on this recording. A second night of footage is the fair test of all of it.

## Limits

- Never run on an iPhone. The webcam test used a desktop browser.
- The first match is joined late if it starts before the meters are found, which
  takes two to three seconds of visible percents. Its stocks are then unknown.
- A TV blocked for good, or a phone knocked far off, while one player is on the
  last stock looks exactly like both players losing a stock at once. One meter
  blocked as the match ends looks like that player going out. The card may then
  warn for no reason; it never changes what gets logged.
- One meter blocked for 1.25 s or more while it shows 0.0% counts as a lost stock.
  That is the price of counting self-destructs at 0.0%.
- Below about five reads a second more matches are left open.
- A final hit that shows for a single read is missed, so a kill percent can be
  one hit low. Two identical wrong reads in a row are believed for a second.
- Healing shows up a second late, because a fall must hold.
- Colour is right at black and white only; the colours in between are unchecked.
- The confirm card's check needs the server's match number. A timeline sent
  before the first frame is answered has none, and is stored but not compared.

Rebuild the digit shapes after adding to `backend/tools/percent_labels.json`:

```bash
cd backend && python tools/build_percent_templates.py ~/Dev/ssbu-match-logging/data/IMG_8721.MOV
```
