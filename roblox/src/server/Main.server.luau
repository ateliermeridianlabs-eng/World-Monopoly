--!strict
-- Smoke test: proves the engine runs inside Roblox. Starts a bot-only game on the shared
-- data (data/*.json, mapped by Rojo into ReplicatedStorage.GameData) and prints the result.
-- No client or GUI yet; that is a later stage.

local ReplicatedStorage = game:GetService("ReplicatedStorage")

local Engine = ReplicatedStorage:WaitForChild("Shared"):WaitForChild("Engine")
local GameData = ReplicatedStorage:WaitForChild("GameData")

local Data = require(Engine:WaitForChild("Data")) :: any
local Game = require(Engine:WaitForChild("Game")) :: any
local Bot = require(Engine:WaitForChild("Bot")) :: any

Data.load({
	board = require(GameData:WaitForChild("board") :: ModuleScript),
	sections = require(GameData:WaitForChild("sections") :: ModuleScript),
	rules = require(GameData:WaitForChild("rules") :: ModuleScript),
	roles = require(GameData:WaitForChild("roles") :: ModuleScript),
	cards = require(GameData:WaitForChild("cards") :: ModuleScript),
})

-- Fixed seed so the result can be checked against the TS engine
-- (same seed, same roles, same round limit -> same game).
local SEED = 1
local setups = {}
for i = 1, 4 do
	local role = Data.ROLES[i]
	table.insert(setups, { name = `Bot {i}`, isBot = true, roleId = role.id })
end

local s = Game.createGame(setups, SEED)
local steps = 0
while s.phase ~= "gameOver" and steps < 100000 do
	Bot.botStep(s)
	steps += 1
end

local winner = s.players[s.winner + 1]
print(`[WorldMonopoly] seed {SEED}: {winner.name} ({winner.roleId}) wins after {s.turn} rounds, {steps} bot steps.`)
for _, p in s.players do
	print(`[WorldMonopoly]   {p.name} {p.roleId}: cash {Game.money(p.cash)}, net worth {Game.money(Game.netWorth(s, p))}{if p.bankrupt then " (bankrupt)" else ""}`)
end
for i = math.max(1, #s.log - 4), #s.log do
	print(`[WorldMonopoly]   log: {s.log[i]}`)
end
