--!strict
-- Luau port of src/engine/types.ts. Shapes match the TS state one-to-one.
-- Indexing convention: every *value* that is an index (board position, square index,
-- player id, `current`, deck entries, card indices) stays 0-based exactly as in TS and
-- in data/*.json. Only Luau *arrays* (players, deck, dice, log, BOARD...) are 1-based,
-- so `s.players[id + 1]`, `BOARD[index + 1]`. `owners` and `levels` are maps keyed by
-- the 0-based square index, like the TS Record<number, number>.

export type SquareType = "newYear" | "city" | "utility" | "event" | "disaster" | "airport" | "seaport" | "tax"

-- One pair of airports (a < b) from data/board.json flights; band and fare are the same both ways.
export type Flight = {
	a: number,
	b: number,
	km: number,
	band: "short" | "medium" | "long",
}

-- A shipping route between two seaports (data/board.json seaRoutes); it runs both ways.
export type SeaRoute = {
	id: string,
	name: string,
	a: number,
	b: number,
}

export type Square = {
	index: number,
	id: string,
	type: SquareType,
	name: string,
	checkpoint: boolean,
	section: string?,
	price: number?,
	image: string?,
	utility: string?,
}

export type City = {
	id: string,
	name: string,
	price: number,
	landmark: string,
	image: string?,
}

export type Section = {
	id: string,
	name: string,
	color: string,
	disasters: { string },
	cities: { City },
}

export type Role = {
	id: string,
	name: string,
	summary: string,
	startingCashDelta: number?,
	noSalary: boolean?,
	interestRate: number?,
	interestAbove: number?,
	propertyTaxMultiplier: number?,
	-- Multiplies airport landing fees, flight fares, seaport docking fees and sea fares this player pays.
	travelFeeMultiplier: number?,
	sectionBonusCap: number?,
	buildCostMultiplier: number?,
	utilityFeeMultiplier: number?,
	flatIncomeTax: number?,
	alwaysControlBonus: boolean?,
	costOfLivingMultiplier: number?,
}

-- Flattened version of the TS discriminated union; `type` says which fields are set.
export type CardEffect = {
	type: "gain" | "gainPerProperty" | "gainAndMove" | "payAndSkip" | "skipAirportIncome" | "payPercentCash" | "pay" | "payPerCityInSection" | "backToAirport" | "nearestAirport" | "nearestSeaport" | "payPerSeaport" | "advanceTo" | "move" | "swapPlaces",
	amount: number?,
	steps: number?,
	percent: number?,
	feeMultiplier: number?,
	square: number?,
}

export type CardKind = "good" | "bad" | "neutral"

export type Card = {
	id: string,
	name: string,
	kind: CardKind,
	text: string,
	effect: CardEffect,
}

export type PlayerSetup = {
	name: string,
	isBot: boolean,
	roleId: string,
}

export type Player = {
	id: number, -- 0-based
	name: string,
	color: string,
	isBot: boolean,
	roleId: string,
	cash: number,
	position: number, -- 0-based square index
	laps: number,
	-- Squares walked forward since the last lap income (only dice and forward card moves count).
	lapProgress: number,
	bankrupt: boolean,
	skipNextTurn: boolean,
	skipAirportIncome: boolean,
}

export type Phase = "roll" | "action" | "gameOver"

export type LastEvent = {
	title: string,
	text: string,
	kind: "good" | "bad" | "neutral" | "disaster",
}

export type GameState = {
	version: number, -- always 4 (see GameState.version in types.ts)
	players: { Player },
	-- square index (0-based) -> player id (0-based)
	owners: { [number]: number },
	-- city square index -> building level (0 lot, 1-4 houses, 5 hotel)
	levels: { [number]: number },
	current: number, -- 0-based player id
	phase: Phase,
	turn: number,
	-- 0 = no limit
	roundLimit: number,
	dice: { number }?,
	pendingBuy: number?,
	canFly: boolean,
	-- The current player ended their move on a seaport this turn and has not sailed yet.
	canSail: boolean,
	lastEvent: LastEvent?,
	deck: { number }, -- 0-based card indices
	rng: number, -- signed 32-bit integer, same value as the TS state
	winner: number?,
	log: { string },
}

export type TradeOffer = {
	from: number,
	to: number,
	-- squares `from` hands over
	give: { number },
	-- squares `to` hands over
	get: { number },
	-- cash from -> to; negative means to pays from
	cash: number,
}

export type FeeLine = { meter: number, to: Player?, amount: number }

export type BuildCheck = {
	ok: boolean,
	cost: number, -- 0 when not ok
	fees: { FeeLine }, -- empty when not ok
	reason: string?, -- set when not ok
}

return {}
