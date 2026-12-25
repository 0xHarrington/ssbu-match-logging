/** A fighter, stage, matchup or time slot needs this many games before the site
 *  gives it a win rate or ranks it by one. Matches MIN_RATE_GAMES in
 *  backend/game_data.py. */
export const MIN_GAMES = 25;

export const hasEnough = (games: number): boolean => games >= MIN_GAMES;
