# HoopsLab

A fantasy basketball trade calculator for **Sleeper** leagues. Enter a Sleeper username to sync your league, then use:

- **Power Rankings**: each team's best legal lineup, projected over the rest of the season and split into guards, forwards and centers, with its win rate against the rest of the league.
- **Playoff Odds**: 10,000 simulations of the rest of the season on your league's real schedule: playoff, bye and title odds, your seed chances, and win/loss what-ifs for your remaining games.
- **Trade Calculator**: Team 1 vs Team 2, where Team 2 can include players from several teams (3-team trades). It shows value on each side with a consolidation adjustment, and the win-rate impact on every team involved.
- **Trade Finder**: deals that raise your win rate at a fair price, or every package that would land one specific player you target.
- **Waiver Wire**: the best free agents for your roster, ranked by weekly output added over the player you'd drop, with hot/cold form.
- **Player Values**: rest-of-season value above the best free agents in your league, with game-to-game spread, ceiling, hot/cold form and the 7-day change in value (sort by Rising / Falling).

Only Sleeper is supported for now (its API is public and needs no login). ESPN may come later.

## Run locally

```
npm install
npm run dev
```

## Deploy on Vercel

Import this repository in Vercel. It detects Vite automatically (see `vercel.json`): build command `npm run build`, output folder `dist`. There are no environment variables or servers to set up. The app runs entirely in the browser against Sleeper's public API, so the hosted site behaves exactly like the local one.

## How the model works (`src/lib/model.ts`)

- **Per-game stats**: this season's actual stats blended with Sleeper's projections. The more games played, the more weight actual stats get: `gp/(gp+8)`.
- **Games left**: the team's remaining schedule × the player's play rate × an injury discount.
- **Points leagues**: fantasy points per game use the league's own `scoring_settings`.
- **Category leagues**: z-scores per category. FG% and FT% are weighted by attempts.
- **Replacement level**: the best healthy free agents in your league.
- **Trade value**: per-game value above replacement, lightly discounted for missed games, ranked and blended with Sleeper's ADP (market consensus), then mapped through a steep rank curve so one star is worth more than several lesser players. Dynasty leagues also adjust for age. In lock-in leagues a separate average-based market value is used to judge what the other manager will accept.
- **Team projection**: greedy lineup that respects position slots. Bench players cover games starters miss at 60% efficiency.
- **Matchup odds**: normal approximation. Points leagues compare weekly scores; category leagues use the probability of winning each category.
- **Lock-in leagues** (Sleeper `game_mode: 1`, or set with the Lock-in/Totals switch): each player's week is the one game you lock. The model fetches every player's game logs to measure game-to-game spread, then values each slot as an optimal-stopping problem: with `k` games left, `V(k) = E[max(X, V(k-1))]`. It accounts for the team's games that week and the player's chance of playing. High-ceiling players gain value; steady players lose it.
- **Recent form**: each player's per-game line is nudged toward his last 6 games (weight `0.4 × n/(n+4)`). Values are computed twice, as of a week ago and as of today, to give each player a week-over-week change. Sitting out doesn't move form; only new games do.
- **Background worker**: playoff simulations and the trade finder run in a Web Worker (`src/lib/worker.ts`), so the page stays responsive on phones.
- **Playoff odds** (`simulateSeason`): pulls the remaining Sleeper schedule (`/league/{id}/matchups/{week}` up to `playoff_week_start - 1`), current records and points for. It then simulates the season 10,000 times, drawing each weekly score from the team's projection and spread and counting the live week's points so far. Seeding is by wins, with ties broken on points for. The playoff bracket is simulated too (top-two byes, two-week rounds if the league uses them). You can force a win or loss in any of your games to see how the odds move.
