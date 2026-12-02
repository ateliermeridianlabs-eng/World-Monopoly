--!strict
-- Luau port of src/engine/game.ts. Function names, rules, RNG draw order and float
-- arithmetic order follow the TS file line by line so both engines produce identical
-- games for the same seed (checked by roblox/parity).
--
-- Indexing: square indexes, player ids and `s.current` are 0-based values (as in TS and
-- data/*.json). Arrays are 1-based Luau arrays: BOARD[i + 1], s.players[id + 1].
-- Errors that TS throws are raised with error(); callers can pcall.

local Data = require("./Data")
local Rng = require("./Rng")
local Types = require("./Types")

type GameState = Types.GameState
type Player = Types.Player
type PlayerSetup = Types.PlayerSetup
type Role = Types.Role
type Square = Types.Square
type Card = Types.Card
type TradeOffer = Types.TradeOffer
type FeeLine = Types.FeeLine
type BuildCheck = Types.BuildCheck
type Flight = Types.Flight
type SeaRoute = Types.SeaRoute

local nextRandom, randomInt, shuffle = Rng.nextRandom, Rng.randomInt, Rng.shuffle

local MAX_LOG = 200

local Game = {}

-- ---------- JS compatibility helpers ----------

-- JS Math.round: nearest integer, halves toward +infinity.
local function jsRound(x: number): number
	local f = math.floor(x)
	if x - f >= 0.5 then
		return f + 1
	end
	return f
end
Game.jsRound = jsRound

-- `x ?? d`
local function orElse<T>(x: T?, d: T): T
	if x == nil then
		return d
	end
	return x
end

-- Stable sort (JS Array.prototype.sort is stable; table.sort is not). Returns a new array.
local function stableSort<T>(items: { T }, cmp: (T, T) -> number): { T }
	local a = table.clone(items)
	for i = 2, #a do
		local v = a[i]
		local j = i - 1
		while j >= 1 and cmp(a[j], v) > 0 do
			a[j + 1] = a[j]
			j -= 1
		end
		a[j + 1] = v
	end
	return a
end
Game.stableSort = stableSort

local function filter<T>(items: { T }, pred: (T) -> boolean): { T }
	local out = {}
	for _, v in items do
		if pred(v) then
			table.insert(out, v)
		end
	end
	return out
end

local function sumFees(fees: { FeeLine }): number
	local total = 0
	for _, f in fees do
		total += f.amount
	end
	return total
end
Game.sumFees = sumFees

-- money(n): `$${Math.round(n).toLocaleString('en-US')}`
function Game.money(n: number): string
	local r = jsRound(n)
	local neg = r < 0
	local digits = string.format("%d", math.abs(r))
	local grouped = digits:reverse():gsub("(%d%d%d)", "%1,"):reverse()
	if grouped:sub(1, 1) == "," then
		grouped = grouped:sub(2)
	end
	return "$" .. (if neg then "-" else "") .. grouped
end
local money = Game.money

-- ---------- setup ----------

function Game.createGame(setups: { PlayerSetup }, seed: number?, roundLimit: number?): GameState
	Data.assertLoaded()
	local RULES = Data.RULES
	local seedValue: number = if seed == nil then os.time() * 1000 else seed
	local limit: number = if roundLimit == nil then RULES.roundLimit.default else roundLimit
	if #setups < RULES.players.min or #setups > RULES.players.max then
		error(`need {RULES.players.min}-{RULES.players.max} players`)
	end
	local seen: { [string]: boolean } = {}
	for _, su in setups do
		if seen[su.roleId] then
			error("roles must be unique")
		end
		seen[su.roleId] = true
	end
	local players: { Player } = {}
	for i, su in setups do
		local role = Data.roleById[su.roleId]
		if not role then
			error(`unknown role {su.roleId}`)
		end
		table.insert(players, {
			id = i - 1,
			name = su.name,
			color = Data.PLAYER_COLORS[i],
			isBot = su.isBot,
			roleId = su.roleId,
			cash = RULES.startingCash + orElse(role.startingCashDelta, 0),
			position = 0,
			laps = 0,
			lapProgress = 0,
			bankrupt = false,
			skipNextTurn = false,
			skipAirportIncome = false,
		})
	end
	local state: GameState = {
		version = 4,
		players = players,
		owners = {},
		levels = {},
		current = 0,
		phase = "roll",
		turn = 1,
		roundLimit = limit,
		dice = nil,
		pendingBuy = nil,
		canFly = false,
		canSail = false,
		lastEvent = nil,
		deck = {},
		rng = Rng.toInt32(seedValue),
		winner = nil,
		log = {},
	}
	local cardIdx = {}
	for c = 0, #Data.CARDS - 1 do
		table.insert(cardIdx, c)
	end
	state.deck = shuffle(state, cardIdx)
	Game.log(state, `Game started. {players[1].name} goes first.`)
	return state
end

-- ---------- queries ----------

function Game.square(index: number): Square
	return Data.BOARD[index + 1]
end
local square = Game.square

function Game.roleOf(p: Player): Role
	return Data.roleById[p.roleId]
end
local roleOf = Game.roleOf

function Game.playerById(s: GameState, id: number): Player
	return s.players[id + 1]
end

function Game.currentPlayer(s: GameState): Player
	return s.players[s.current + 1]
end
local currentPlayer = Game.currentPlayer

function Game.ownerOf(s: GameState, index: number): Player?
	local id = s.owners[index]
	if id == nil then
		return nil
	end
	return s.players[id + 1]
end
local ownerOf = Game.ownerOf

function Game.levelOf(s: GameState, index: number): number
	return orElse(s.levels[index], 0)
end
local levelOf = Game.levelOf

-- Ascending square order, like Object.keys on integer keys in JS.
function Game.ownedBy(s: GameState, playerId: number): { number }
	local out = {}
	for i = 0, Data.SIZE - 1 do
		if s.owners[i] == playerId then
			table.insert(out, i)
		end
	end
	return out
end
local ownedBy = Game.ownedBy

function Game.sectionCities(sectionId: string): { number }
	return Data.citiesBySection[sectionId] or {}
end
local sectionCities = Game.sectionCities

function Game.sectionUtilities(sectionId: string): { number }
	return Data.utilitiesBySection[sectionId] or {}
end
local sectionUtilities = Game.sectionUtilities

function Game.isOver(s: GameState): boolean
	return s.phase == "gameOver"
end
local isOver = Game.isOver

function Game.activePlayers(s: GameState): { Player }
	return filter(s.players, function(p)
		return not p.bankrupt
	end)
end
local activePlayers = Game.activePlayers

function Game.tierOf(price: number): any
	for _, t in Data.RULES.tiers do
		if price <= t.maxPrice then
			return t
		end
	end
	return nil
end
local tierOf = Game.tierOf

function Game.buildCost(index: number, player: Player): number
	local base = tierOf(square(index).price :: number).houseCost
	return jsRound(base * orElse(roleOf(player).buildCostMultiplier, 1))
end
local buildCost = Game.buildCost

function Game.buildingValue(s: GameState, index: number): number
	return tierOf(square(index).price :: number).houseCost * levelOf(s, index)
end
local buildingValue = Game.buildingValue

function Game.netWorth(s: GameState, p: Player): number
	local sum = p.cash
	for _, i in ownedBy(s, p.id) do
		sum = sum + orElse(square(i).price, 0) + (if square(i).type == "city" then buildingValue(s, i) else 0)
	end
	return sum
end
local netWorth = Game.netWorth

local function countInSection(s: GameState, playerId: number, sectionId: string, utilities: boolean): number
	local n = 0
	for _, i in sectionCities(sectionId) do
		if s.owners[i] == playerId then
			n += 1
		end
	end
	if utilities then
		for _, i in sectionUtilities(sectionId) do
			if s.owners[i] == playerId then
				n += 1
			end
		end
	end
	return n
end

function Game.sectionBonus(s: GameState, owner: Player, sectionId: string): number
	local r = Data.RULES.rent
	local owned = countInSection(s, owner.id, sectionId, r.sectionBonusCounts == "citiesAndUtilities")
	local cap = orElse(roleOf(owner).sectionBonusCap, r.sectionBonusCap)
	return math.min(cap, r.sectionBonusPerExtraSquare * math.max(0, owned - 1))
end
local sectionBonus = Game.sectionBonus

function Game.cityRent(s: GameState, index: number): number
	local owner = ownerOf(s, index)
	local sq = square(index)
	local r = Data.RULES.rent
	local base = math.max(r.minimumBaseRent, jsRound(((sq.price :: number) * r.baseRentPercentOfPrice) / 100))
	local raw = base * r.levelMultipliers[levelOf(s, index) + 1]
	if owner then
		return jsRound(raw * (1 + sectionBonus(s, owner, sq.section :: string)))
	end
	return raw
end
local cityRent = Game.cityRent

-- Owner bonus on fees and fares at an airport or seaport: +bonus for each other square of that type the owner has.
function Game.transportMultiplier(s: GameState, owner: Player, kind: string): number
	local own = 0
	for _, i in (if kind == "airport" then Data.AIRPORTS else Data.SEAPORTS) do
		if s.owners[i] == owner.id then
			own += 1
		end
	end
	local bonus = if kind == "airport" then Data.RULES.airports.bonusPerExtraAirport else Data.RULES.seaports.bonusPerExtraSeaport
	return 1 + bonus * math.max(0, own - 1)
end

-- A fee or fare of `base` at airport/seaport `index`, paid by `payer`: owner bonus, then the payer's role discount.
function Game.travelFee(s: GameState, index: number, payer: Player, base: number): number
	local owner = ownerOf(s, index)
	local kind = if square(index).type == "seaport" then "seaport" else "airport"
	local mult = if owner then Game.transportMultiplier(s, owner, kind) else 1
	return jsRound(base * mult * orElse(roleOf(payer).travelFeeMultiplier, 1))
end
local travelFee = Game.travelFee

-- The flight between two airports (its band and distance).
function Game.flightBetween(a: number, b: number): Flight
	local f = Data.flightByPair[`{math.min(a, b)}-{math.max(a, b)}`]
	if not f then
		error("bad destination")
	end
	return f
end

function Game.flightBand(a: number, b: number): any
	local id = Game.flightBetween(a, b).band
	for _, x in Data.RULES.airports.flightBands do
		if x.id == id then
			return x
		end
	end
	error(`unknown flight band {id}`)
end

-- Sea routes from seaport `from`, each with the port at its other end.
function Game.seaRoutesFrom(from: number): { { route: SeaRoute, dest: number } }
	local out = {}
	for _, r in Data.SEA_ROUTES do
		if r.a == from or r.b == from then
			table.insert(out, { route = r, dest = if r.a == from then r.b else r.a })
		end
	end
	return out
end

-- Lap income a player would get at New Year now: amount x min(1, lapProgress / board size), rounded down.
-- Takes the progress itself so the bot can ask "what if" without copying the player (TS spreads the player).
function Game.lapIncomeFor(lapProgress: number): number
	local l = Data.RULES.lapIncome
	local share = math.min(1, lapProgress / Data.SIZE)
	return math.floor((l.amount * share) / l.roundDownTo) * l.roundDownTo
end

function Game.lapIncome(p: Player): number
	return Game.lapIncomeFor(p.lapProgress)
end

-- Multiplier on build fees a meter owner earns.
function Game.utilityMultiplier(s: GameState, owner: Player, sectionId: string): number
	local u = Data.RULES.utilities
	local m = 1
	local all = true
	for _, i in sectionUtilities(sectionId) do
		if s.owners[i] ~= owner.id then
			all = false
			break
		end
	end
	if all then
		m *= u.allFourMetersMultiplier
	end
	local control = roleOf(owner).alwaysControlBonus or countInSection(s, owner.id, sectionId, false) >= u.controlBonusMajorityOfCities
	if control then
		m *= u.controlBonusMultiplier
	end
	return math.min(m, u.maxMultiplier)
end
local utilityMultiplier = Game.utilityMultiplier

-- Utility build fees the builder pays for raising `index` by one level.
function Game.utilityFees(s: GameState, index: number, builder: Player): { FeeLine }
	local u = Data.RULES.utilities
	local sectionId = square(index).section :: string
	local hotel = levelOf(s, index) + 1 == Data.HOTEL
	local base = if hotel then u.feePerHotel else u.feePerHouse
	local lines: { FeeLine } = {}
	for _, meter in sectionUtilities(sectionId) do
		local owner = ownerOf(s, meter)
		if owner and owner.id == builder.id then
			continue
		end
		local surcharge = orElse(roleOf(builder).utilityFeeMultiplier, 1)
		local active = owner ~= nil and not owner.bankrupt and (not u.requiresCityInSection or countInSection(s, owner.id, sectionId, false) > 0)
		if active and owner then
			table.insert(lines, { meter = meter, to = owner, amount = jsRound(base * surcharge * utilityMultiplier(s, owner, sectionId)) })
		else
			table.insert(lines, { meter = meter, to = nil, amount = jsRound(base * surcharge) })
		end
	end
	return lines
end
local utilityFees = Game.utilityFees

local function notOk(reason: string): BuildCheck
	return { ok = false, cost = 0, fees = {}, reason = reason }
end

function Game.canBuild(s: GameState, index: number): BuildCheck
	local p = currentPlayer(s)
	local sq = square(index)
	if s.phase ~= "action" then
		return notOk("Roll first")
	end
	if sq.type ~= "city" then
		return notOk("Only cities take buildings")
	end
	if s.owners[index] ~= p.id then
		return notOk("You do not own this city")
	end
	local level = levelOf(s, index)
	if level >= Data.HOTEL then
		return notOk("Already has a hotel")
	end
	local section = sq.section :: string
	if level + 1 == Data.HOTEL and Data.RULES.building.hotelRequiresFullSection and countInSection(s, p.id, section, false) < #sectionCities(section) then
		return notOk(`Hotel needs all {#sectionCities(section)} cities in {Data.sectionById[section].name}`)
	end
	local cost = buildCost(index, p)
	local fees = utilityFees(s, index, p)
	local total = cost + sumFees(fees)
	if p.cash < total then
		return notOk(`Needs {money(total)} (build + utility fees)`)
	end
	return { ok = true, cost = cost, fees = fees, reason = nil }
end
local canBuild = Game.canBuild

function Game.incomeTaxRate(s: GameState, p: Player): number
	local flat = roleOf(p).flatIncomeTax
	if flat ~= nil then
		return flat
	end
	local worth = netWorth(s, p)
	for _, b in Data.RULES.salary.incomeTaxBrackets do
		if b.netWorthBelow == nil or worth < b.netWorthBelow then
			return b.rate
		end
	end
	error("no income tax bracket matched")
end
local incomeTaxRate = Game.incomeTaxRate

function Game.costOfLiving(s: GameState, p: Player): number
	local c = Data.RULES.costOfLiving
	local tierSum = 0
	for _, i in ownedBy(s, p.id) do
		if square(i).type == "city" then
			tierSum = tierSum + tierOf(square(i).price :: number).level
		end
	end
	local amount = math.max(c.minimum, tierSum * c.perTierLevel)
	if p.laps < c.gracePeriodLaps then
		amount *= c.gracePeriodMultiplier
	end
	amount *= orElse(roleOf(p).costOfLivingMultiplier, 1)
	return jsRound(amount)
end
local costOfLiving = Game.costOfLiving

-- ---------- internals ----------

function Game.log(s: GameState, line: string)
	table.insert(s.log, line)
	local extra = #s.log - MAX_LOG
	if extra > 0 then
		table.move(s.log, extra + 1, #s.log, 1)
		for k = #s.log, #s.log - extra + 1, -1 do
			s.log[k] = nil
		end
	end
end
local log = Game.log

local function receive(p: Player, amount: number)
	p.cash += amount
end

local goBankrupt: (GameState, Player) -> ()

local function liquidate(s: GameState, p: Player)
	local RULES = Data.RULES
	local refund = RULES.building.sellRefundPercent / 100
	local function cities(): { number }
		local developed = filter(ownedBy(s, p.id), function(i)
			return levelOf(s, i) > 0
		end)
		return stableSort(developed, function(a, b)
			return levelOf(s, b) - levelOf(s, a)
		end)
	end
	while p.cash < 0 and #cities() > 0 do
		local i = cities()[1]
		s.levels[i] = levelOf(s, i) - 1
		p.cash += jsRound(tierOf(square(i).price :: number).houseCost * refund)
		log(s, `{p.name} sold a building in {square(i).name} to cover debt.`)
	end
	local sale = RULES.bankruptcy.propertySaleRefundPercent / 100
	local props = stableSort(ownedBy(s, p.id), function(a, b)
		return orElse(square(a).price, 0) - orElse(square(b).price, 0)
	end)
	while p.cash < 0 and #props > 0 do
		local i = table.remove(props, 1) :: number
		s.owners[i] = nil
		p.cash += jsRound(orElse(square(i).price, 0) * sale)
		log(s, `{p.name} sold {square(i).name} to the bank to cover debt.`)
	end
end

-- Pays `amount`, liquidating assets if needed. Returns false if the payer went bankrupt.
local function pay(s: GameState, p: Player, amount: number, to: Player?, reason: string): boolean
	if amount <= 0 then
		return true
	end
	p.cash -= amount
	if p.cash < 0 then
		liquidate(s, p)
	end
	local shortfall = math.max(0, -p.cash)
	if to then
		receive(to, amount - shortfall)
	end
	log(s, `{p.name} paid {money(amount - shortfall)}{if to then ` to {to.name}` else ""} ({reason}).`)
	if shortfall > 0 then
		goBankrupt(s, p)
		return false
	end
	return true
end

local function finish(s: GameState, winner: Player)
	s.phase = "gameOver"
	s.winner = winner.id
	s.pendingBuy = nil
	s.canFly = false
	s.canSail = false
	log(s, `🏆 {winner.name} wins.`)
end

goBankrupt = function(s: GameState, p: Player)
	p.bankrupt = true
	p.cash = 0
	for _, i in ownedBy(s, p.id) do
		s.owners[i] = nil
		s.levels[i] = nil
	end
	log(s, `💥 {p.name} is bankrupt.`)
	local left = activePlayers(s)
	if #left == 1 then
		finish(s, left[1])
	end
end

local function payCheckpoint(s: GameState, p: Player)
	if roleOf(p).noSalary then
		return
	end
	local gross = Data.RULES.salary.perCheckpoint
	local rate = incomeTaxRate(s, p)
	local net = jsRound(gross * (1 - rate))
	receive(p, net)
	log(s, `{p.name} collected {money(net)} salary ({jsRound(rate * 100)}% income tax).`)
end

-- Every way of reaching or passing New Year goes through move(), which calls this.
local function newYear(s: GameState, p: Player)
	local income = Game.lapIncome(p)
	local walked = math.min(p.lapProgress, Data.SIZE)
	p.lapProgress = 0
	p.laps += 1
	receive(p, income)
	log(s, `{p.name} collected {money(income)} lap income ({walked} of {Data.SIZE} squares walked).`)
	local role = roleOf(p)
	-- TS: `role.interestRate && ...` (0 is falsy in JS)
	if role.interestRate and role.interestRate ~= 0 and p.cash > orElse(role.interestAbove, 0) then
		local interest = jsRound((p.cash - orElse(role.interestAbove, 0)) * role.interestRate)
		receive(p, interest)
		log(s, `{p.name} earned {money(interest)} interest.`)
	end
	local propValue = 0
	for _, i in ownedBy(s, p.id) do
		propValue = propValue + orElse(square(i).price, 0)
	end
	local tax = jsRound((propValue * Data.RULES.propertyTax.percentOfPropertyValue) / 100 * orElse(role.propertyTaxMultiplier, 1))
	log(s, `🎆 {p.name} reached New Year (lap {p.laps}).`)
	pay(s, p, tax, nil, "property tax")
end

-- Moves along the track: forward (each square counts toward lap income; pays every checkpoint and New Year
-- passed) or backward (pays and counts nothing). The only way to reach New Year.
local function move(s: GameState, p: Player, steps: number)
	local SIZE = Data.SIZE
	if steps < 0 then
		p.position = (p.position + steps + SIZE * 10) % SIZE
		return
	end
	local k = 0
	while k < steps and not p.bankrupt do
		p.position = (p.position + 1) % SIZE
		p.lapProgress += 1
		local sq = square(p.position)
		if sq.checkpoint then
			payCheckpoint(s, p)
		end
		if p.position == 0 then
			newYear(s, p)
		end
		k += 1
	end
end

local function moveTo(s: GameState, p: Player, target: number)
	move(s, p, (target - p.position + Data.SIZE) % Data.SIZE)
end

-- Airport landing fee or seaport docking fee for landing on `index`.
local function landingFee(s: GameState, p: Player, index: number, multiplier: number?)
	local owner = ownerOf(s, index)
	if not owner or owner.id == p.id then
		return
	end
	local port = square(index).type == "seaport"
	local fee = travelFee(s, index, p, if port then Data.RULES.seaports.dockingFee else Data.RULES.airports.landingFee) * orElse(multiplier, 1)
	if port then
		pay(s, p, fee, owner, `docking fee at {square(index).name}`)
		return
	end
	if owner.skipAirportIncome then
		owner.skipAirportIncome = false
		log(s, `{owner.name}'s airport income was skipped (flight delayed).`)
		return
	end
	pay(s, p, fee, owner, `landing fee at {square(index).name}`)
end

local drawCard: (GameState, Player, number) -> ()
local disaster: (GameState, string) -> ()

local function resolveLanding(s: GameState, p: Player, depth: number?)
	local d = orElse(depth, 0)
	if p.bankrupt or s.phase == "gameOver" then
		return
	end
	local sq = square(p.position)
	log(s, `{p.name} landed on {sq.name}.`)
	local t = sq.type
	if t == "city" or t == "utility" or t == "airport" or t == "seaport" then
		local owner = ownerOf(s, sq.index)
		if not owner then
			s.pendingBuy = sq.index
		elseif owner.id ~= p.id and t == "city" then
			pay(s, p, cityRent(s, sq.index), owner, `rent in {sq.name}`)
		elseif t == "airport" or t == "seaport" then
			landingFee(s, p, sq.index)
		end
		if t == "airport" then
			s.canFly = true
		end
		if t == "seaport" then
			s.canSail = true
		end
	elseif t == "tax" then
		pay(s, p, Data.RULES.taxSquare.amount, nil, "tax office")
	elseif t == "event" then
		if d < 3 then
			drawCard(s, p, d)
		end
	elseif t == "disaster" then
		disaster(s, sq.section :: string)
	end
end

local function cardIndexes(): { number }
	local out = {}
	for c = 0, #Data.CARDS - 1 do
		table.insert(out, c)
	end
	return out
end

drawCard = function(s: GameState, p: Player, depth: number)
	local SIZE = Data.SIZE
	if #s.deck == 0 then
		s.deck = shuffle(s, cardIndexes())
	end
	local card: Card = Data.CARDS[(table.remove(s.deck, 1) :: number) + 1]
	s.lastEvent = { title = card.name, text = card.text, kind = card.kind }
	log(s, `🃏 {p.name} drew "{card.name}": {card.text}`)
	local e = card.effect
	local t = e.type
	if t == "gain" then
		receive(p, e.amount :: number)
	elseif t == "gainPerProperty" then
		receive(p, (e.amount :: number) * #ownedBy(s, p.id))
	elseif t == "gainAndMove" then
		receive(p, e.amount :: number)
		move(s, p, e.steps :: number)
		resolveLanding(s, p, depth + 1)
	elseif t == "payAndSkip" then
		p.skipNextTurn = true
		pay(s, p, e.amount :: number, nil, card.name)
	elseif t == "skipAirportIncome" then
		p.skipAirportIncome = true
	elseif t == "payPercentCash" then
		pay(s, p, jsRound((p.cash * (e.percent :: number)) / 100), nil, card.name)
	elseif t == "pay" then
		pay(s, p, e.amount :: number, nil, card.name)
	elseif t == "payPerCityInSection" then
		local sectionId = square(p.position).section
		local n = if sectionId then countInSection(s, p.id, sectionId, false) else 0
		pay(s, p, (e.amount :: number) * n, nil, card.name)
	elseif t == "backToAirport" then
		-- nearest airport strictly behind (stable sort by distance, first wins)
		local best: number? = nil
		for _, a in Data.AIRPORTS do
			local d = (p.position - a + SIZE) % SIZE
			if d > 0 and (best == nil or d < best) then
				best = d
			end
		end
		move(s, p, -(best :: number))
		resolveLanding(s, p, depth + 1)
	elseif t == "nearestAirport" then
		local best: number? = nil
		for _, a in Data.AIRPORTS do
			local d = (a - p.position + SIZE) % SIZE
			if d > 0 and (best == nil or d < best) then
				best = d
			end
		end
		move(s, p, best :: number)
		if not p.bankrupt then
			log(s, `{p.name} landed on {square(p.position).name}.`)
			if not ownerOf(s, p.position) then
				s.pendingBuy = p.position
			else
				landingFee(s, p, p.position, e.feeMultiplier)
			end
			s.canFly = true
		end
	elseif t == "nearestSeaport" then
		local best: number? = nil
		for _, a in Data.SEAPORTS do
			local d = (a - p.position + SIZE) % SIZE
			if d > 0 and (best == nil or d < best) then
				best = d
			end
		end
		move(s, p, best :: number)
		if not p.bankrupt then
			log(s, `{p.name} landed on {square(p.position).name}.`)
			if not ownerOf(s, p.position) then
				s.pendingBuy = p.position
			else
				landingFee(s, p, p.position, e.feeMultiplier)
			end
			s.canSail = true
		end
	elseif t == "payPerSeaport" then
		local n = 0
		for _, i in Data.SEAPORTS do
			if s.owners[i] == p.id then
				n += 1
			end
		end
		pay(s, p, (e.amount :: number) * n, nil, card.name)
	elseif t == "advanceTo" then
		moveTo(s, p, e.square :: number)
	elseif t == "move" then
		move(s, p, e.steps :: number)
		resolveLanding(s, p, depth + 1)
	elseif t == "swapPlaces" then
		local others = filter(activePlayers(s), function(o)
			return o.id ~= p.id
		end)
		local o = others[randomInt(s, #others) + 1]
		p.position, o.position = o.position, p.position
		log(s, `{p.name} swapped places with {o.name}.`)
	end
end

disaster = function(s: GameState, sectionId: string)
	local section = Data.sectionById[sectionId]
	local name = section.disasters[randomInt(s, #section.disasters) + 1]
	local destroy = nextRandom(s) < Data.RULES.disasters.destroyChance
	local developed = filter(sectionCities(sectionId), function(i)
		return levelOf(s, i) > 0 and s.owners[i] ~= nil
	end)
	local text: string
	if #developed == 0 then
		text = `{name} hits {section.name}. No buildings there yet, no damage.`
	elseif destroy then
		local hit: { string } = {}
		-- Map<owner, best square> in first-insertion order of owners
		local ownerOrder: { number } = {}
		local byOwner: { [number]: number } = {}
		for _, i in developed do
			local o = s.owners[i]
			local best = byOwner[o]
			if best == nil then
				table.insert(ownerOrder, o)
			end
			if best == nil or levelOf(s, i) > levelOf(s, best) then
				byOwner[o] = i
			end
		end
		for _, o in ownerOrder do
			local i = byOwner[o]
			s.levels[i] = 0
			table.insert(hit, square(i).name)
		end
		text = `{name} destroys all buildings in {table.concat(hit, ", ")}.`
	else
		for _, i in developed do
			s.levels[i] = levelOf(s, i) - 1
		end
		text = `{name} hits {section.name}. Every developed city loses one building level.`
	end
	s.lastEvent = { title = `{name} in {section.name}`, text = text, kind = "disaster" }
	log(s, `⚠️ {text}`)
end

-- ---------- actions ----------

local advance: (GameState) -> ()

function Game.roll(s: GameState)
	if s.phase ~= "roll" then
		error("not in roll phase")
	end
	local p = currentPlayer(s)
	s.lastEvent = nil
	local dice: { number } = {}
	for _ = 1, Data.RULES.dice.count do
		table.insert(dice, 1 + randomInt(s, Data.RULES.dice.sides))
	end
	s.dice = dice
	local steps = 0
	for _, d in dice do
		steps += d
	end
	local parts = {}
	for _, d in dice do
		table.insert(parts, tostring(d))
	end
	log(s, `{p.name} rolled {table.concat(parts, " + ")} = {steps}.`)
	move(s, p, steps)
	resolveLanding(s, p)
	if isOver(s) then
		return
	end
	if not p.bankrupt then
		pay(s, p, costOfLiving(s, p), nil, "cost of living")
	end
	if isOver(s) then
		return
	end
	if p.bankrupt then
		advance(s)
		return
	end
	s.phase = "action"
end

function Game.buy(s: GameState)
	local p = currentPlayer(s)
	local i = s.pendingBuy
	if s.phase ~= "action" or i == nil then
		error("nothing to buy")
	end
	local price = square(i).price :: number
	if p.cash < price then
		error("not enough cash")
	end
	p.cash -= price
	s.owners[i] = p.id
	s.pendingBuy = nil
	log(s, `{p.name} bought {square(i).name} for {money(price)}.`)
end

function Game.build(s: GameState, index: number)
	local check = canBuild(s, index)
	if not check.ok then
		error(check.reason)
	end
	local p = currentPlayer(s)
	p.cash -= check.cost
	for _, f in check.fees do
		p.cash -= f.amount
		if f.to then
			receive(f.to, f.amount)
		end
	end
	s.levels[index] = levelOf(s, index) + 1
	local feeTotal = sumFees(check.fees)
	local what = if s.levels[index] == Data.HOTEL then "a hotel" else `house {s.levels[index]}`
	log(s, `{p.name} built {what} in {square(index).name} for {money(check.cost)} + {money(feeTotal)} utility fees.`)
end

function Game.sellBuilding(s: GameState, index: number)
	local p = currentPlayer(s)
	if s.phase ~= "action" or s.owners[index] ~= p.id or levelOf(s, index) == 0 then
		error("cannot sell here")
	end
	s.levels[index] = levelOf(s, index) - 1
	local refund = jsRound((tierOf(square(index).price :: number).houseCost * Data.RULES.building.sellRefundPercent) / 100)
	receive(p, refund)
	log(s, `{p.name} sold a building in {square(index).name} for {money(refund)}.`)
end

-- Fare for the current player to fly from `from` (default: where they stand) to airport `dest`: the band's fare,
-- owner bonus, role discount; free into their own airport.
function Game.flightFare(s: GameState, dest: number, from: number?): number
	local p = currentPlayer(s)
	local origin = if from == nil then p.position else from
	local owner = ownerOf(s, dest)
	if owner and owner.id == p.id then
		return 0
	end
	return travelFee(s, dest, p, Game.flightBand(origin, dest).fare)
end

function Game.fly(s: GameState, dest: number)
	local p = currentPlayer(s)
	if s.phase ~= "action" or not s.canFly or square(p.position).type ~= "airport" then
		error("cannot fly now")
	end
	local destSq = Data.BOARD[dest + 1]
	if not destSq or destSq.type ~= "airport" or dest == p.position then
		error("bad destination")
	end
	local band = Game.flightBand(p.position, dest)
	local fare = Game.flightFare(s, dest)
	if p.cash < fare then
		error("not enough cash")
	end
	local owner = ownerOf(s, dest)
	if owner and owner.id ~= p.id and owner.skipAirportIncome then
		owner.skipAirportIncome = false
		p.cash -= fare
		log(s, `{p.name} paid {money(fare)} fare; {owner.name}'s income was skipped (flight delayed).`)
	else
		pay(s, p, fare, if owner and owner.id ~= p.id then owner else nil, `flight to {square(dest).name}`)
	end
	p.position = dest
	s.canFly = false
	s.canSail = false
	s.pendingBuy = if ownerOf(s, dest) then nil else dest
	log(s, `✈️ {p.name} flew {string.lower(band.name)} to {square(dest).name}.`)
end

-- Fare for the current player to sail to seaport `dest`: sailFare, owner bonus, role discount; free into their own port.
function Game.sailFare(s: GameState, dest: number): number
	local p = currentPlayer(s)
	local owner = ownerOf(s, dest)
	if owner and owner.id == p.id then
		return 0
	end
	return travelFee(s, dest, p, Data.RULES.seaports.sailFare)
end

-- Sails along a sea route from the seaport the current player landed on to the port at its other end.
-- Arrival works like a flight's.
function Game.sail(s: GameState, dest: number)
	local p = currentPlayer(s)
	if s.phase ~= "action" or not s.canSail or square(p.position).type ~= "seaport" then
		error("cannot sail now")
	end
	local way: { route: SeaRoute, dest: number }? = nil
	for _, r in Game.seaRoutesFrom(p.position) do
		if r.dest == dest then
			way = r
			break
		end
	end
	if not way then
		error("no sea route there")
	end
	local fare = Game.sailFare(s, dest)
	if p.cash < fare then
		error("not enough cash")
	end
	local owner = ownerOf(s, dest)
	pay(s, p, fare, if owner and owner.id ~= p.id then owner else nil, `{way.route.name} to {square(dest).name}`)
	p.position = dest
	s.canSail = false
	s.canFly = false
	s.pendingBuy = if ownerOf(s, dest) then nil else dest
	log(s, `⚓ {p.name} sailed the {way.route.name} to {square(dest).name}.`)
end

function Game.endTurn(s: GameState)
	if s.phase ~= "action" then
		error("roll first")
	end
	advance(s)
end

advance = function(s: GameState)
	s.pendingBuy = nil
	s.canFly = false
	s.canSail = false
	for _ = 1, #s.players * 2 do
		s.current = (s.current + 1) % #s.players
		if s.current == 0 then
			s.turn += 1
			if s.roundLimit > 0 and s.turn > s.roundLimit then
				log(s, `Round limit ({s.roundLimit}) reached.`)
				Game.endGameByNetWorth(s)
				return
			end
		end
		local p = currentPlayer(s)
		if p.bankrupt then
			continue
		end
		if p.skipNextTurn then
			p.skipNextTurn = false
			log(s, `{p.name} misses this turn.`)
			continue
		end
		break
	end
	s.phase = "roll"
	s.dice = nil
end

-- Ends the game now; richest net worth wins.
function Game.endGameByNetWorth(s: GameState)
	local sorted = stableSort(activePlayers(s), function(a, b)
		return netWorth(s, b) - netWorth(s, a)
	end)
	finish(s, sorted[1])
end

-- ---------- trading ----------

local function allOwnedBy(s: GameState, xs: { number }, id: number): boolean
	for _, i in xs do
		if s.owners[i] ~= id then
			return false
		end
	end
	return true
end

-- Pure and independent of whose turn it is or the phase; only a finished game refuses trades.
function Game.validateTrade(s: GameState, t: TradeOffer): string?
	if s.phase == "gameOver" then
		return "The game is over"
	end
	local from = s.players[t.from + 1]
	local to = s.players[t.to + 1]
	if not from or not to or from.id == to.id or from.bankrupt or to.bankrupt then
		return "Pick another player"
	end
	if #t.give == 0 and #t.get == 0 then
		return "Trade must include at least one property"
	end
	-- JS Number.isInteger: finite and whole
	if t.cash ~= t.cash or math.abs(t.cash) == math.huge or t.cash ~= math.floor(t.cash) then
		return "Cash must be a whole number"
	end
	if not allOwnedBy(s, t.give, from.id) then
		return `{from.name} does not own all offered properties`
	end
	if not allOwnedBy(s, t.get, to.id) then
		return `{to.name} does not own all requested properties`
	end
	if t.cash > 0 and from.cash < t.cash then
		return `{from.name} cannot afford {money(t.cash)}`
	end
	if t.cash < 0 and to.cash < -t.cash then
		return `{to.name} cannot afford {money(-t.cash)}`
	end
	return nil
end

function Game.executeTrade(s: GameState, t: TradeOffer)
	local err = Game.validateTrade(s, t)
	if err then
		error(err)
	end
	local from = s.players[t.from + 1]
	local to = s.players[t.to + 1]
	for _, i in t.give do
		s.owners[i] = to.id
	end
	for _, i in t.get do
		s.owners[i] = from.id
	end
	from.cash -= t.cash
	to.cash += t.cash
	local function names(xs: { number }): string
		if #xs == 0 then
			return "nothing"
		end
		local out = {}
		for _, i in xs do
			table.insert(out, square(i).name)
		end
		return table.concat(out, ", ")
	end
	log(s, `🤝 {from.name} traded {names(t.give)}{if t.cash > 0 then ` + {money(t.cash)}` else ""} to {to.name} for {names(t.get)}{if t.cash < 0 then ` + {money(-t.cash)}` else ""}.`)
end

-- TS exports AIRPORTS, HOTEL, SEAPORTS, SIZE as constants; here they are derived when data is
-- loaded and live on the Data module (Data.AIRPORTS, Data.HOTEL, Data.SEAPORTS, Data.SIZE).

return Game
