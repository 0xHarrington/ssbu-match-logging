# Percent reader and damage chart

While `/capture` runs, the browser reads both damage meters ten times a second and
stores one percent timeline per match. No model is involved. A match logged from its
capture card can then be opened as a damage chart, and a session's filmed matches are
added up on a page of [damage stats](DAMAGE-STATS.md).

## Reading the meters

```mermaid
flowchart LR
  VID[Camera or video] -->|10 per s| CROP[Red channel of both meters]
  CROP --> LOCK[meterLock<br/>finds each meter]
  LOCK --> READ[percentReader<br/>compares digit shapes]
  READ --> GATE[percentMonitor<br/>holds back soft reads]
  GATE --> TL[percentTimeline<br/>one timeline per match]
  TL --> OUT[timelineOutbox<br/>sends, and retries]
  OUT --> POST[POST /api/percents]
  POST --> CARD[Confirm card<br/>warns on a contradiction]
  GATE -->|percents with each frame| COL[frame_colour<br/>learns white]
```

- **Digits.** White, yellow, orange and red digits all look white with a black outline
  in the red channel, and the four digit slots never move. Each slot is compared with
  ten shapes. One unclear digit means no reading.
- **Finding the meters.** Corners dragged by finger are several pixels out, and the
  reader allows two or three. Six sightings of the ones digit in one place settle
  where a meter is, and nothing is read before that. After 3 seconds without a
  trusted read the search starts again, so a nudged phone recovers in about five.
- **Focus.** Sharp digits score 0.93 or more, and wrong ones start to appear at about
  0.89. Reads are held back while the better of the two meters is below 0.91.
- **Rises and falls.** A percent counts once it repeats, and a fall must hold for a
  second. The exception is the hit that takes a stock, below.
- **Lost stocks.** Losing a stock blanks the meter for about 1.4 seconds, and it comes
  back at 0.0. The last stock doesn't come back: the loser's meter goes blank while
  the winner's stays for about four seconds. If both go within a second, both lost a
  stock.
- **Not watching isn't blank.** Only meters seen to be blank can end a match. After a
  hidden page, a moved phone or a blocked TV, the match carries on if the reads come
  back within 20 seconds, marked `interrupted`, with its stock count left open. After a
  longer gap it is closed with its end unseen, and what follows is a new timeline that
  joined late.

A timeline carries three flags that limit what may be said about it.

| Flag | Meaning | What isn't claimed |
|---|---|---|
| `joinedLate` | reading began partway through | stocks, because some may have gone before |
| `interrupted` | nobody was watching for a while | stocks |
| `endSeen` false | the end was missed or unclear | the winner, the last knockout, stocks at the end |

### The hit that takes a stock

That hit often lands so late that its percent is read only once before the meter goes
blank. One read counts if a lost stock follows it directly and all of these hold:

| Condition | Why |
|---|---|
| The 0.0 comes back 1.25 to 1.55 s after the read | the blank has a fixed length; a longer gap means another hit may have gone unread |
| It is 1 to 40 above the believed percent | all but one of 2,128 believed rises were 1.2 to 37.7 |
| Its tenths digit is not an 8 | digits still settling are often read that way: of single rises ending in 8, 36 of 82 were too high, against none of 128 others |

With two different single reads, the later one counts. If the old percent is read
again, the single read is dropped.

The loser's last stock gets no such check, because no 0.0 follows it.

## Two stock counts

The timeline counts stocks without looking at the stock icons. The confirm card
compares it with the count in [CAPTURE.md](CAPTURE.md) and warns when both are sure
and disagree. It never fills in a blank field or changes what gets logged.

## From card to chart

- **Link.** Confirming a card stores, in `vision/match_links.json`, the match id, the
  capture session, the match number, Matt's side, whether names were read, and when
  the card was made. The match log doesn't change. Deleting or undoing the match drops
  the link; an edit keeps it.
- **Finding the timeline.** Match numbers start again when the server restarts, so a
  timeline must also have ended from 45 s before its card to 5 s after. Outside that
  window there is no chart.
- **Sides.** When no names were read, Matt's side is the page's switch, and the chart
  says it was assumed. Swapping the two fighters on the card flips it.
