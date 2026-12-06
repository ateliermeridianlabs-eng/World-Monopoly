# World War: Strategy (design)

Status: first playable vertical slice (December 2026). Every number is a placeholder in `data/war/rules.json`; nothing is balanced yet.

## Pitch

You run a country, not a token on a board. Grow the economy, mine and drill your resources, trade on a world market, research better weapons, and win with armies, navies and air power. Play against bots or other people (hot-seat now, online later).

## What we reuse from the Monopoly version

- The world map: the 126 land parcels of the board become provinces, with the same polygons (`data/layout.json`).
- The 72 cities and their art (`assets/cities/`), and city prices as land value (a city's GDP comes from its price).
- The seeded RNG and the rule of "all numbers in JSON, engine has no DOM".
- The Monopoly game is kept as is at `monopoly.html`. The war game is now the main page (`index.html`).

## Map

- 9 nations (Japan, China, Russia, Germany, United Kingdom, United States, South America, Africa, Australia), 14 provinces each: 8 cities and 6 rural provinces.
- Rural provinces carry a deposit: oil, natural gas, metals, rare earths, or farmland (more money, no resource). Picks are in `data/war/nations.json`.
- Land borders come from the board map. China and Russia share a land border; every other nation is reached by sea.
- 14 sea zones (North Atlantic, Mediterranean, South China Sea and so on) with hand-made links, including a Pacific wrap-around. Coastal provinces touch one or two zones.
- `npm run war-map` builds `data/war/map.json`. CI checks it is up to date.

## Resources

| Resource | Comes from | Used for |
|---|---|---|
| Money ($B) | Province GDP, capital bonus, factories | Everything; unit upkeep |
| Oil | Oil deposits, market | Tanks, ships and aircraft upkeep; tank production |
| Natural gas | Gas deposits, market | Powers factories (1 each per turn) |
| Metals | Mines, market | All units and buildings |
| Rare earths | Rare earth mines, market | Aircraft, submarines, carriers, labs |
| Research points | 1 base, plus labs | Technology |

A deposit yields 1 per turn on its own, 3 with an Extractor (more with Industry tech). Occupied provinces pay half their GDP. Losing your capital halves your money income.

## Turn loop

Players take turns in seat order; a round is everyone once.

1. **Start of turn (automatic):** collect income, pay upkeep, refresh unit moves, check economic victory.
   - Can't pay the army: the cheapest units desert until upkeep fits, and the rest fight at -1 this turn.
   - Out of oil: vehicles, ships and aircraft cannot move this turn and defend at -1.
2. **Act, in any order:** build, recruit, research, trade on the market, offer deals, move and attack.
3. **End turn.** Bots then play their turns automatically.

## Buildings (one of each per province)

| Building | Where | Effect |
|---|---|---|
| Factory | City | +3 money if it gets 1 gas, else +1. Needed for artillery and tanks |
| Extractor | Deposit | +2 of the deposit (Oil well, Gas field, Mine, Rare earth mine) |
| Shipyard | Coast | Builds ships into an adjacent sea zone |
| Airbase | Any | Builds aircraft |
| Research lab | City | +2 research points per turn |

Each player starts with a Factory, Shipyard, Airbase and Lab in the capital.

## Units

| Unit | Domain | Attack | Defense | Move or range | Notes |
|---|---|---|---|---|---|
| Infantry | Land | 2 | 3 | 1 | Raised in any city |
| Artillery | Land | 4 | 3 | 1 | Factory |
| Tank | Land | 5 | 4 | 2 | Factory, burns oil |
| Fighter | Air | 4 | 5 | range 3 | Airbase |
| Bomber | Air | 6 | 1 | range 5 | Airbase, Air tech 1 |
| Transport | Sea | 0 | 1 | 2 | Carries 4 land units per turn across its zone |
| Destroyer | Sea | 4 | 4 | 2 | Bombards a coast (3) in the first round |
| Submarine | Sea | 5 | 2 | 2 | Hits ships only, Naval tech 1 |
| Carrier | Sea | 1 | 3 | 2 | 2 hp, extends air range 2 zones around it, Naval tech 2 |

New units cannot move on the turn they are built.

## Movement

- **Land:** to a bordering province (tanks twice). Entering a hostile province attacks it.
- **By sea (landings):** a land unit on a coast can go to any coastal province on the same sea zone if you control that zone (your ships there, no enemy ships) and have transport space left there this turn. It uses all its moves.
- **Sea:** ships move zone to zone. Entering a zone with enemy ships attacks them. Destroyers can bombard a hostile coastal province.
- **Air:** one action per turn: rebase to a friendly province in range, or strike a hostile province or sea zone in range (hops on the map), then stay at base. Aircraft never capture ground.

## Combat

Ten-sided die. Each round, every attacker hits on a roll below its attack, every defender on a roll below its defense. Both sides lose units at once, cheapest first. Up to 4 rounds; if defenders remain, the attackers stay where they were. Tech adds attack and defense; unpaid armies and out-of-fuel units lose 1. Land units that win move in and capture the province (buildings included).

## Research

Four tracks (Land, Naval, Air, Industry), 3 levels each at 8, 16 and 28 points. Military tracks add +1 attack at level 1, +1 defense at level 2, +1 more attack at level 3 for their units. Industry boosts extractors and factories. Some units need a tech level.

## Trade

- **World market:** buy or sell oil, gas, metals and rare earths. Buying pushes the price up 3% per unit, selling pushes it down; prices drift 15% back to base each round. Selling gets 80% of the price.
- **Blockade:** if every sea zone on your coast holds enemy warships and none of yours, you cannot use the market.
- **Deals:** offer any nation a swap of resources and money. Bots accept a deal worth at least 10% more to them at market prices. People answer on their own turn.

## Win conditions

1. **Conquest:** hold every rival player's capital while holding your own, or be the last nation standing.
2. **Economic supremacy:** own 35% of world GDP at the start of 3 of your turns in a row.
3. **Round limit** (40 by default, 0 for none): highest score wins. Score = GDP + 5 per tech level + military value / 10.

Nations nobody picked are neutral: fixed garrisons that never act. They are the early expansion targets.

## Bots

A bot plays through the same actions as a person: research, build extractors, labs and factories, trade surplus and buy oil, recruit a mix (transports when it has no land front), win naval fights it out-numbers, attack when its force is 1.5 times the defense, then march idle units toward the front. `npm run war-sim -- 20 4 40` plays bot games and prints how they end.

First simulation (10 games, 4 bots, 40 rounds): 8 ended on score, 2 by economic supremacy, none by conquest; about 140 provinces changed hands per game. Bots end with very large armies. This is the main balance problem.

## Not built yet (next steps, in order)

1. Balance pass with `npm run war-sim`: unit costs and upkeep, GDP, capture rate, and a reachable conquest win.
2. Art polish: all icons are in (`docs/war/art-prompts.md`); a few keep small checkerboard patches inside enclosed shapes.
3. Diplomacy: peace treaties, alliances, standing trade agreements, sanctions.
4. Fog of war, supply lines, unit stacking limits, retreats chosen by the player.
5. Online multiplayer: reuse `src/net/` (host-authoritative, actions as messages; the war state is already plain JSON).
6. More systems from the brief: missiles and air defense, nuclear deterrence (if wanted), population and morale, events (disasters reuse the board's disaster list).
7. Roblox port of the war engine (Luau), with a parity check like the Monopoly one.

## Code map

| Path | What |
|---|---|
| `data/war/rules.json` | All numbers: units, buildings, tech, market, victory |
| `data/war/nations.json` | Nations, capitals, deposits, sea zones |
| `data/war/map.json` | Generated map (do not edit) |
| `src/war/engine.ts` | Rules engine, `createWar` and `apply(state, action)` |
| `src/war/bot.ts` | Bot player |
| `src/war/ui.ts`, `src/war/war.css` | Browser UI |
| `tests/war.test.ts` | Engine and bot tests |
| `scripts/generate-war-map.mjs`, `scripts/war-sim.ts` | Map builder, bot simulation |
