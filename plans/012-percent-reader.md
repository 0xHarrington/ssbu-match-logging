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
  The one exception is the hit that takes a stock (see "The last hit before a
  knockout").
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
| Winner's stocks against the match log, meters held where they were first found | 37 of 38 right, 1 left open, none wrong |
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

## Replayed through the live path, 2026-12-29

The digit reads behind the table above were not kept, so the recording was read
again with `frontend/tools/replay-percents.mjs`, which feeds ffmpeg frames to the
page's own `PercentMonitor`, meter search included. Its reads are kept beside the
timelines.

```bash
cd frontend && node tools/replay-percents.mjs VIDEO TRUTH.json OUT_DIR 6
```

| Check | Result |
|---|---|
| Matches found | 40 of 40, none extra, in both runs |
| Winner's stocks, six pieces side by side (about 4 min) | 36 of 38 right, 2 left open, none wrong |
| Winner's stocks, one uncut pass (about 16 min) | 35 of 38 right, 3 left open, none wrong |
| Same command twice | identical timelines |
| Last read before a knockout against the picture, 48 knockouts read by eye | 32 exact, 16 low, none high; 42 exact, 6 low, none high with the rule below |
| Loser's last percent against the picture, 12 | 10 exact, 2 low by 1.2 |

- The 37 of 38 above held the meters where they were first found. Live, the
  search runs again after every match and settles a fraction of a pixel
  differently, and a digit that was just legible stops being so. Match 5 is the
  extra open one: Matt's last 62.8% shows for four seconds and is never
  accepted, because its tenths digit leads the next best by 0.009 to 0.020 and
  the reader asks for 0.025.
- Without that rule, the low knockouts are low by a median of 15.6 points and at
  most 32.8. Each is a hit that landed 0.6 s or less before the meter went blank.
  In 10 of the 16 the reader got the right number once and dropped it, because a
  percent counts only when it repeats. The rule below fixes those 10.

## The last hit before a knockout, 2026-12-29

One read of a new percent now counts when a lost stock follows it directly. All
of these must hold:

| Condition | Why |
|---|---|
| The 0.0 comes back 1.25 to 1.55 s after the read | The blank is an animation of fixed length, 1.3 s by eye in 40 of 47 knockouts. After a longer gap the digits stood a while longer, and another hit may have gone unread: that is what happened in matches 7, 14, 25 and 40 |
| It is 1 to 40 above the believed percent | All but one of 2,128 believed rises were 1.2 to 37.7. A tenths digit misread, or a first digit lost or added, falls outside |
| Its tenths digit is not an 8 | Digits still settling are often read that way. Of single rises in mid-stock, 36 of 82 ending in 8 were too high. None of the 128 others overshot, but 6 were misreads just under the settled value, such as 13.6 before 13.8 |

With two different single reads the later one counts. If the old percent is read
again, the single read is dropped. It adds a point and sets the time and percent
of a knockout that was already counted, and nothing else.

| Check | Before | After |
|---|---|---|
| Knockouts read by eye, 48 | 32 exact, 16 low, none high | 42 exact, 6 low, none high |
| Loser's last percent, 12 | 10 exact, 2 low by 1.2 | the same |
| Matches, whole recording read again | 40, none extra | 40, none extra |
| Winner's stocks | 36 right, 2 open, none wrong | the same |
| Simulated trouble, 45,600 cases on stored reads | 160 of 22,800 wrong on winner or stocks anywhere in the match, 371 of 22,800 aimed at a knockout or the end | the same, case by case |

- 21 of the 144 knockouts changed. The 11 that were not among the 48 also match
  the picture, read by someone who knew the stored values.
- Five of the six still low are low by 15.0 to 17.7 and one by 1.2. In five the
  reader never read the final number; in match 25 its one new read was 104.1,
  one hit before the last.
- The 8 rule has a cost: match 24's 197.8 was right and is left out. Without the
  rule match 27 would say 115.8 for 115.6.
- The loser's last stock is left as it was. No 0.0 follows it, so there is
  nothing to time a single read against.
- A misread that looks like a hit is believed. Of 4,720 simulated ones with one
  digit wrong, put in right after the last percent, 1,219 made the knockout too
  high, by a median of 6. None changed a winner or a stock count, and none of the
  21 changed knockouts is one.
- The limits come from the same night they were tested on, and the 48 knockouts
  are the ones the rule was fitted to. It changed 10 of those 48 but only 11 of
  the 96 not checked, so more of those are probably still low: about 26 of all
  144, nearer one in six than the 6 of 48 suggests.

## Link and chart, 2026-12-29

- **Link.** Confirming a card writes `DATA_DIR/vision/match_links.json`: match
  id to capture session, match number, Matt's side, whether the names were read
  (`sidesSure`) and when the card was queued. The id is the row that was
  written, not the last row of the log. The match CSV is unchanged.
- **Finding the timeline** happens on each read, because it can arrive after the
  card. A restarted server numbers matches from 1 again under the same session
  id, so the number alone is not enough: the timeline must have ended from 45 s
  before the card was queued to 5 s after, and one that ended before the card
  beats one that ended after. Outside that window there is no chart. The confirm
  card's warning uses the same rule.
- **Sides.** When the names were not read, the side is the page's switch.
  Swapping the two fighters on the card flips the stored side; the chart still
  says the sides were assumed.
- **Delete and undo** drop the link. An edit keeps it.
- **Chart.** `GET /api/percents/linked` lists the matches with a timeline, and
  their rows get a chart button; `GET /api/matches/<id>/percents` serves one.
  The chart calls its numbers "last read before each lost stock" and says they
  can be low, or high after a misread. A last hit that was read only once holds
  until the 0.0 is read, so that the line and the readout show it; any other
  line drops at the last read. It gives no stock count for a timeline that
  joined late or was interrupted, and no final knockout when the end was not
  seen.

## Limits

- A knockout percent can be wrong either way. 6 of the 48 checked on this
  recording, one night, were low (see above). None was high, but a misread just
  before the blank can make one so: 90.0 read once as 96.0 is stored as 96.0.
- A card queued more than 45 s after its match ended gets no chart. The window
  is set from one night's card timing and no live session.
- After a server restart mid-session the capture page's list of matches shows
  stale rows until the new count passes the old one. Timelines are labelled
  correctly.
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
- Two identical wrong reads in a row are believed for a second.
- Healing shows up a second late, because a fall must hold.
- Colour is right at black and white only; the colours in between are unchecked.
- The confirm card's check needs the server's match number. A timeline sent
  before the first frame is answered has none, and is stored but not compared.

Rebuild the digit shapes after adding to `backend/tools/percent_labels.json`:

```bash
cd backend && python tools/build_percent_templates.py ~/Dev/ssbu-match-logging/data/IMG_8721.MOV
```
