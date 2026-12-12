# World Civilizations v3: bots and balance

Package P4. Bots live in `src/war/bot/`, their numbers in `data/war/rules/bots.json`, and the simulation in `scripts/war-sim.ts`.

Run it with `npm run war-sim -- [games] [players] [pace] [seed]`, for example `npm run war-sim -- 50 10 standard`. `VERBOSE=1` prints one line per game. Debug helpers: `npx tsx scripts/war-blockers.ts [games]` counts what holds bots back from each age, and `npx tsx scripts/war-trace.ts [seed] [player] [rounds]` follows one bot.

`JOBS=4 npm run war-sim -- 200` runs the games in 4 processes (same seeds, same results). `npx tsx scripts/war-seat-diag.ts [games] [seed]` prints per-seat wars, captures and growth.

## Different homelands (2026-12-12, after the integration results below)

Homelands are no longer identical: each realm has its own land and its own edge (see `DESIGN.md`, "The map"). Fairness is now "same total, different parts": `npm run war-map-check` sums each seat's land value plus edge value (`valueModel` in `data/war/rules/realms.json`) and fails beyond 5 percent from the mean; distances stay identical. The value model is a rough first filter. The simulation decides; the realm numbers were tuned over 6 rounds of 120 to 200 games.

`war-sim` now also prints each seat's end-of-game score and provinces against the table mean, and each seat's median Town and Kingdom round. Seat i plays realm i, so per seat is per realm. These are steadier than win shares: with 200 games a seat's win share has a noise of about 2 points.

Standard pace, 200 games each, old identical map (seed 5) vs new map (seeds 5 and 6):

| Metric | Old map, seed 5 | New map, seed 5 | New map, seed 6 |
|---|---|---|---|
| Seat (realm) win share | 9 to 11% | 8 to 12% | 8 to 12% |
| Seat score vs mean | -4 to +4% | -4 to +4% | -2 to +5% |
| Seat provinces vs mean | -5 to +7% | -11 to +6% | -6 to +7% |
| Median Kingdom round by seat | 44 to 51 | 44 to 54 | 44 to 51 |
| Ages Village / Town / Kingdom / Empire | 13 / 29 / 46 / 69 | 13 / 29 / 46 / 68 | 13 / 29 / 45 / 67 |
| Empire by round 75 | 58% | 58% | 59% |
| Starvation events per game | 2.7 | 3.2 | 3.8 |
| First player battle, median round | 35 | 34 | 34 |
| Capital captured | 57% | 60% | 62% |
| Ended by Throne or Domination | 47% | 53% | 55% |
| Invalid orders / unfinished games | 0 / 0 | 0 / 0 | 0 / 0 |

Per realm (new map, seed 5 then seed 6, win share and score vs mean): Ashvale 10% / 10%, -4 / -2; Brightmoor 8% / 8%, -1 / -2; Cindral 12% / 11%, +1 / +3; Duskmere 11% / 10%, 0 / -1; Embersky 9% / 12%, -3 / +3; Frosthold 10% / 10%, 0 / -2; Greywater 9% / 10%, 0 / -2; Hollowpine 11% / 8%, +4 / 0; Ironreach 11% / 9%, +1 / -1; Jadecliff 10% / 12%, +2 / +5.

Weak spots: Ashvale holds fewer provinces (-11 and -6 percent) and reaches the Kingdom later (median round 54 and 51 vs 44 to 50) but still wins its share; Brightmoor won 8% in both runs (fair share 10%); Jadecliff leads slightly on score. Starvation rose from 2.7 to 3.2 to 3.8 per game (still inside the 1 or more target). Only 10-bot Standard games were run; 2 and 3 player games always seat realms 1 to 3 and were not checked per realm.

What tuning taught: wood is worth far more than the first value model said. The first draft (Hollowpine with 5 forests, Brightmoor with 1) ran from -28 to +23 percent score by realm. Every realm now keeps at least 3 forests or an edge that makes up for it, and the model weighs wood 2, food 1.25, metal 1.25, stone 1, oil 0.75.

## Current results (integration, 2026-12-12)

10 Normal bots, Crown of Ten map. These replace the P4 tables further down, which are kept as history.

Standard pace, 200 games (seeds 5000 to 5199):

