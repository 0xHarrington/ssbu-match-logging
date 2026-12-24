# 012 — Local percent reader and frame colour

**Stamped against:** `6ff5c95` · 2026-12-24 · Step 3 of `plans/011`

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
  READ --> GATE[percentMonitor\nholds back blurry reads]
  GATE --> TL[percentTimeline\none timeline per match]
  TL --> POST[POST /api/percents\nDATA_DIR/vision/percents]
  POST --> CHECK[compare_stocks]
```

- **Reading.** White, yellow, orange and red digits all look white with a black
  outline in the red channel, and the four digit slots never move. Each slot is
  compared with ten shapes by weighted correlation. An unclear digit anywhere
  gives no reading.
- **Finding the meters.** Corners dragged by finger are several pixels out and
  the reader allows two or three. Six sightings of the ones digit in one place
  settle where each meter is. Nothing is read before that.
- **Focus.** The median match of the last 30 tenths digits is 0.93 or more on
  sharp footage at any TV size. Below 0.91 reads are held back and the page says
  so. Wrong digits start to appear at about 0.89.
- **Timeline.** A percent counts once it repeats; a fall must hold for a second.
  A return to 0.0 is a lost stock. The last stock never returns to 0.0: the
  loser's meter goes blank and the winner's stays for about four seconds. If
  both go within a second, both lost a stock.
- **Colour.** At the start of each stock the digits are drawn white with a black
  outline. Each colour channel is stretched until they are white and black. The
  match timer is no use as a reference: its thin strokes pick up the scenery's
  colour.

## Results on IMG_8721.MOV

Templates come from 158 hand-read moments in 8 of the 40 matches.

| Check | Result |
|---|---|
| Fresh hand-read frames from the other matches, 147 readable | 143 right, 1 no reading, 3 wrong, each by 0.4 or less |
| Blank or covered meters, 12 | none given a number |
| Match starts and ends, whole recording | 40 of 40 matches, none extra |
| Winner's stocks against the match log | 38 of 38 |
| Every corner off by up to 16 px | always found; 794 of 882 reads right, 6 wrong |
| Match 37 as a live webcam in Chromium | 10 reads a second, right result |
| White banner after a knockout, 23 checked | average colour cast 10.8% filmed, 5.9% corrected; Battlefield 30% to 10% |

After the 147-frame check the tenths digit was made stricter (lead 0.01 to
0.025), which removes every known wrong read and turns 7 of 277 good ones into
no reading. The end-of-match rule was also designed on this recording. A second
night of footage is the fair test of both.

## Limits

- Never run on an iPhone. The webcam test used a desktop browser.
- The first match is joined late if it starts before the meters are found, which
  takes two to three seconds of visible percents. Its stocks are then unknown.
- Healing shows up a second late, because a fall must hold.
- Colour is right at black and white only. Matching the game in between needs a
  Switch screenshot of a still screen and the same screen filmed.

Rebuild the digit shapes after adding to `backend/tools/percent_labels.json`:

```bash
cd backend && python tools/build_percent_templates.py ~/Dev/ssbu-match-logging/data/IMG_8721.MOV
```
