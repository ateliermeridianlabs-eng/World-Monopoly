# World Monopoly: Roblox port (engine only)

This folder holds the Roblox port: the rules engine from `src/engine/` rewritten in Luau, plus the Rojo project that loads the shared `data/*.json`.

**Done:** the engine (rules, seeded RNG, bots, trading, flights by fare band, seaports and sailing, lap income) and a server script that plays a bot-only game and prints the result.
**Not done:** client GUI, board rendering, input, networking (RemoteEvents), saving. Those are later stages.

## Layout

| Path | What |
| --- | --- |
| `default.project.json` | Rojo project. Maps `src/shared` to `ReplicatedStorage.Shared`, the repo's `../data` to `ReplicatedStorage.GameData`, and `src/server` to `ServerScriptService.Server`. |
| `src/shared/Engine/Types.luau` | Port of `types.ts` (`--!strict` type definitions). |
| `src/shared/Engine/Rng.luau` | Port of `rng.ts`: mulberry32 using `bit32` and an exact `Math.imul` emulation. Gives the same sequence as TS for any seed. |
| `src/shared/Engine/Data.luau` | Port of `data.ts`. Takes the decoded JSON through `Data.load({ board, sections, rules, roles, cards })`. |
| `src/shared/Engine/Game.luau` | Port of `game.ts`. Same function names, same rules, same order of random draws. |
| `src/shared/Engine/Bot.luau` | Port of `bot.ts`. |
| `src/server/Main.server.luau` | Smoke test: plays a 4-bot game with seed 1 and prints the winner, each player's cash and net worth, and the last log lines. |
| `parity/` | Parity test against the TS engine (see below). Not synced into Roblox. |

There are no copies of the game data here. Rojo turns each `data/*.json` file into a ModuleScript that returns a table (`GameData.board`, `GameData.rules`, ...), so changes to `data/` show up on the next build or sync. The engine reads every number from those tables when it runs and has no game numbers of its own.

## Build and run in Roblox

