# World Civilizations (design)

Status: survival rework of the war slice (2026-12-07). Every number is a placeholder in `data/war/rules.json`; nothing is balanced yet.

## Pitch

Every nation starts with nothing: a town center, four villagers and a little food and wood. Villagers gather food, wood and stone, then metal. You build houses to grow, tools to gather faster, barracks to train soldiers and docks to put boats on the water. You climb five ages from the Stone Age to the Modern Age, and at every step you can turn what you have into an army or a fleet and attack. Play against bots or other people on one screen (online later).

## What we keep from the war slice

- The world map: 126 provinces (9 nations x 14) and 14 sea zones, from the board polygons.
- Combat (ten-sided die), sea control and landings, air range, the world market with moving prices, blockades, deals, research tracks.
- All 36 Nano Banana images. Modern units, factories, mines, oil wells, gas fields and labs now appear in the later ages.
- The rule that all numbers live in JSON and the engine has no DOM, plus the seeded RNG.

## Map

- 9 nations (Japan, China, Russia, Germany, United Kingdom, United States, South America, Africa, Australia), 14 provinces each: 8 cities and 6 rural provinces.
- Rural provinces carry a deposit: oil, natural gas, metals, rare earths, or farmland (more money, no resource). Picks are in `data/war/nations.json`.
- Land borders come from the board map. China and Russia share a land border; every other nation is reached by sea.
- 14 sea zones (North Atlantic, Mediterranean, South China Sea and so on) with hand-made links, including a Pacific wrap-around. Coastal provinces touch one or two zones.
- `npm run war-map` builds `data/war/map.json`. CI checks it is up to date.

At the start only the capitals are settled. Every other province is either **wild land** (in nations someone plays) or held by a **tribe**: neutral clubmen (3 in a tribe capital, 1 in each tribe city) in nations nobody picked. Tribes never act.

## Start

| You get | Amount |
|---|---|
| Town center in your capital | gives 5 population room |
| Villagers | 4 |
| Food, wood, stone | 50, 50, 10 |

Nothing else. No money, no metal, no army.

## Gathering

Each villager has a job: food, wood, stone, metals, oil, gas or rare earths. Every turn it gathers what its province offers for that job:

| Province terrain | Food | Wood | Stone | Other |
|---|---|---|---|---|
| City (plains) | 3 | 2 | 1 | |
| Farmland | 4 | 2 | | |
| Metal deposit | | 1 | 2 | 2 metals |
| Rare earth deposit | | 1 | 2 | 1 metals, 1 rare earths |
| Oil field | 1 | 1 | | 2 oil |
| Gas field | | 2 | 1 | 2 gas |

- A farm, lumber camp, quarry, mine or extractor in the province adds +2 per villager on that job.
- The Tools research adds +1, +1, +2 per villager across its three levels.
- Metals unlock in the Bronze Age; oil, gas and rare earths in the Industrial Age. Money comes from town centers, markets and factories from the Bronze Age on.
- Villagers can walk to other provinces (one step a turn) to reach resources the capital does not have. Moving into wild land claims it.

## Food and population

- Every person eats 1 food a turn; ships and machines (catapult, artillery, tank, aircraft) eat nothing but some need money or oil.
- Out of food: the shortfall starves that many people, soldiers first and cheapest first, then villagers. Starving armies fight at -1.
- Population cap: 5 per town center and 5 per house (3 houses per province). You cannot train past the cap.

## Ages

| Age | Cost | Needs |
|---|---|---|
| Stone | start | |
| Bronze | 50 food, 50 wood, 20 stone | 2 houses |
| Iron | 100 food, 80 wood, 50 stone, 30 metals | barracks, mine |
| Industrial | 200 food, 150 wood, 100 stone, 100 metals, 80 money | library, workshop |
| Modern | 250 food, 200 metals, 200 money, 30 oil | 2 factories |

## Buildings

A villager must stand in the province to build there. One of each per province (houses up to 3).

| Building | Age | Where | Effect |
|---|---|---|---|
| Town center | Stone | City | +5 pop room, +2 money from Bronze on, trains villagers. Lets you settle a second city |
| House | Stone | Any | +5 pop room |
| Farm, Lumber camp | Stone | Any | +2 food or wood per villager on that job |
| Quarry | Stone | Stone terrain | +2 stone per villager |
| Dock | Stone | Coast | Builds boats and ships into the next sea zone |
| Barracks | Bronze | Any | Trains soldiers |
| Mine | Bronze | Metal or rare earth deposit | +2 metals and rare earths per villager |
| Market | Bronze | City | +3 money, opens the world market |
| Library | Iron | City | +2 research |
| Workshop | Iron | Any | Builds catapults |
| Factory | Industrial | City | +4 money, burns 1 gas; builds artillery and tanks |
| Oil well, Gas field | Industrial | Fuel deposit | +2 oil or gas per villager |
| Airbase | Modern | Any | Builds aircraft |
| Research lab | Modern | City | +4 research |

## Units