| Target (spec 17) | Wanted | Result | Status |
|---|---|---|---|
| Median round Village / Town / Kingdom / Empire | 12 / 28 / 45 / 65 or earlier | 13 / 29 / 46 / 69 | Miss, 1 to 4 rounds late |
| Bots in the Empire age by round 75 | 70% or more | 58% | Miss |
| A bot dies out before round 20 | under 5% | 0% | Met |
| Starvation events | 1 or more per game | 2.7 | Met |
| Peak military units per player, median / max | 12 to 35 / 60 or less | 23 / 35 | Met |
| First player-vs-player battle, median round | 20 to 32 | 35 | Miss by 3 rounds |
| Games with a capital captured | 70% or more | 57% | Miss (was 68% on these seeds before bots used navies, aircraft and alliances) |
| Games ended by Throne or Domination before the last round | 30% to 70% | 47% | Met |
| Unfinished games | 0 | 0 | Met |
| Highest seat win share | 20% or less | 11% (every seat 9 to 11%) | Met |
| Run time per 10-bot game | under 3 s | 2.9 s (one process) | Met, barely |
| Invalid bot orders | 0 | 0 | Met |
| Pacts signed / alliance line-ups, per game | used | 1.7 / 5.5 | Used |
| Isles held at the end, per game | used | 1.0 | Used |
| Peak ships / aircraft on the map, median | used | 11 / 14 | Used |

Standard pace, 50 games (seeds 1000 to 1049): ages 13 / 29 / 44 / 66, Empire by round 75 62%, first battle 36.5, capital captured 44%, Throne endings 48%, highest seat 16%.

Quick pace, 20 games: ages 9 / 23 / 36 / 60, capital captured 5%, every game ends at the Reckoning. Epic pace, 20 games: ages 15 / 37 / 55 / 77, capital captured 55%, 85% end by the Throne. **Both are marked experimental** in the setup screen (`experimental` in `economy.json` paces).

### What changed at integration and why

- **Seat fairness (the bug).** Seats 1 and 2 won 4 to 5% of games. Cause: a bot choosing whom to declare war on broke exact ties by player id. Two neighbours usually tie (same distance, same estimated power when their armies are out of sight), so the lower seat lost every tie: over 60 games seat 1 drew 287 war declarations against 148 to 210 for the others. Ties now use a hash of the round, the bot and the target (`tieBreak` in `planner.ts`), and targets the army walks to use a per-game salt (`options.botSalt`, a hash of the seed). Result: every seat 9 to 11% over 200 games (was 4 to 16%).
- **Library wait.** Bots waited about 6 rounds in the Town age for a library, which needs a settlement (a town hall), and the capital town hall came late. The town hall is now queued first.
- **Numbers kept** (each tried on 100 games, kept only if it helped): Normal bots attack at 55% odds (was 62%); Empire costs 170 metal and 160 gold (was 200 / 200); 10 starting stone; isle tribes cap at 4 (was 6) so a landing party of 8 can take one; airbase costs 30 stone and 60 metal (was 60 / 40) because Empire bots had metal but no stone.
- **Tried and dropped:** weighted paths through tribe camps (first battle moved to round 48), camp-first war objectives, fewer Empire needs, a bigger era discount, no stone in the Village cost, lower war ratios, a higher capital priority.
- **New bot behaviour** (numbers in `bots.json` under `navy`, `air`, `pacts`): pacts with a dangerous flank while at war; alliances against the Leader mark, or against the top scorer from round 60; a dock, 1 or 2 boats and a landing on the bot's own isle from the Kingdom age when no war is going badly; an airbase and up to 4 fighters striking the largest enemy stack in range. These cost about 10 points of "capital captured": alliances end games sooner by a shared Throne, and boats and landing parties take Command and soldiers away from the front.

### Still weak

- Capital captured 57% against 70%, Empire by round 75 58% against 70%, first battle at round 35 against 20 to 32. Bots declare war around round 24 but march 7 or more provinces through their own land and the marches before the first battle.
- Results move by about 5 points between 100-game samples; use 200 for decisions.
- The 3 s budget per game is tight.

## P4 results (history)

Standard pace, 50 games (seeds 1000 to 1049):

| Target (spec 17) | Wanted | Result | Status |
|---|---|---|---|
| Median round Village / Town / Kingdom / Empire | 12 / 28 / 45 / 65 or earlier | 14 / 29 / 47 / 69 | Miss, 1 to 4 rounds late at every age |
| Bots in the Empire age by round 75 | 70% or more | 58% | Miss |
| A bot dies out before round 20 | under 5% of games | 0% | Met |
| Starvation events | 1 or more per game | 6.1 | Met |
| Peak military units per player, median / max | 12 to 35 / 60 or less | 20 / 33 | Met |
| First player-vs-player battle, median round | 20 to 32 | 34 (all 50 games had one) | Miss by 2 rounds |
| Games with a capital captured | 70% or more | 80% | Met |
| Games ended by Throne or Domination before the last round | 30% to 70% | 48% (Throne 25, Reckoning 25) | Met |
| Unfinished games | 0 | 0 | Met |
| Run time per 10-bot game | under 3 s | 2.90 s | Met, barely (see notes) |
| Invalid bot orders | 0 | 0 | Met |

