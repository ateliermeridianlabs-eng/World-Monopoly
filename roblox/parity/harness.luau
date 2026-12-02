--!strict
-- Luau side of the parity test. Mirrors scripts/parity-dump.ts line for line; keep the
-- driver logic in sync. Run through roblox/parity/run.sh, which passes the contents of
-- data/*.json as arguments (the luau CLI has no file IO):
--   luau harness.luau -a <firstSeed> <count> <turnCap> <board> <sections> <rules> <roles> <cards>

local Json = require("./Json")
local Data = require("../src/shared/Engine/Data")
local Rng = require("../src/shared/Engine/Rng")
local Game = require("../src/shared/Engine/Game")
local Bot = require("../src/shared/Engine/Bot")

local args = { ... }
local firstSeed = tonumber(args[1]) or 1
local count = tonumber(args[2]) or 50
local turnCap = tonumber(args[3]) or 400

Data.load({
	board = Json.decode(args[4]),
	sections = Json.decode(args[5]),
	rules = Json.decode(args[6]),
	roles = Json.decode(args[7]),
	cards = Json.decode(args[8]),
})

local out: { string } = {}
local function push(line: string)
	table.insert(out, line)
end

local function fmt(x: number?): string
	if x == nil then
		return "-"
	end
	if x == math.floor(x) then
		return string.format("%d", x)
	end
	return string.format("%.6f", x)
end

local function fnv(str: string): number
	local h = 0x811c9dc5
	local buf = buffer.fromstring(str)
	local imul, bxor, readu8 = Rng.imul, bit32.bxor, buffer.readu8
	for i = 0, buffer.len(buf) - 1 do
		h = imul(bxor(h, readu8(buf, i)), 16777619)
	end
	return h
end

local function join(xs: { any }, sep: string): string
	local parts = {}
	for _, v in xs do
		table.insert(parts, if type(v) == "number" then fmt(v) else tostring(v))
	end
	return table.concat(parts, sep)
end

local function b(v: boolean): string
	return if v then "1" else "0"
end

local function keys(r: { [number]: number }): string
	local ks: { number } = {}
	for k in r do
		table.insert(ks, k)
	end
	table.sort(ks)
	local parts = {}
	for _, k in ks do
		table.insert(parts, `{fmt(k)}:{fmt(r[k])}`)
	end
	return table.concat(parts, ",")
end

local function digest(s: any): string
	local players = {}
	for _, p in s.players do
		table.insert(players, `{fmt(p.cash)},{fmt(p.position)},{fmt(p.laps)},{fmt(p.lapProgress)},{b(p.bankrupt)},{b(p.skipNextTurn)},{b(p.skipAirportIncome)}`)
	end
	return table.concat({
		fmt(s.turn),
		fmt(s.current),
		s.phase,
		fmt(s.rng),
		if s.dice then join(s.dice, "+") else "-",
		fmt(s.pendingBuy),
		b(s.canFly),
		b(s.canSail),
		fmt(s.winner),
		join(s.deck, ","),
		table.concat(players, ";"),
		keys(s.owners),
		keys(s.levels),
		if s.lastEvent then `{s.lastEvent.kind}/{s.lastEvent.title}` else "-",
		fmt(#s.log),
		fmt(fnv(table.concat(s.log, "\n"))),
	}, "|")
end

local function filter<T>(xs: { T }, pred: (T) -> boolean): { T }
	local o = {}
	for _, v in xs do
		if pred(v) then
			table.insert(o, v)
		end
	end
	return o
end

for g = 0, count - 1 do
	local seed = firstSeed + g
	local playerCount = 2 + (g % 5)
	local roundLimit: number? = if g % 3 == 0 then 0 elseif g % 3 == 1 then 30 else nil
	local roleIds: { string } = {}
	for _, r in Data.ROLES do
		table.insert(roleIds, r.id)
	end
	local shuffled = Rng.shuffle({ rng = seed * 7919 }, roleIds)
	local roles: { string } = table.move(shuffled, 1, playerCount, 1, {} :: { string })
	local setups = {}
	for i, roleId in roles do
		table.insert(setups, { name = `Bot {i}`, isBot = true, roleId = roleId })
	end
	local s = Game.createGame(setups, seed, roundLimit)
	-- Every 4th game starts rich so hotels, banker interest and big rents get exercised.
	local bonus = if g % 4 == 3 then 6000 else 0
	for _, p in s.players do
		p.cash += bonus
	end
	-- ...and each player starts with every city of one section, so hotels get built.
	if bonus > 0 then
		for k, p in s.players do
			for _, i in Game.sectionCities(Data.SECTIONS[k].id) do
				s.owners[i] = p.id
			end
		end
	end
	local drv = { rng = Rng.toInt32(seed + 12345) }
	push(`GAME {seed} players={playerCount} roles={table.concat(roles, ",")} limit={fmt(s.roundLimit)} bonus={bonus}`)
	push(`S0 {digest(s)}`)
	local step = 0
	while s.phase ~= "gameOver" do
		if s.turn > turnCap then
			Game.endGameByNetWorth(s)
			push(`CAP {digest(s)}`)
			break
		end
		if s.phase == "action" then
			local p = Game.currentPlayer(s)
			local r = Rng.nextRandom(drv)
			if r < 0.15 then
				local others = filter(Game.activePlayers(s), function(o)
					return o.id ~= p.id
				end)
				local o = others[Rng.randomInt(drv, #others) + 1]
				local mine = Game.ownedBy(s, p.id)
				local theirs = Game.ownedBy(s, o.id)
				local give = if #mine > 0 and Rng.nextRandom(drv) < 0.7 then { mine[Rng.randomInt(drv, #mine) + 1] } else {}
				local get = if #theirs > 0 and Rng.nextRandom(drv) < 0.7 then { theirs[Rng.randomInt(drv, #theirs) + 1] } else {}
				local cash = Rng.randomInt(drv, 401) - 200
				local t = { from = p.id, to = o.id, give = give, get = get, cash = cash }
				local err = Game.validateTrade(s, t)
				local accept = err == nil and Bot.botAcceptsTrade(s, t)
				push(`T {p.id}>{o.id} give={join(give, ",")} get={join(get, ",")} cash={fmt(cash)} err={err or "-"} accept={b(accept)}`)
				if accept then
					Game.executeTrade(s, t)
				end
			elseif r < 0.25 and s.canFly and Game.square(p.position).type == "airport" then
				local dests = filter(Data.AIRPORTS, function(a)
					return a ~= p.position
				end)
				local dest = dests[Rng.randomInt(drv, #dests) + 1]
				local fare = Game.flightFare(s, dest)
				push(`F {p.id}>{dest} fare={fmt(fare)}`)
				if p.cash - fare >= 300 then
					Game.fly(s, dest)
				end
			elseif r < 0.25 and s.canSail and Game.square(p.position).type == "seaport" then
				local ways = Game.seaRoutesFrom(p.position)
				local dest = ways[Rng.randomInt(drv, #ways) + 1].dest
				local fare = Game.sailFare(s, dest)
				push(`P {p.id}>{dest} fare={fmt(fare)}`)
				if p.cash - fare >= 300 then
					Game.sail(s, dest)
				end
			elseif r < 0.3 then
				local developed = filter(Game.ownedBy(s, p.id), function(i)
					return Game.levelOf(s, i) > 0
				end)
				if #developed > 0 then
					local i = developed[Rng.randomInt(drv, #developed) + 1]
					push(`B {p.id} sell={i}`)
					Game.sellBuilding(s, i)
				end
			end
		end
		Bot.botStep(s)
		step += 1
		push(`S{step} {digest(s)}`)
	end
	local w = s.players[(s.winner :: number) + 1]
	local res = {}
	for _, p in s.players do
		table.insert(res, `{p.roleId}={fmt(p.cash)}/{fmt(Game.netWorth(s, p))}{if p.bankrupt then "(B)" else ""}`)
	end
	push(`RESULT {seed} winner={w.id}:{w.roleId} rounds={fmt(s.turn)} steps={step} {table.concat(res, " ")}`)
	for _, line in s.log do
		push(`L {line}`)
	end
end

-- Fixed scenario: banker interest + double property tax at New Year (rare in bot games).
do
	local s = Game.createGame({ { name = "Banker", isBot = true, roleId = "banker" }, { name = "Other", isBot = true, roleId = "landlord" } }, 7, 0)
	local p = s.players[1]
	p.cash = 5000
	p.position = #Data.BOARD - 1
	local cities = Game.sectionCities(Data.SECTIONS[1].id)
	for k = 1, 3 do
		s.owners[cities[k]] = p.id
	end
	push("GAME scenario-interest")
	Bot.botStep(s)
	push(`S1 {digest(s)}`)
	Bot.botStep(s)
	push(`S2 {digest(s)}`)
	for _, line in s.log do
		push(`L {line}`)
	end
end

print(table.concat(out, "\n"))
