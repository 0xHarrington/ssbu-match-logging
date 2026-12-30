// Every sentence the page shows for the night of 2026-12-23, word for word.
import { describe, expect, it } from 'vitest';
import { DEC_23, matches, percents } from './fixtures/dec23';
import { timelineStats } from './timelineStats';
import { pageWords, type StatWords } from './timelineWords';

const words = pageWords(timelineStats(percents, matches), DEC_23, ['Matt', 'Shayne']);
if (words.kind !== 'stats') throw new Error('December 23 has enough for every stat');
const { said, stats } = words;

const RANGE =
  "The range is how far a median moves when the night's matches are redrawn at random. Matchups with fewer than 20 lost stocks aren't shown.";

describe('the page for December 23', () => {
  it('says this once, above the stats', () => {
    expect(said).toEqual([
      "These numbers come from 38 of the 69 games logged on December 23, the ones that were filmed. Matt played Captain Falcon in 34 of the 38, so Matt's numbers are mostly Falcon's.",
      "The end of two matches wasn't seen, so numbers that need a whole match use the other 36. Shayne won 20 of those and Matt 16. Matt won the two left out.",
      'In the filmed games Shayne played Snake first, then Donkey Kong, then Zero Suit Samus. A gap between two matchups is also a gap between earlier and later in the night.',
      "No gap between Matt and Shayne on this page is clear. A gap is called clear only if it holds with any one match left out and with the reader's misses counted against it.",
      'The percents were read off the video. Checked by eye, 6 of 48 last reads before a lost stock were low, usually by 15 to 18 points, and none was high. The reader was tuned on those 48; across the whole night, probably about one in six are low. A misread can also put one high.',
    ]);
  });

  it('says this of each stat', () => {
    const shown = (name: string, count: string | null, note: string, underRows: string[] = []): StatWords =>
      ({ enough: true, name, count, notes: [note], underRows });
    expect(stats).toEqual({
      lastRead: shown(
        'Last read before a lost stock', '38 matches',
        'The last percent read before each lost stock, which can be a hit short. The middle half leaves out the lowest and highest quarter.',
        [RANGE, "One gap here is clear. Shayne's last reads were about 56 points higher with Snake (34 stocks, filmed first) than with Zero Suit Samus (20 stocks, filmed last)."],
      ),
      stockLength: shown(
        'Stock length', '38 matches',
        'How long each lost stock lasted, with the countdown or the return before it included. It uses when a stock was lost, not the percent shown.',
        [RANGE, 'No gap here is clear.'],
      ),
      damagePerMatch: shown(
        'Damage read per match', '36 matches',
        "All the damage read on each player's own meter, per match, whatever caused it. A last hit the reader missed isn't in it.",
      ),
      firstLead: shown(
        'First lead', '36 matches',
        'Who went ahead on stocks first. That player won 24 of the 36; if every stock were a coin flip, it would be about 25.',
      ),
      timeAhead: shown(
        'Time ahead on stocks', '36 matches, 5,291 seconds (88 minutes)',
        'How much of the time each player was ahead on stocks, up to the last lost stock of each match.',
      ),
      leadChanges: shown(
        'Lead changes', null,
        "Matches where the lead on stocks passed from one player to the other during play. The knockout that ends a match doesn't count. Coin-flip stocks would give about 9.",
      ),
      comebacks: shown(
        'Comebacks', null,
        'Matches won by the player who was first down to a last stock, while the other still had two or more. Coin-flip stocks would give about 7.',
      ),
      firstDamage: shown(
        'First damage', '38 matches',
        'Whose meter moved first, whatever moved it. Within a second of each other is too close to call.',
      ),
    });
  });
});
