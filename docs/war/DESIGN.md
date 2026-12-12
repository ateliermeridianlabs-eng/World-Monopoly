# World Civilizations (rules summary, v3)

Status: rebuild of 2026-12-12. This is the player-facing summary of `/design/game-spec.md` (the full spec, kept in the project files). Every number here lives in `data/war/**/*.json` and was synced with the tuned values in BALANCE.md on 2026-12-12. If this page and the JSON disagree, the JSON is right.

## Pitch

You wake up in an unknown valley with a Chief, three survivors and a campfire. Feed them through the first winter, claim the forest and the hills, raise a village, then a town. By the time the Crown wakes up, your neighbors have kingdoms too, and the war for the Throne decides the age. Ten players (people, or bots in empty seats) each get a homeland of 14 provinces on a fictional map, so everyone has room to grow before anyone has to fight.

## Acts of a game (Standard pace, 90 rounds)

| Act | Rounds | Feel | What makes it so |
|---|---|---|---|
| 1. Survival | 1 to 20 | Solo. Food, shelter, first winter, wolves, claim your valley | No attacks and no deals between players, dens, winter |
| 2. Empire | 20 to 45 | Contact. Marches fill, trade, pacts, first raids | Protection ends at round 20, capitals safe until round 30 |
| 3. War | 45 to 75 | Kingdoms and empires fight for the Crown | Crown gates hold oil and rare earths, Throne win, alliances, sieges, navies |
| 4. Reckoning | 75 to 90 | Final push | Throne hold time drops, upkeep +25 percent, score decides at the end |

Quick pace is 60 rounds and Epic is 120; costs and the era clock scale with the pace. Both are marked experimental in the setup screen: in bot games Quick rarely reaches a conquest and Epic usually ends early by the Throne (see BALANCE.md).

## The round

Everyone plans at once, then the round resolves.

1. **Planning (timed, hidden).** Queue labor, construction, training, research, your age-up, market trades, diplomacy and moves. The UI checks each order against your stock and reserves its cost. Timer options: 45, 75 or 120 seconds, or none (online default 75, local default none). If time runs out you keep standing orders (labor, repeating queues) and submit nothing new. Pressing Ready with zero orders is fine.
2. **Resolution (automatic).**
   1. Diplomacy: answers apply, war declared last round takes effect, pacts and alliances form.
   2. Economy orders per player: start building, training, research, labor, market trades.
   3. Movement and combat in initiative order. Initiative starts at seat (round mod players) and goes round the table, so no seat always moves first. Rebels act last.
   4. Upkeep: production (with season), eating, storage caps, starvation, growth, construction, training and research progress, tribe regrowth, supply, ages and landmarks.
   5. Checks: victory, capital loss, Rebel spawns, era clock.
   6. Report: a digest of your battles, finished work and world news.

Hot-seat play shows a "Pass the device to NAME" screen between humans; bots plan instantly.

## Start

| You get | Amount |
|---|---|
| Chief | 1 unit, in your capital |
| Survivors (population) | 3 |
| Campfire | shelter 4, a hearth |
| Food, wood, stone | 30, 40, 10 |
| Revealed map | your capital and neighbors, plus the Crown silhouette |

**The Chief** attacks 3, defends 3, moves 1, can claim land and fight, never eats or works, and gives +1 defense to your units in its province. If the Chief dies it returns at your capital after 3 rounds.

**Food and shelter.** Every person (survivors and soldiers) eats 1 food a round. Machines and ships eat nothing. People cannot exceed shelter (campfire 4, hut 4, house 6, town hall 10).

**Growth.** Each hearth adds 1 person per round if there is shelter room, you hold at least 10 food and your food income was positive. A new person costs 5 food. You can switch growth off.

**Starvation.** Missing food kills 1 person per 3 missing food (rounded up): soldiers first, cheapest first, then survivors. Starving soldiers fight at -1. You never drop below 1 survivor, and the Chief never starves.

**Wolves.** 3 of the 13 non-capital provinces in each homeland hold a den (2 wolves, 2/2). Clearing one pays 25 food and 10 wood. Dens never regrow.

**Scouts** (8 food, 1 round, moves 2, sight 2) reveal and claim land but cannot attack.

The first three rounds show one-line goals; a toggle hides them.

## Workers and resources

