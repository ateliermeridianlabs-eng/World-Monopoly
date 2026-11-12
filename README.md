# World Monopoly

A 2D economy-heavy Monopoly variant played on real world cities. Web version first (TypeScript + Vite), Roblox port later.

## Goal

Build a playable, realistic Monopoly variant called World Cities Monopoly. The board uses 72 real cities in 9 sections (USA, South America, UK, Germany, China, Russia, Japan, Africa, Australia). Prices are loosely based on real land value, and the game adds real-life economics: salary checkpoints, taxes every turn, utility meters, airports, and regional disasters.

Platform plan: a browser version first (this repo), then a Roblox (Luau) port. All content lives in JSON under `data/` so both versions share it.

## Status

Done:

- [x] Game design: board layout, rules, roles, event cards, disasters (see "Design decisions" below for the open calls).
- [x] Rules engine in TypeScript with no DOM code (`src/engine/`), seeded RNG, serializable state, and unit tests.
- [x] Browser UI: hot-seat play for 2 to 6 players, bots, trading between players, and autosave.
- [x] Bot simulation script that reports game length and win rates.
- [x] CI (tests and build) and a GitHub Pages deploy workflow.
- [x] City art for all 72 cities. USA and South America are raster (WebP); the other 56 are first-pass flat SVG tiles.
- [x] SVG icons for utilities and special squares; one tile standard (512x512, edge to edge, frame drawn by the UI).
- [x] First economy balance pass (`docs/balance.md`): 4-bot games run a median of about 65 rounds with no limit, and role win rates are 21-27% at the default 60-round limit.
- [x] Real-world data check (`docs/data-check.md`). Only the Munich landmark fix is applied; the price reorderings are recommendations.
- [x] Roblox engine port in Luau (`roblox/`), identical to the TypeScript engine on 201 of 201 test games. No client GUI yet.

## To do

In rough priority order.

1. **Turn on GitHub Pages** (Settings > Pages > Source = GitHub Actions) so the game has a public link.
2. **Confirm or change the design defaults** listed under "Design decisions" below. They are placeholders, not final calls. (`data/rules.json`, `data/cards.json`)
3. **Decide on the price changes in `docs/data-check.md`** (Melbourne, Chicago/Seattle, Bristol/Edinburgh, Glasgow, Gold Coast, Australia's section rank). Changing prices means re-running `npm run board` and `npm run simulate`.
4. **Finish balancing** (see "Not fixed" in `docs/balance.md`): Entrepreneur is weak with no round limit, the first seat wins more often than the last, early bankruptcies at 6 players, and bots hold almost no cash. Most of these need engine or bot changes, which must be mirrored in `roblox/` (run `roblox/parity/run.sh 1 200`).
5. **Roblox client:** open the Rojo project in Studio (not yet tested there) and build the board GUI on top of the ported engine.
6. **Art polish:** redraw weak SVG tiles, replace the soft upscaled South America tiles, and remove the watermark on a few source tiles.

Not planned yet: online multiplayer, sound, auctions, mortgages.

## Play locally

```bash
npm install
npm run dev        # http://localhost:5173
```

`npm run build` writes a static site to `dist/` that runs from any folder or host.

Hot-seat play for 2 to 6 players on one device; any seat can be a bot. The game autosaves in the browser.

## Layout

| Path | What |
| --- | --- |
| `data/` | All game content as plain JSON. Shared by the web build and the future Roblox port. |
| `data/sections.json` | 9 sections, 8 cities each, with price, landmark and image path (`null` = no art yet). |
| `data/rules.json` | Every number: salary, taxes, rent, build costs, utility fees, airport fares, round limit. |
| `data/roles.json` | The 6 starting roles and their modifiers. |
| `data/cards.json` | World Event deck. |
| `data/board.json` | The full 144-square board. Generated: edit the files above, then run `npm run board`. |
| `src/engine/` | Game rules. No DOM code, seeded RNG, all state is one serializable object. Port this to Luau. |
| `src/ui/` | Browser UI. |
| `scripts/simulate.ts` | Runs bot-only games and prints pacing stats: `npm run simulate -- 300 4 200` (games, players, round cap). |
| `roblox/` | Luau port of the engine, Rojo project, and the parity test against the TypeScript engine. |
| `docs/` | Balance report and real-world data check. |
| `assets/cities/` | City tile art (SVG or WebP, lowercase slug names). Served as `cities/<slug>.<ext>`. |

## Board

144 squares, one corner (New Year at square 0), salary checkpoint every 12 squares (12 per lap).

- Each section is 14 squares: 8 cities (cheapest first), Water, Gas, Electricity, WiFi, one World Event, one Disaster.
- Sections run cheapest to priciest by average city price: Africa, Russia, South America, Japan, Australia, UK, Germany, USA, China.
- Between sections: 8 airports, 5 highways (safe), 4 tax offices.

## Art

All 72 cities have art: USA and South America as WebP, the other 56 as flat SVG tiles. A city with `"image": null` shows a placeholder (initials in a dashed circle in the section colour).

Tile standard (all cities):

- 512x512 square, edge to edge, no frame, border, shadow or rounded corners baked in. The UI draws one rounded frame around every image with CSS (`.frame` in `src/ui/styles.css`), so tiles look alike.
- Keep the subject inside the middle ~85%: the frame rounds the corners and the board shows the tile small.
- Format: `assets/cities/<slug>.svg` (preferred, flat vector) or `.webp` (lowercase slug). The UI renders both the same way.
- To add a tile: drop the file in `assets/cities/`, set `"image": "cities/<slug>.<ext>"` in `data/sections.json`, run `npm run board`.
- `npm run tiles` (`scripts/normalize-tiles.mjs`, uses `sharp`) converts old-style webp tiles in place: it crops baked-in frames and pads small tiles to 512. Converted files carry a marker, so re-running skips them. A new webp that is already 512x512 and frameless needs nothing.

Special squares (Water, Gas, Electricity, WiFi, New Year, Airport, Highway, Tax, World Event, Disaster) use flat SVG icons in `assets/icons/<id>.svg` (viewBox 0 0 512 512, 2 to 4 flat colours, no text), shown with the same frame. The id to file mapping is in `src/ui/tiles.ts`. If an image fails to load, the UI falls back to the emoji (utilities: `data/rules.json`) or to the initials placeholder.

## Design decisions made in code (all changeable in `data/`)

These were open in the design doc. Each is a default, not a final call.

- Board size 144 (closes the square count: 9 x 14 + 8 airports + 5 highways + 4 tax + New Year).
- Visa denied card: back to the nearest airport behind you (jail no longer exists).
- Section rent bonus counts cities and utilities (12 squares, cap +110%). `rent.sectionBonusCounts`.
- Utility meters only earn while the owner holds a city in that section. `utilities.requiresCityInSection`.
- Japan disasters: Earthquake, Typhoon. Russia: Wildfire, River Flood.
- Disasters hit the whole section (all owners), not only the player who landed.
- Hotels need all 8 cities of the section; houses need none.
- Doubles do not grant extra rolls. No auctions or mortgages. Debt auto-sells buildings, then properties at 50%.
- Destroy disasters and "swap places" pick automatically instead of asking the player.
- Round limit (default 60) ends the game by net worth, because unlimited games can still run long (median about 65 rounds with 4 bots).