You need [Rojo](https://rojo.space) 7.4 or later, which reads `.luau` files.

```bash
cd roblox
rojo build default.project.json -o world-monopoly.rbxlx   # then open the place in Studio and press Play
# or live sync: run `rojo serve` and connect from the Rojo plugin in Studio
```

Press Play. The Output window shows lines like `[WorldMonopoly] seed 1: Bot N (role) wins after R rounds, S bot steps.`, then one line per player. With the same data, the TS engine gives the same result for `createGame` with seed 1, the first 4 roles in `roles.json` and the default round limit.

Notes:
- Engine modules load each other with string requires (`require("./Game")`), which Roblox has supported since its [require-by-string release](https://devforum.roblox.com/t/introducing-require-by-string/3405078). The same code runs in the standalone `luau` CLI. If an older Studio rejects the strings, change them to `require(script.Parent.Game)`.
- JSON `null` values (for example the top income tax bracket's `netWorthBelow`, or `image`) become `nil`. The engine expects this.

## Using the engine

```lua
local Data = require(ReplicatedStorage.Shared.Engine.Data)
local Game = require(ReplicatedStorage.Shared.Engine.Game)
local Bot = require(ReplicatedStorage.Shared.Engine.Bot)
local GameData = ReplicatedStorage.GameData
Data.load({ board = require(GameData.board), sections = require(GameData.sections),
  rules = require(GameData.rules), roles = require(GameData.roles), cards = require(GameData.cards) })
local s = Game.createGame({ { name = "A", isBot = true, roleId = "banker" }, ... }, seed, roundLimit)
Bot.botStep(s)  -- or Game.roll / buy / build / sellBuilding / fly / sail / endTurn / executeTrade
```

Outside Roblox, pass any decoded JSON tables to `Data.load`. `parity/Json.luau` is a small decoder for that; inside Roblox, use the Rojo modules or `HttpService:JSONDecode`.

### Differences from the TS API

- **Indexing:** values stay 0-based, the same as in TS and the data. This covers square indexes and positions, player ids, `s.current`, `s.winner`, `s.pendingBuy`, deck entries and `owners`/`levels` keys. Luau arrays are 1-based, so use `s.players[id + 1]`, `Data.BOARD[index + 1]` and `Data.CARDS[cardIndex + 1]`. `Game.square(i)` and `Game.playerById(s, id)` handle the offset for you.
- **State:** it has the same shape as `GameState`, and `s.rng` holds the same signed 32-bit value. `null` fields are `nil`.
- **Errors:** where TS throws, Luau calls `error(...)` with the same message. Use `pcall` in UI code.
- **`canBuild`:** returns `{ ok, cost, fees, reason }` (`cost = 0`, `fees = {}` when `ok` is false). TS returns a tagged union.
- **Constants:** `AIRPORTS`, `SEAPORTS`, `HOTEL`, `SIZE`, `FLIGHTS` and `SEA_ROUTES` live on `Data` (`Data.AIRPORTS` etc.) and are set by `Data.load`. TS computes them at import time.
- **`lapIncome`:** `Game.lapIncome(p)` matches TS; `Game.lapIncomeFor(lapProgress)` takes the progress directly (the TS bot spreads a copy of the player instead).
- **`createGame` without a seed:** uses `os.time() * 1000`, where TS uses `Date.now()`. Pass a seed when you need a reproducible game.
- **Extra exports:** `Game.jsRound` (JS `Math.round`), `Game.stableSort` (JS `sort` is stable and `table.sort` is not, and tie order affects bots and debt liquidation) and `Game.sumFees`.

## Parity test

`parity/run.sh` runs the TS engine (`scripts/parity-dump.ts`) and the Luau engine (`parity/harness.luau`, run by the standalone `luau` CLI) on the same seeds and compares the output line by line.

```bash
roblox/parity/run.sh            # seeds 1..200, round cap 400 (CI runs this on every PR)
roblox/parity/run.sh 1000 50    # 50 games starting at seed 1000
```

Requirements: `npm install` at the repo root and a `luau` binary. The script uses `$LUAU` if set, then `luau` on your PATH. Failing both, it downloads the Linux release from github.com/luau-lang/luau into `roblox/.tools/` (gitignored).

What gets compared, for every game:
- The full state digest after every bot step: turn, current player, phase, RNG state, dice, pending buy, fly flag, winner, deck order, each player's cash, position, laps and flags, every owner and building level, the last event, and the log length plus a hash of the whole log text.
- Every trade, flight and building sale the driver tries, including the `validateTrade` error message.
- The final result: winner, rounds, and each player's cash and net worth.
- The final 200 log lines, byte for byte.

The driver changes the setup between games so that more rules get exercised:
- 2 to 6 players with shuffled roles.
- Round limit of 0 (with the cap), 30, or the `rules.json` default.
- Random trades, flights and building sales.
- Every 4th game starts with +$6,000 and a full section per player, so hotels, hotel fees and hotel-level disasters come up.
- One fixed scenario covers Banker interest at New Year.

The luau CLI cannot read files, so `run.sh` passes the contents of `data/*.json` to the harness as arguments. Because `data/` may be edited while the test runs, the script hashes the data files before and after and reruns (up to 3 times) if they changed.

Result at the time of writing: 201/201 games identical on seeds 1..200 plus the scenario, 142,171 per-step digests. Large seeds (1731400000000 and up) and negative seeds also match. Re-run it after changing the engine on either side.

`luau-analyze roblox/src/shared/Engine/*.luau roblox/parity/*.luau` type-checks the modules with no errors.

## Not done / known gaps

- No client GUI, no RemoteEvents, no player input. `Main.server.luau` only runs bots.
- The Rojo build was not run as part of this port (only the luau CLI was), so the first Studio session is the first real in-Roblox run.
- `money()` formatting matches `toLocaleString('en-US')` for whole dollars. That is the only case the engine produces with the current data.