Population is a number, not a crowd of units. Each province has work slots: 3 base, +2 with its improvement, +1 with a town hall, 5 in the capital. You set how many workers go on food, wood, stone, metal, oil and rare earths (presets: Balanced, Food first, Build, War economy). At upkeep the game fills the best slots first. Workers with no slot are idle and shown in red. Soldiers do not work.

| Resource | Opens | Main sources |
|---|---|---|
| Food | Camp | Plains, coast, river capital, farms (winter halves it) |
| Wood | Camp | Forests, lumber camps, firewood in winter |
| Stone | Camp | Hills, mountains, quarries |
| Metal | Village | Hills with ore, mines |
| Gold | Village | Town halls, markets, coast workers, factories, the Throne, isles |
| Oil | Kingdom | One oil field per homeland, richer fields at Crown gates |
| Rare earths | Empire | Only marches, Crown gates and isles |

Yields per worker by terrain are in `data/war/rules/economy.json` (for example plains 3 food, forest 3 wood, hills 2 stone and 2 metal). Improvements add +1 per worker; the Tools research adds +1, +1, +2. Each homeland has one river plains (+1 food), one game forest (+1 food) and one rich-ore hill (+1 metal); only their position varies by seed.

**Flat income.** Town hall +3 gold, market +5, factory +4 (burns 1 oil), Throne +6, each isle +3. Research: 1 a round, library +2, lab +4, Royal Academy +3.

**Storage.** Every resource except gold is capped at 150, +150 per storehouse (one per province), +100 per age reached. Anything over the cap is lost and shown as "wasted".

**Claiming land.** Move the Chief, a scout or a land soldier into wild land that touches your land (or is reachable by sea). At resolution you pay 8 wood plus 3 wood per province beyond your 5th, plus from Village 1 gold per province beyond your 10th. If you cannot pay, the unit waits and the province stays wild. Tribe camps and dens must be cleared first. Provinces beyond 20 cost +1 gold upkeep each.

**Market** (needs a market, from Village): buy or sell food, wood, stone, metal, oil and rare earths for gold. Prices move 2 percent per unit and drift back 15 percent a round; selling pays 80 percent. **Deals** between players open at round 20 (swaps, optionally with a pact). **Blockade:** enemy warships on every sea zone of your coast and none of yours shuts you out of the market.

## Seasons

A year is 4 rounds: Spring, Summer, Autumn, Winter. Round 1 is spring and the first winter is round 4. The HUD shows "Winter in N rounds".

| Season | Effect |
|---|---|
| Spring | +1 growth per hearth if food is 20 or more |
| Summer | No supply attrition |
| Autumn | Food yield +25 percent |
| Winter | Food yield -50 percent. Firewood: 1 wood per 4 people (rounded up), each missing wood costs 1 extra food. Land units outside supply lose 1 per stack. No growth |

Storehouses, the Granary Mound and Tools research are the answers to winter. There are no random disasters.

## Ages and landmarks

Five ages double as settlement titles: Camp (Stone), Village (Bronze), Town (Iron), Kingdom (Industrial), Empire (Modern). Starting an age-up reserves its cost and begins a landmark in your capital; you choose one of two landmarks when you start. The age begins when the landmark finishes, and everyone sees "NAME is building the Great Forge (2 rounds left)".

| Age | Needs | Cost | Rounds | Landmark A | Landmark B |
|---|---|---|---|---|---|
| Village | 6 pop, 3 provinces | 30 food, 35 wood, 5 stone | 2 | Granary Mound: +100 food storage, winter food penalty -25 percent | War Totem: +1 attack for Camp and Village units, +2 Command |
| Town | 12 pop, 6 provinces, barracks, mine | 110 food, 100 wood, 60 stone, 30 metal | 3 | Great Forge: +1 metal per metal worker, units cost 10 percent less metal | Merchant Hall: +4 gold, market sells at 90 percent |
| Kingdom | 22 pop, 10 provinces, library, workshop | 150 food, 120 wood, 100 stone, 90 metal, 70 gold | 3 | Royal Academy: +3 research | Arsenal: training time -1 round (minimum 1), +4 Command |
| Empire | 32 pop, 13 provinces, oil well | 180 food, 170 metal, 160 gold, 50 oil, 15 rare | 4 | Grand Parliament: +1 work slot in every province | Strategic Command: +1 air range, +1 defense in your provinces |

**World era clock.** The world era rises to 2 at round 12, 3 at 26, 4 at 42 and 5 at 58 (Standard). A player whose age is below the world era pays 25 percent less for age-ups and builds the landmark 1 round faster. The era also sets how strong tribes are.