Standard pace, 200 games (seeds 5000 to 5199), for seat fairness:

| Measure | Wanted | Result |
|---|---|---|
| Highest seat win share | 20% or less | 16% (seat 10) |
| Seat win shares 1 to 10 | | 5, 4, 11, 13, 10, 7, 13, 11, 13, 16 % |
| Median ages | | 14 / 29 / 49 / 70 |
| First PvP battle median | | 33 |
| Capital captured | | 79% |
| Throne or Domination endings | | 32% |

Seats 1 and 2 win less often (5% and 4%). With 200 games that gap is larger than noise. Nobody has checked the cause yet; it may be the realm layout or seat order effects in the bot.

Quick pace (60 rounds), 20 games, after the cost change below: ages 9 / 22 / 39 / never (7% of bots reach Empire by the end), first battle 41.5, no capital captured, every game ends at the Reckoning. **Quick is not balanced**: games are too short for conquest. Before the cost change (cost scale 0.85) it was 16 / 26 / 45 / never.

Epic pace (120 rounds), 20 games: ages 16 / 37 / 55.5 / 79.5, 70% of bots in Empire by round 75, first battle 35.5, capital captured 80%, Throne 17 and Reckoning 3. Epic games end by Throne more often (85%) than the 30% to 70% band.

Results move a few rounds between runs of 10 games; use 50 or more for decisions.

## Number changes (all in JSON)

`data/war/rules/economy.json`

- `resourceAge.rare` 5 to 4. Bug fix: Empire needed rare earths, but they could only be produced in the Empire age.
- Village cost 40 food, 40 wood, 15 stone to 30 / 35 / 5.
- Town needs 14 people to 12; cost 140 food, 120 wood, 80 stone, 40 metal, 20 gold to 110 / 100 / 60 / 30 and no gold (gold only starts flowing at Village).
- Kingdom needs 26 people to 22; cost 220 / 160 / 150 / 120 / 100 to 150 food, 120 wood, 100 stone, 90 metal, 70 gold.
- Empire needs 38 people to 32, 14 provinces to 13, dropped the "10 rare earths in stock" need; cost 200 food, 250 metal, 250 gold, 60 oil, 20 rare to 180 / 200 / 200 / 50 / 15.
- Claims: base wood 10 to 8, free provinces 4 to 5, wood per extra 5 to 3, gold starts after 10 provinces (was 8), gold per extra 2 to 1.
- Quick pace cost scale 0.85 to 0.7.
- Capital yields stay at the spec values (food 3, wood 2, stone 1).

`data/war/rules/buildings.json`

- Town hall cost 80 wood to 60; income 2 gold to 3.
- Barracks cost 60 wood, 20 stone to 45 / 15.
- Market income 3 gold to 5.
- Library cost 60 wood, 60 stone, 20 gold to 50 wood, 40 stone.
- Workshop cost 80 wood, 40 stone, 20 metal to 60 / 30 / 15.

`data/war/rules/war.json`

- Camp tribes grow by 1 per era (was 2), so march camps stay beatable.
- Crown gates start at 3 warriors (was 4), regrow every 6 rounds (was 4), cap 5 (was 8).
- Throne starts at 6 (was 8), regrows every 5 rounds (was 3), cap 8 (was 14).

`data/war/rules/bots.json` is new: three personalities (builder, warlord, merchant), three difficulties (easy, normal, hard), and the bot's economy, military and deal thresholds.

## How the bot plays

The bot sees only its own fog view (`viewFor`). It rebuilds a stand-in state from the view (`shim.ts`) and assumes enemy homelands it has not seen still belong to their realm owner.

Each round, in order: answer offers, Rebel play if needed, keep a capital, diplomacy (war and peace), age-up, research, construction, training, market, labor, moves, Ready.

- Economy: keeps food income ahead of upkeep and winter, holds back resources for the next age and for essential buildings, and puts spare workers where its goals are furthest behind.
- Land: claims nearby wild land, preferring a mix of forest, plains and hills, then oil and rare land from the Town age.
- Army: an early guard of 3, then a share of Command by personality; a garrison of a quarter (peace) or 40% (war) of the army at the capital; the rest clears dens and march camps, then the Crown gates and the Throne.
- War: declares from round 16 (Normal) once its army beats the target's estimated power by its personality's ratio; attacks only with good odds; offers peace when losing or after a long war that is not being won. It never breaks a pact. (Since integration it also offers pacts and coalition alliances, see above.)

## Not done (at P4; ships, aircraft, isles, pacts and alliances were added at integration)

- The 3 s budget is tight. About a quarter of each game's time is the engine copying the state in `submitOrders`.
- No easy or hard difficulty runs yet; their numbers are first guesses.
