# Charts

Every chart is plain SVG drawn at its measured width, in `frontend/src/charts/`. There
is no chart library.

- **Data.** `GET /api/game_log` returns every game in compact columns, about 19 KB
  gzipped. `GameCharts.tsx` loads it once per page. The grouping is tested TypeScript
  in `stats.ts` and `overTime.ts`, and `frame.tsx` holds the shared axes and frame.
  The damage chart and the damage stats load percent timelines instead.
- **Uncertainty.** A win rate carries its 95% range, and a note says when a difference
  isn't clear.
- **25 games.** No win rate is shown or ranked on fewer than 25 games, and a chart says
  how many it left out. The number is `MIN_RATE_GAMES` in `backend/game_data.py` and
  `MIN_GAMES` in `frontend/src/charts/minGames.ts`. Keep them equal. The damage stats
  that are counted in matches use `MIN_GAMES` too.
- **Nights** run from 6am to 6am, so a game after midnight counts with the evening
  before.
- **Colours.** Matt is green and Shayne is orange, on every chart. Shayne's marks use
  `#d65d0e` and Shayne's text `#fe8019`, because the lighter orange is hard to tell
  from the green for colour-blind readers. Numbers and names are text-coloured, with a
  coloured mark beside them. On the damage stats, grey is level.
- **Tearsheets.** Charts on `PlayerTearsheet` need literal colours and no `<image>`
  icons: html2canvas renders SVG without the page's CSS.

The damage chart has rules of its own, in [PERCENTS.md](PERCENTS.md). So do the damage
stats, in [DAMAGE-STATS.md](DAMAGE-STATS.md), where a gap has to pass a stricter test
before it is called clear.