| Unit | Age | Attack / defense | Notes |
|---|---|---|---|
| Villager | Stone | 1 / 1 | Gathers, builds, claims wild land |
| Clubman | Stone | 2 / 2 | First soldier, from the town center |
| Raft | Stone | 0 / 0 | Carries 2 across one sea zone |
| Spearman, Archer | Bronze | 3 / 4, 4 / 2 | Barracks |
| Galley | Bronze | 3 / 3 | Warship, carries 3 |
| Swordsman, Cavalry | Iron | 5 / 4, 5 / 3 | Cavalry moves 2 |
| Catapult | Iron | 6 / 1 | Workshop, siege |
| Frigate | Iron | 5 / 5 | Bombards coasts, carries 2 |
| Infantry, Artillery | Industrial | 6 / 6, 7 / 4 | Artillery from a factory |
| Transport, Destroyer | Industrial | 0 / 1, 7 / 7 | Transport carries 6 |
| Tank | Modern | 8 / 7 | Moves 2, burns oil |
| Submarine, Carrier | Modern | 8 / 4, 2 / 6 | Carrier extends air range |
| Fighter, Bomber | Modern | 7 / 8, 9 / 2 | Airbase |

New units cannot move on the turn they are built.

## Turn loop

1. **Start of turn (automatic):** villagers gather, buildings pay money and research, everyone eats, starvation and desertion are applied, moves refresh, the domination streak is checked.
2. **Act, in any order:** assign jobs, build, train, research, advance an age, trade, offer deals, move and attack.
3. **End turn.** Bots then play their turns automatically.

## Movement

- **Land:** to a bordering province (cavalry and tanks twice). Entering a hostile province attacks it.
- **By sea (landings):** a land unit on a coast can go to any coastal province on the same sea zone if you control that zone (your ships there, no enemy ships) and have boat space left there this turn (raft 2, galley 3, frigate 2, transport 6). It uses all its moves.
- **Sea:** ships move zone to zone. Entering a zone with enemy ships attacks them. Frigates and destroyers can bombard a hostile coastal province.
- **Air:** one action per turn: rebase to a friendly province in range, or strike a hostile province or sea zone in range (hops on the map), then stay at base. Aircraft never capture ground.
- **Wild land:** a province nobody owns is claimed by moving any unit in, villagers included. Tribe provinces must be fought for.

## Combat

Ten-sided die. Each round, every attacker hits on a roll below its attack, every defender on a roll below its defense. Both sides lose units at once, cheapest first. Up to 4 rounds; if defenders remain, the attackers stay where they were. Tech adds attack and defense; starving or unpaid armies and out-of-fuel units lose 1. Land units that win move in and capture the province (buildings included).

## Research

Four tracks, 3 levels at 6, 14 and 26 research points. Research comes from 1 base point a turn plus libraries and labs.

- **Tools** (from the Stone Age): +1, +1, +2 gathering per villager.
- **Land, Naval** (from the Bronze Age) and **Air** (Modern Age): +1 attack, then +1 defense, then +1 attack for that domain. Each level also needs one age more than the last.

## Trade

- **World market** (needs a Market): buy or sell food, wood, stone, metals, oil, gas and rare earths for money. Buying pushes the price up 2% per unit, selling pushes it down; prices drift 15% back each round. Selling gets 80%.
- **Blockade:** if every sea zone on your coast holds enemy warships and none of yours, you cannot use the market.
- **Deals:** offer any nation a swap of goods. Bots accept a deal worth at least 10% more to them at market prices.

## Win conditions

1. **Conquest:** hold every rival player's capital while holding your own, or be the last nation standing.
2. **Domination:** own 40% of all provinces at the start of 3 of your turns in a row.
3. **Round limit** (120 by default, 0 for none): highest score wins. Score = 3 per province, 1 per person, 20 per age, 5 per tech level, plus military value / 20.

## Bots

A bot plays through the same actions as a person: advance an age when it can, research, split villagers across jobs by what the next age needs (more on food when food runs short), build houses near the cap and the buildings the next age needs, sell surplus and buy shortfalls, train villagers then soldiers, claim wild land next door, attack when its force is 1.6 times the defense, send villagers toward provinces with resources it lacks, and march soldiers to the front.

Simulation, 2026-12-07 (`npm run war-sim`, 20 games, 4 bots, 120 rounds): 14 games ended by domination and 6 on score; none by conquest. Average age reached 2.4 (Iron Age); bots rarely reach the Industrial Age, so modern units are almost never built. Main balance problems: metals are scarce, and armies grow into the hundreds.

## Not built yet (next steps, in order)

1. Balance with `npm run war-sim`: faster Iron to Industrial climb, fewer units, a reachable conquest win.
2. Art for the early ages (24 prompts in `docs/war/art-prompts.md`); the UI uses emoji until each file arrives.
3. Unit training queue and building time (now everything is instant), and villager auto-jobs for people.
4. Diplomacy: peace, alliances, tribute to tribes.
5. Fog of war, supply lines, retreats chosen by the player.
6. Online multiplayer through `src/net/`.
7. Roblox (Luau) port of the war engine with a parity check.

## Code map

| Path | What |
|---|---|
| `data/war/rules.json` | All numbers: ages, terrain yields, units, buildings, tech, market, victory |
| `data/war/nations.json` | Nations, capitals, deposits, sea zones |
| `data/war/map.json` | Generated map (do not edit) |
| `src/war/engine.ts` | Rules engine, `createWar` and `apply(state, action)` |
| `src/war/bot.ts` | Bot player |
| `src/war/ui.ts`, `src/war/war.css` | Browser UI |
| `tests/war.test.ts` | Engine and bot tests |
| `scripts/import-war-art.mjs`, `src/war/art-manifest.json` | Art importer and the list of art files the UI uses (emoji for the rest) |
| `scripts/generate-war-map.mjs`, `scripts/war-sim.ts` | Map builder, bot simulation |