## Buildings

You have crews equal to 1 plus your age number (Camp 2 up to Empire 6); each building in progress uses one crew. You can build in any province you own, with no unit present. Cost is paid at the start and the building finishes at upkeep. Cancelling refunds 50 percent. Costs and times are in `data/war/rules/buildings.json`.

| Building | Age | Effect |
|---|---|---|
| Hut | Camp | Shelter 4 (2 per province) |
| Farm, Lumber camp, Quarry | Camp | Improvement: +2 slots, +1 per worker on its resource |
| Storehouse | Camp | Storage +150 |
| Dock | Camp | Builds boats into the adjacent sea zone |
| Palisade | Camp | +1 defense |
| House | Village | Shelter 6 (3 per province) |
| Town hall | Village | Hearth, shelter 10, +3 gold, +1 slot. A second one founds a new settlement |
| Barracks | Village | Trains infantry types; +2 Command |
| Mine | Village | Improvement for metal |
| Market | Village | +5 gold, opens the world market |
| Stone walls | Town | +2 defense, absorb the first hit of a battle |
| Library, Workshop, Stable | Town | +2 research; siege units; cavalry |
| Factory | Kingdom | +4 gold (burns 1 oil), artillery and tanks |
| Oil well, Rare mine | Kingdom | Improvements for oil and rare earths |
| Airbase, Lab | Empire | Aircraft; +4 research |

A captured province keeps its buildings. Landmarks in a captured capital stop working for both sides until the owner retakes it.

## Units

Each producing building trains one batch at a time, up to 3 units of one type (5 from Kingdom). Land soldiers take 1 population; ships and machines do not. New units cannot move on the round they appear. Attack / defense, cost and time are in `data/war/rules/units.json`.

| Age | Units |
|---|---|
| Camp | Scout, Clubman 2/2, Raft (carries 2) |
| Village | Spearman 3/4, Archer 4/2, Galley 3/3 (carries 3) |
| Town | Swordsman 5/4, Cavalry 5/3 (moves 2), Catapult 6/1 (siege), Frigate 5/5 (bombards) |
| Kingdom | Infantry 6/6, Artillery 7/4 (siege), Transport (carries 6), Destroyer 7/7 |
| Empire | Tank 8/7 (moves 2), Submarine 8/4, Carrier 2/6, Fighter 7/8, Bomber 9/2 |

**Command (army size cap).** Command = 6 + 3 per age number + 2 per barracks (up to 4) + landmark bonuses. Every military unit uses 1 Command (carriers, bombers and tanks use 2; scouts and the Chief use none). You cannot train past it. If you lose provinces or barracks and fall under your army size, upkeep doubles for the units over the cap. Expect about 12 at Village, 17 at Town, 22 at Kingdom and 27 at Empire.

**Upkeep.** Later units cost gold and some cost oil. Unpaid units fight at -1 and cannot move; after 2 unpaid rounds in a row, one unit disbands per round.

## Moving and fighting

- **Land.** Move to a bordering province; move-2 units may go two steps if the first is friendly or wild. Entering a province of a player you are at war with, or a tribe or den, is an attack.
- **Sea.** Ships move zone to zone; entering a zone with enemy ships is a naval battle. **Landings:** a land unit on your coast may land in a coastal province of the same sea zone if you control the zone and have boat space (raft 2, galley 3, frigate 2, transport 6). It uses all its moves.
- **Air.** One strike or rebase per round within range; aircraft never capture.
- **Battle.** Ten-sided die. Each battle round, every attacker hits on a roll below its attack and every defender on a roll below its defense. Both sides remove losses at once, cheapest first. Up to 3 rounds; if both sides remain, the attacker falls back. Defender bonuses of +1 each, stacking to +3: hills or pass, palisade (walls give +2 and absorb the first hit), the Chief present. Siege units ignore walls. A province is captured when the attackers win with at least one non-siege land unit left.
- **Supply.** Your provinces, allied provinces and any province next to them are in supply. Land units outside supply lose 1 per stack per round (2 in winter, none in summer) and fight at -1.
- **Bombard.** Frigates and destroyers next to a hostile coast may fire one bombard round before a landing.
- **Capital assault.** A capital cannot be attacked before round 30.

## Tribes and the Crown garrison

Tribes are neutral and only defend. Strength scales with the world era: a tribal warrior attacks and defends at 2 plus the era.

