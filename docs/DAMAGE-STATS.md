# Damage stats

`/sessions/<id>/damage` adds up the percent timelines of one session's filmed
matches. A card on the session's own page leads there. How a timeline is read, and how
it finds its logged match, is in [PERCENTS.md](PERCENTS.md).

The page opens with who was ahead, match by match. Each match is a column as tall as
the match was long, coloured from the bottom up by who was ahead on stocks, with the
fighters underneath. A dashed outline is a match that wasn't seen whole. Then come a
few sentences on where the numbers come from, and the eight stats.

## The eight stats

| Stat | What it counts |
|---|---|
| Last read before a lost stock | the last percent read before each stock was lost: the median and the middle half, by whose stock it was |
| Stock length | how many seconds each lost stock lasted, from the knockout before it or the start of the reads: the median and the middle half |
| Damage read per match | every rise on a player's own meter, in lost stocks or not, divided by the matches |
| First lead | the matches in which each player went ahead on stocks first, and how many of those matches the first leader won |
| Time ahead on stocks | the share of the time each player was ahead, and level, up to the last lost stock of each match |
| Lead changes | matches where the lead passed from one player to the other before the last knockout |
| Comebacks | matches won by the player who was first down to a last stock while the other had two or more |
| First damage | the matches in which each player's meter moved first; within a second of each other is too close to call |

The meters show whose percent rose and when, never who or what raised it. So damage is
named by the meter it was read on, and stocks by the player who lost them.

The lead is counted in stocks only. When each player loses a stock within a second of
the other, both went at the same moment and nobody led in between. The knockout that
ends a match is its result, not a lead. A match with no leader before that knockout
counts under "Nobody", and is left out when the first leader's wins are counted. If only
one player's meter ever moves, the first damage is on that player.

A player who is a stock up wins more often than not even when every stock is a coin
flip: the first leader wins 11 matches in 16, the lead changes in 1 in 4, and 3 in 16
are comebacks. Beside those three counts the page says how many matches coin flips would
give. It never splits comebacks or the first leader's wins by player, because that would
be a win rate on too few games.

## Which matches count

A timeline counts for nothing if it joined late, if it was interrupted, or if no names
were read and the sides were assumed. A match that counts is also whole when its end
was seen, the percents show who won, and the winner and stocks left don't contradict
the log.

| Stat | Matches it uses | Shown from |
|---|---|---|
| Last read, stock length | all that count | 20 lost stocks from each player |
| A matchup row under those two | all that count in that matchup | 20 of that player's lost stocks |
| Damage read per match, first lead, time ahead, lead changes, comebacks | whole ones | 25 matches |
| First damage | all that count | 25 matches |

When the end wasn't seen, the stocks lost before it count and the one in progress
doesn't. A matchup is Matt's fighter and Shayne's fighter together, and its row gives
the median with a 95% range.

| Session | What it shows |
|---|---|
| No timeline | no card on the session's page; the damage page says that no match has one |
| Every timeline left out | no card either; the damage page says how many are left out, the possible reasons, and that none remain |
| Every stat under its minimum | the columns, and the number of filmed matches with the minimums; when some are left out, also how many that leaves |
| Some stats under their minimum | those keep their name and say what they need and what the session has |
| Some timelines left out | how many, and the possible reasons; the number of filmed matches includes them, on the page and on the card. The columns don't, and their words for a screen reader say how many of the filmed matches are drawn |
| No whole match among those that count, and some stat has enough | why they aren't whole, and nothing about who won them |

## When a gap is clear

A gap between two medians, averages or shares of time is clear when both of these hold,
with every match in and with any one match left out:

1. Its 95% range is wholly on one side of zero. The range comes from redrawing the
   session's matches at random 10,000 times, as many as there are, any of them more than
   once. For matchup rows, each matchup's matches are redrawn separately. The random
   stream is fixed, so a session always gives the same numbers.
2. The range is further from zero than the reader's misses could push it. For last
   reads, 26 in 144 of the lower side's reads are assumed to be 19.6 points low, where
   that raises its median most. For damage per match, the same misses are spread over
   the matches. Times have no such allowance.

A share of matches is clear when its 95% range misses the chance value, again with every
match in and with any one left out. For first lead and first damage the chance value is
half. The three counts with a coin-flip number are tested against it in the code, but
the page doesn't call them clear or not.

A clear gap is named under its stat, or under the matchup rows it lies between. Clear
means clear for that night. Not clear means the night can't settle it, not that there is
no difference. When a player has at least two matchup rows, the page says under them
which gaps are clear, or that none is. If a player's fighters also came in blocks, it
says above the stats that a gap between two matchups is also a gap between earlier and
later in the night. With one row there is nothing to compare, and it says neither.

## What it says about the reader

A last read can be a hit short, so the page never calls it the percent a stock was lost
at. It says once, above the stats, that of 48 last reads checked by eye on December 23
six were low, usually by 15 to 18 points, and none was high, that probably about one in
six are low across that night, and that a misread can also put one high. For any other
session it adds that the session wasn't checked. The figures behind this are in
[PERCENTS.md](PERCENTS.md#how-well-it-reads).

No single stock's last read is on the page. The damage chart of each match has those.

The error rate and the largest miss come from that one recording. They are `LOW_READS`,
`OF_READS` and `LARGEST_MISS` in `resample.ts`, and the session that was checked is
`CHECKED_SESSION` in `timelineWords.ts`.

## Where it is in the code

Files without a path are in `frontend/src/charts/`.

| File | What it does |
|---|---|
| `matchReads.ts` | lost stocks, damage and the lead of one match, and whether it counts |
| `timelineStats.ts` | the eight stats, their minimums and their gaps |
| `resample.ts` | medians, ranges, the reader's allowance and the test for a clear gap |
| `sessionFacts.ts` | which matches the numbers come from, and the fighters played |
| `timelineWords.ts` | every sentence on the page |
| `timelineLayout.ts`, `timelineSpoken.ts` | where everything goes, and each chart in words for a screen reader |
| `SpreadCard.tsx`, `DamageDots.tsx`, `MatchCards.tsx`, `MatchColumns.tsx` | the charts and their cards |
| `DamageStatsCard.tsx` | the card on the session's page; a screen reader gets its title and count, not its small chart |
| `frontend/src/DamageStatsPage.tsx`, `frontend/src/hooks/useDamageStats.ts` | the page, and loading its data |

The random draws take a moment, so `useDamageStats` works the stats out once per load.
The card needs only the columns and the number of filmed matches. It calls
`sessionMatches` and `filmedCount`, which draw nothing at random.
`frontend/src/DamageStatsPage.test.tsx` checks the December 23 page for a short list of
words that say who or what caused damage, or that a last read is the percent a stock was
lost at.
