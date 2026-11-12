--!strict
-- Luau port of src/engine/bot.ts.

local Game = require("./Game")
local Types = require("./Types")

type GameState = Types.GameState
type TradeOffer = Types.TradeOffer
type BuildOption = { i: number, check: Types.BuildCheck }

local BUY_RESERVE = 200
local BUILD_RESERVE = 150

local Bot = {}

-- Plays one step of the current bot's turn: roll, or (after rolling) buy/build/end.
function Bot.botStep(s: GameState)
	if s.phase == "roll" then
		Game.roll(s)
		return
	end
	if s.phase ~= "action" then
		return
	end
	local p = Game.currentPlayer(s)
	local pending = s.pendingBuy
	if pending ~= nil and p.cash - (Game.square(pending).price or 0) >= BUY_RESERVE then
		Game.buy(s)
	end
	-- Build cheapest-first on the least developed cities while cash stays above the reserve.
	for _ = 1, 20 do
		local options: { BuildOption } = {}
		for _, i in Game.ownedBy(s, p.id) do
			if Game.square(i).type == "city" then
				local check = Game.canBuild(s, i)
				if check.ok then
					table.insert(options, { i = i, check = check })
				end
			end
		end
		options = Game.stableSort(options, function(a: BuildOption, b: BuildOption): number
			local d = Game.levelOf(s, a.i) - Game.levelOf(s, b.i)
			if d ~= 0 then
				return d
			end
			return (Game.square(a.i).price or 0) - (Game.square(b.i).price or 0)
		end)
		local nextOpt = options[1]
		if not nextOpt or not nextOpt.check.ok then
			break
		end
		local total = nextOpt.check.cost + Game.sumFees(nextOpt.check.fees)
		if p.cash - total < BUILD_RESERVE then
			break
		end
		Game.build(s, nextOpt.i)
	end
	Game.endTurn(s)
end

-- Bots accept a trade when what they receive is worth at least 30% more than what they give.
function Bot.botAcceptsTrade(s: GameState, t: TradeOffer): boolean
	local function value(xs: { number }): number
		local sum = 0
		for _, i in xs do
			sum = sum + (Game.square(i).price or 0) + (if Game.square(i).type == "city" then Game.buildingValue(s, i) else 0)
		end
		return sum
	end
	local gives = value(t.get) + math.max(0, -t.cash)
	local gets = value(t.give) + math.max(0, t.cash)
	return gets > 0 and gets >= gives * 1.3
end

return Bot
