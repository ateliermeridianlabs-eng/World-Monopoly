--!strict
-- Luau port of src/engine/bot.ts.

local Data = require("./Data")
local Game = require("./Game")
local Types = require("./Types")

type GameState = Types.GameState
type Player = Types.Player
type Trip = { kind: string, dest: number, score: number }
type TradeOffer = Types.TradeOffer
type BuildOption = { i: number, check: Types.BuildCheck }

local BUY_RESERVE = 200
local BUILD_RESERVE = 150
-- A trip may cost at most this share of the bot's cash.
local TRAVEL_CASH_SHARE = 0.05
-- A trip must save at least this many times its cost.
local TRAVEL_MARGIN = 1.5

local Bot = {}

local function buyIfAffordable(s: GameState, p: Player)
	local pending = s.pendingBuy
	if pending ~= nil and p.cash - (Game.square(pending).price or 0) >= BUY_RESERVE then
		Game.buy(s)
	end
end

-- Rent `p` would pay landing on square `i` now (cities only; fees elsewhere are small).
local function expectedRent(s: GameState, p: Player, i: number): number
	local owner = Game.ownerOf(s, i)
	if not owner or owner.id == p.id or Game.square(i).type ~= "city" then
		return 0
	end
	return Game.cityRent(s, i)
end

-- The best flight or sail, or nil. Only forward along the track without passing New Year, so it never skips
-- a payout. It skips the squares in between: worth the rent the bot would expect to pay there (each square ahead
-- is landed on about once in AVG_ROLL), minus the lap income those squares would have earned, minus the fare.
-- Taken only when that saving is at least TRAVEL_MARGIN times the cost and the fare is small next to its cash.
local function bestTrip(s: GameState, p: Player): Trip?
	local RULES = Data.RULES
	-- Average squares moved per roll (two dice): the chance of landing on a given square ahead is about 1 / 7.
	local AVG_ROLL = (RULES.dice.count * (RULES.dice.sides + 1)) / 2
	local SIZE = Data.SIZE
	local here = p.position
	local options: { { kind: string, dest: number, fare: number } } = {}
	if s.canFly and Game.square(here).type == "airport" then
		for _, a in Data.AIRPORTS do
			if a ~= here then
				table.insert(options, { kind = "fly", dest = a, fare = Game.flightFare(s, a) })
			end
		end
	end
	if s.canSail and Game.square(here).type == "seaport" then
		for _, r in Game.seaRoutesFrom(here) do
			table.insert(options, { kind = "sail", dest = r.dest, fare = Game.sailFare(s, r.dest) })
		end
	end
	local best: Trip? = nil
	for _, o in options do
		-- would pass New Year or go back
		if o.dest > here and not (o.fare > p.cash * TRAVEL_CASH_SHARE) then
			local skipped = o.dest - here
			local rentAvoided = 0
			for i = here + 1, o.dest - 1 do
				rentAvoided += expectedRent(s, p, i) / AVG_ROLL
			end
			local lapLoss = Game.lapIncomeFor(p.lapProgress + SIZE - here) - Game.lapIncomeFor(p.lapProgress + SIZE - o.dest)
			local cost = o.fare + lapLoss
			local score = rentAvoided - cost
			if skipped > 0 and rentAvoided >= cost * TRAVEL_MARGIN and score > 0 and (not best or score > best.score) then
				best = { kind = o.kind, dest = o.dest, score = score }
			end
		end
	end
	return best
end

-- Plays one step of the current bot's turn: roll, or (after rolling) buy, travel, build, end.
function Bot.botStep(s: GameState)
	if s.phase == "roll" then
		Game.roll(s)
		return
	end
	if s.phase ~= "action" then
		return
	end
	local p = Game.currentPlayer(s)
	buyIfAffordable(s, p)
	-- At most one trip a turn (the engine allows one flight or one sail), then buy where it arrived.
	local trip = bestTrip(s, p)
	if trip then
		if trip.kind == "fly" then
			Game.fly(s, trip.dest)
		else
			Game.sail(s, trip.dest)
		end
		buyIfAffordable(s, p)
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
