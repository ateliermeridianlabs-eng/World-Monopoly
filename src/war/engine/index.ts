// World Civilizations v3 engine: public API. Pure functions over plain-JSON WarState, seeded RNG, no DOM.
//
//   createGame(setup, seed, options)          new game
//   validateOrder(state, playerId, order)     why an order is illegal right now, or null
//   projectedStock(state, playerId, orders)   stock after the costs of these orders are reserved
//   submitOrders(state, playerId, orders)     store a player's orders for this round (invalid ones are dropped)
//   resolveRound(state)                       resolve the round, returns the next state
//   viewFor(state, playerId)                  fog-filtered PlayerView (UI, bots, online guests)
//
// Resolution pipeline (spec 2): resolveDiplomacy (war layer), economy orders, resolveMovement (war layer),
// claims, upkeep (calls applySupply and growTribes from the war layer), checkVictory and spawnRebels (war layer),
// era clock, reports.
export { createGame, paceRound, paceCost, WarError, playerById, ownedProvinces, unitsOf, costText, canAfford } from './state';
export type { CreateOptions } from './state';
export type { RoundContext } from './context';
export { validateOrder, projectedStock, submitOrders } from './orders';
export { resolveRound } from './resolve';
export { viewFor } from './fog';
export { score } from './score';
export { seasonOf, eraForRound, seasonName, roundsToWinter } from './season';
export { storageCap, shelter, shelterUsed, hearths, productionPreview, claimCost, upkeepPreview } from './economy';
export type { ProductionPreview } from './economy';
export { allocateLabor, slotsIn, yieldPer } from './labor';
export type { LaborAllocation } from './labor';
export { buildCheck, crews, crewsBusy, canBuildHere } from './build';
export { trainCheck, command, commandUsed, batchSize, trainingRounds, unitCost } from './train';
export { ageCheck, ageCost, landmarkRounds, researchCheck, researchCost, hasLandmark, landmarkEffect } from './ages';
export { marketCheck, quote, dealValue } from './market';
// War layer (P3) modules: append exports below this line only.
export { fightBattle, unitStrength, battleOdds } from './combat';
export { validateMove, legalDestinations } from './movement';
export { inSupply } from './supply';
export { tribeStrength } from './tribes';
export { isAtWar, areAllied, allianceOf, pairKey } from './diplomacy';
export { simulateBattle, defenseBonus, casualtyValue } from './combat';
export type { Fighter, BattleSetup, BattleOutcome } from './combat';
export { planMove, boatSpace } from './movement';
export type { MovePlan, MoveKind } from './movement';
export { attritionThisRound } from './supply';
export { tribeMax, tribeReward } from './tribes';
export { willBeAtWar, hasPact, isTraitor, marksOf, winGroup, warOpensRound, capitalsOpenRound, validateDiplomacy } from './diplomacy';
export { throneHolders, dominationHolders, computeLeader, gatesNeeded, dominationNeeded, throneRoundsNeeded, inReckoning } from './victory';
export { bestLandUnit, bandSpot } from './rebels';