- **Routes.** `GET /api/percents/linked` lists the matches that have a chart,
  `GET /api/matches/<id>/percents` serves one timeline, and
  `GET /api/sessions/<id>/percents` serves all of a session's in the order the matches
  were logged. Matches without a timeline are left out, so that list can be empty.

The chart draws one stepped line per player, with an ✕ at the last percent read
before each lost stock. Pointing at the plot, or tapping it, puts the time over the
cursor and shows both players' percent and stocks in panels underneath. With no
cursor the panels show how the match ended. `frontend/src/charts/damage.ts` decides
what may be claimed, `damageLayout.ts` does the geometry, and `DamageChart.tsx`,
`DamagePlot.tsx` and `DamagePanels.tsx` draw.

An ✕ is called the last percent read, never the percent a stock was lost at,
because the two can differ.

## How well it reads

Measured on the 40 matches of the 2026-12-23 recording, which is also the recording
the rules were worked out on.

| Check | Result |
|---|---|
| Matches found | 40 of 40, none extra |
| Winner's stocks against the log, 38 logged matches | 36 right, 2 left open, none wrong |
| Last read before a knockout, 48 checked by eye | 42 exact, 6 low, none high |
| Loser's last percent, 12 checked by eye | 10 exact, 2 low by 1.2 |
| Single frames read by hand, 147 | 143 right, 1 not read, 3 wrong by 0.4 or less |
| Blank or covered meters, 12 | none given a number |

- Five of the six low knockouts are low by 15.0 to 17.7 and one by 1.2. The 48 are the
  ones the rule was fitted to. Of all 144 knockouts about 26 are probably low, nearer
  one in six.
- The three wrong frames came before the tenths digit had to lead the next best by
  0.025. That rule removes every known wrong read, and turns 7 of 277 good ones into
  no reading.
- The stock count comes from a run in six pieces. One uncut run left 3 matches open.

With one random disturbance of 1.5 to 12 s put into each match, 3,700 times per kind:

| Disturbance | Right | Left open | Wrong |
|---|---|---|---|
| Page hidden | 514 | 3,186 | 0 |
| Picture too soft to trust | 3,317 | 383 | 0 |
| Digits show but can't be read | 3,231 | 461 | 8, right winner each time |
| Whole TV blocked | 650 | 3,000 | 50, right winner each time |
| One meter blocked (7,400 cases) | 6,765 | 578 | 57, 30 with the wrong winner |

## Limits

- A knockout percent can also be too high: a misread just before the blank that looks
  like a hit is believed.
- It has never run on an iPhone. The live test used a desktop browser.
- A first match that starts before the meters are found, which takes two to three
  seconds, counts as joined late.
- A TV blocked for good while one player is on their last stock looks like both
  players losing a stock at once. One meter blocked as the match ends looks like that
  player going out.
- One meter blocked for 1.25 s or more while it shows 0.0 counts as a lost stock.
  That is the price of counting self-destructs at 0%.
- Below about five reads a second, more matches are left open.
- Two identical wrong reads in a row are believed for a second, and healing shows up a
  second late.
- The 45 s and 5 s around a card come from one night, not a live session.
- After a server restart mid-session, the capture page's list of matches shows stale
  rows until the new count passes the old one.

## Frame colours

Saved frames get a colour-corrected copy in `vision/colour/`. Digits are drawn white
below 20%, with a black outline, and the page sends the percents it sees with each
frame, so the server knows which digits are white. Each colour channel is stretched
until they are white and black. A tint under 8% is left alone.

After a knockout the average cast on the white banner falls from 10.8% to 5.6%, over
23 checked. Only black and white are checked, not the colours in between. The stage
matcher keeps using the frame as filmed.

## Score a recording

`replay-percents.mjs` feeds a recording to the page's own reader and scores it against
the truth table described in [CAPTURE.md](CAPTURE.md). Run `score_session.py` first:
this uses the name tags it caches. Six pieces take about 4 minutes.

```bash
cd frontend && node tools/replay-percents.mjs VIDEO TRUTH.json OUT_DIR 6
```

After adding to `backend/tools/percent_labels.json`, rebuild the digit shapes:

```bash
cd backend && venv/bin/python tools/build_percent_templates.py ../data/IMG_8721.MOV
```