| Place | Garrison | Regrowth | Reward |
|---|---|---|---|
| Homeland den (3 per homeland) | 2 wolves | none | 25 food, 10 wood |
| March camp (20 in the world) | 3 tribesmen (2/3) | +1 per 8 rounds, up to 1 more per world era | 40 of a random basic resource |
| Crown gate (10) | 3 warriors | +1 per 6 rounds while unowned, up to 5 | 60 gold |
| Isle (10) | 3 warriors | +1 per 6 rounds while unowned, up to 4 | 40 gold, 5 rare earths |
| Throne | 6 guards | +1 per 5 rounds while unowned, up to 8 | 150 gold |

## Diplomacy

- **Stances.** Everyone starts at Peace: no attacks and no entering each other's provinces. To attack, declare war in planning. It takes effect at the start of the next resolution, with a warning in the world news. Peace can be offered back at any time, and after peace the same two players cannot redeclare for 5 rounds.
- **Before round 20** no war, no deals and no gifts.
- **Non-aggression pact.** Lasts 10 rounds; war cannot be declared unless the pact is broken.
- **Alliance.** Up to 3 members. Allies share vision, supply and passage, and share a Throne or Domination win if the alliance is at least 5 rounds old. Leaving takes effect next round.
- **Betrayal.** Breaking a pact or attacking from an alliance makes you a Traitor for 5 rounds: -1 defense everywhere, no new pacts or alliances for 10 rounds. Shown by a mark next to your name.
- **Leader mark.** The top-scoring player or alliance holding at least 20 percent of the land is marked Leader. Anyone at war with the Leader gets +1 attack against it.
- **Underdog.** The 3 lowest-scoring players pay half the claim cost.
- **Reckoning.** From round 75 all gold upkeep is +25 percent.

Every modifier appears in a tooltip with its reason.

## Losing, and not being out

- **Losing your capital.** The captor loots 25 percent of your stock (gold loses 25 percent with no transfer). Your production is halved for 2 rounds, and you pick a new capital among your settlements for free (or any province for 40 wood and 40 stone). Landmarks stop working until you retake the old capital.
- **Rebels.** A player with no provinces becomes a Rebel and keeps playing. At the next upkeep they get a band: the Chief plus 4 of their best land units, placed in a former province of theirs (or the nearest wild one). Rebels pay no upkeep, ignore supply, get +1 attack against whoever took their last province, and can only build a campfire, which makes them a normal player again. A wiped-out band respawns after 5 rounds. Rebels keep their score.
- **Disconnects (online).** A human who misses 2 rounds is played by a bot until they return.

## Winning

1. **Throne.** Hold the Throne plus at least 4 of the 10 Crown gates (alone or as an alliance) at the end of 3 rounds in a row (2 in the Reckoning). Every alliance member wins.
2. **Domination.** Hold 30 percent of all land provinces alone (58 of 191) or 45 percent as an alliance (86) at the end of 3 rounds in a row.
3. **The Reckoning.** At the end of the last round the highest score wins; places 2 and 3 are shown.

Each path has a visible progress bar. There is no "survive until round N" win.

**Score** = 2 per province, 1 per person, 15 per age above Camp, 10 per landmark, 4 per tech level, 5 per enemy capital held, 20 for the Throne, plus military value / 25.

## Research

Four tracks (Tools, Land, Naval, Air), 3 levels each at 6, 14 and 26 research points. Tools open at Camp, Land and Naval at Village, Air at Empire. Tools add gathering; the others add attack, then defense, then attack for that domain.

## The map: The Crown of Ten

A fictional map, not Earth: 191 land provinces.

- **10 homelands** in a ring, each with 14 provinces in the same layout (capital with 5 slots in the middle, 2 border passes toward the neighbors, 2 provinces on the sea, the gate road). Distances are the same for every seat, but **the land is not**: each realm has its own landscape (for example Golden Plains with an open pass, Frozen Peaks, Mire and Fen, Cinder Wastes with two oil fields) and its own **edge**, an always-on ability (for example Forgeborn: +1 metal in hills and mountains; Seafarers: +1 food and gold on the coast and stronger ships). Seen as a whole, every seat is worth about the same: the map check scores each seat's land plus edge and fails if one is more than 5 percent from the mean, and the bot simulation checks win shares per realm.

