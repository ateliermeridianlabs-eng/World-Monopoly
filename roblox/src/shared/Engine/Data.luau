--!strict
-- Luau port of src/engine/data.ts.
-- The TS version imports data/*.json at build time. Here the decoded JSON tables are
-- injected with Data.load(...) so the engine runs both inside Roblox (Rojo turns
-- data/*.json into ModuleScripts that return tables) and outside it (any JSON decoder).
-- Nothing here hardcodes a game number: everything is read from the injected tables.

local Types = require("./Types")

type Square = Types.Square
type Section = Types.Section
type Role = Types.Role
type Card = Types.Card
type Flight = Types.Flight
type SeaRoute = Types.SeaRoute

export type RawData = {
	board: any, -- data/board.json    ({ size, squares, flights, seaRoutes })
	sections: any, -- data/sections.json ({ sections })
	rules: any, -- data/rules.json
	roles: any, -- data/roles.json    ({ roles })
	cards: any, -- data/cards.json    ({ worldEvents })
}

local Data = {
	loaded = false,
	BOARD = {} :: { Square }, -- 1-based array; BOARD[i + 1].index == i
	SECTIONS = {} :: { Section },
	RULES = nil :: any,
	ROLES = {} :: { Role },
	CARDS = {} :: { Card },
	FLIGHTS = {} :: { Flight }, -- every pair of airports with its fare band
	SEA_ROUTES = {} :: { SeaRoute }, -- shipping routes between seaports; each runs both ways -- 1-based array; card index c (0-based) is CARDS[c + 1]
	sectionById = {} :: { [string]: Section },
	roleById = {} :: { [string]: Role },
	PLAYER_COLORS = { "#e8590c", "#1971c2", "#2f9e44", "#ae3ec9", "#f2c94c", "#0ca678" },

	-- Derived tables (module-level constants in src/engine/game.ts).
	SIZE = 0,
	HOTEL = 0,
	AIRPORTS = {} :: { number }, -- 0-based square indexes, board order
	SEAPORTS = {} :: { number }, -- 0-based square indexes, board order
	flightByPair = {} :: { [string]: Flight }, -- key "min-max"
	citiesBySection = {} :: { [string]: { number } },
	utilitiesBySection = {} :: { [string]: { number } },
}

function Data.load(raw: RawData)
	assert(raw.board and raw.sections and raw.rules and raw.roles and raw.cards, "Data.load needs board, sections, rules, roles, cards")
	local board = raw.board.squares :: { Square }
	for i, sq in board do
		assert(sq.index == i - 1, `board.json square {i - 1} has index {sq.index}`)
	end

	Data.BOARD = board
	Data.SECTIONS = raw.sections.sections
	Data.RULES = raw.rules
	Data.ROLES = raw.roles.roles
	Data.CARDS = raw.cards.worldEvents
	Data.FLIGHTS = raw.board.flights
	Data.SEA_ROUTES = raw.board.seaRoutes

	local sectionById: { [string]: Section } = {}
	for _, s in Data.SECTIONS do
		sectionById[s.id] = s
	end
	local roleById: { [string]: Role } = {}
	for _, r in Data.ROLES do
		roleById[r.id] = r
	end
	Data.sectionById = sectionById
	Data.roleById = roleById

	Data.SIZE = #board
	Data.HOTEL = Data.RULES.building.maxHousesBeforeHotel + 1

	local cities: { [string]: { number } } = {}
	local utilities: { [string]: { number } } = {}
	local airports: { number } = {}
	local seaports: { number } = {}
	for _, sq in board do
		if sq.type == "airport" then
			table.insert(airports, sq.index)
		elseif sq.type == "seaport" then
			table.insert(seaports, sq.index)
		end
		local section = sq.section
		if section then
			local map = if sq.type == "city" then cities elseif sq.type == "utility" then utilities else nil
			if map then
				if not map[section] then
					map[section] = {}
				end
				table.insert(map[section], sq.index)
			end
		end
	end
	Data.citiesBySection = cities
	Data.utilitiesBySection = utilities
	Data.AIRPORTS = airports
	Data.SEAPORTS = seaports
	local flightByPair: { [string]: Flight } = {}
	for _, f in Data.FLIGHTS do
		flightByPair[`{math.min(f.a, f.b)}-{math.max(f.a, f.b)}`] = f
	end
	Data.flightByPair = flightByPair
	Data.loaded = true
end

function Data.assertLoaded()
	assert(Data.loaded, "Engine data not loaded: call Data.load({ board, sections, rules, roles, cards }) first")
end

return Data