| Realm | Land | Edge |
|---|---|---|
| Ashvale | Ember Hills: 3 hills | Forgeborn: +1 metal per worker in hills and mountains, units 15 percent less metal, +2 Command |
| Brightmoor | Golden Plains: 5 plains, one pass is open plains (no defense bonus) | Open Roads: claims 30 percent cheaper, +2 Command |
| Cindral | Cinder Wastes: 2 oil fields | Black Gold: oil fields give 2 stone from the start, +1 oil per oil worker, units 10 percent less metal |
| Duskmere | Mire and Fen: 4 forests, 3 coasts | Fenfolk: +1 food per worker in forests |
| Embersky | High Steppe: 5 plains | Horse Lords: cavalry and tanks +1 attack and defense, claims 20 percent cheaper |
| Frosthold | Frozen Peaks: 3 hills, 3 mountains | Mountain Folk: +1 defense in your own provinces, winter food -25 instead of -50 percent |
| Greywater | Grey Shores: 3 coasts | Seafarers: +1 food and +1 gold per coast worker, ships +1 attack and defense |
| Hollowpine | Deepwood: 4 forests | Longbows: archers +1 attack, wood storage +100 |
| Ironreach | Quarry Ridge: 3 mountains, sea cliffs | Stonewrights: +1 stone per worker in hills and mountains |
| Jadecliff | Jade Cliffs: a rare-earth seam at home, 4 plains | Jade Traders: +2 gold per round from Village, market sales at 90 percent |

Land lives in `data/war/realms.json` (`land` overrides the terrain of template provinces), edges and the value model in `data/war/rules/realms.json`. The game shows your edge in the top bar and the Age tab, and every realm's edge in the setup screen and the diplomacy table.
- **30 marches** between neighbors: 3 wild provinces per gap (forest, ore hills, rare vein), 2 of 3 with a tribe camp.
- **10 Crown gates** around **the Throne** in the center, alternating oil-rich and rare-vein.
- **10 isles** in the outer sea, one per sea zone, reached only by ship.
- Per match, a seed decides which plains is the river plains, which forest has game and which hills is rich ore (picked among each realm's own plains, forests and hills), and where the dens are (same slots, same distances for every seat).

Fewer than 10 players: empty homelands become bots by default, or tribal wild land with the "Open lands" option. Realm names and colors are in `data/war/realms.json`; the fairness checks run in CI.

## Bots

Bots use the same orders as people and only see what their fog shows. They set labor by age, build improvements and shelter ahead of need, expand by scouting and claiming, clear dens and camps when stronger, keep a home garrison, and declare war on the weakest neighbor or the Leader when clearly stronger. At war they offer a pact to a dangerous neighbor on the other flank; from round 60 (or against the Leader at any time) they ally with another enemy of the top player. From the Kingdom age they ship a landing party to their own isle when no war is going badly, and in the Empire age they build an airbase and use fighters for strikes. They accept pacts and fair deals and never betray. Personalities: Builder, Warlord, Merchant. Difficulty: Easy (yields -20 percent), Normal, Hard (yields +15 percent).

## Playing together

- **Local (hot-seat).** One device, up to 10 humans plus bots, with a pass screen. Works offline.
- **Online (peer to peer).** One player hosts and shares a 12-character room code or link; up to 10 seats, empty seats become bots. The host's browser runs the rules and sends each player only the part of the map they can see. Players who drop are played by a bot and get their seat back on rejoin.

Known limits of online play:

- It has not been tested over the internet with 10 people; only an in-memory network test with 10 simulated clients.
- No dedicated server: the host's browser tab must stay open. A guest can take over from the last state if the host drops.
- Some school or office networks block peer connections; no TURN server is configured.
- No accounts, matchmaking or anti-cheat beyond "the host is the authority", so a host could cheat.
- No multi-day asynchronous play.

## Not in this version

Roblox port of the war game, dedicated server, accounts, chat, mobile-specific layout, sound and replays.

## Code map

| Path | What |
|---|---|
| `data/war/rules/{economy,units,buildings,war}.json` | All numbers |
| `data/war/realms.json`, `map-template.json`, `map.json` | Realms, hand-built homeland template, generated map (do not edit `map.json`) |
| `src/war/types.ts`, `controller.ts`, `engine/` | State types, controller interface, rules engine |
| `src/war/bot/`, `scripts/war-sim.ts` | Bots and simulation |
| `src/war/ui/`, `src/war/war.css` | Browser UI |
| `src/war/net/` | Online play |
| `docs/war/BALANCE.md` | Simulation results and tuned numbers |
| `docs/war/art-prompts.md` | Nano Banana prompts |
