// War game types. The engine (engine.ts) is DOM-free and every state is plain JSON, so saves and a future Luau port stay simple.

export type Resource = 'food' | 'wood' | 'stone' | 'metals' | 'money' | 'oil' | 'gas' | 'rareEarths';
export type Goods = Exclude<Resource, 'money'>;
export type Stock = Record<Resource, number>;
export type Cost = Partial<Record<Resource, number>>;
export type Domain = 'land' | 'sea' | 'air';
export type UnitType =
  | 'villager' | 'clubman' | 'raft' | 'spearman' | 'archer' | 'galley' | 'swordsman' | 'cavalry' | 'catapult' | 'frigate'
  | 'infantry' | 'artillery' | 'transport' | 'destroyer' | 'tank' | 'submarine' | 'carrier' | 'fighter' | 'bomber';
export type BuildingType =
  | 'towncenter' | 'house' | 'farm' | 'lumbercamp' | 'quarry' | 'dock' | 'barracks' | 'mine' | 'market' | 'library'
  | 'workshop' | 'factory' | 'extractor' | 'airbase' | 'lab';
export type TechTrack = 'tools' | 'land' | 'naval' | 'air';
export type Deposit = 'oil' | 'gas' | 'metals' | 'rareEarths' | null;
export type Terrain = 'plains' | 'farmland' | 'metals' | 'rareEarths' | 'oil' | 'gas';

export interface UnitDef {
  name: string;
  domain: Domain;
  age: number;
  cost: Cost;
  upkeep: Cost;
  attack: number;
  defense: number;
  move?: number;
  range?: number;
  hp: number;
  capacity?: number;
  bombard?: number;
  shipsOnly?: boolean;
  worker?: boolean;
  food?: number; // food eaten per turn; default rules.economy.foodPerUnit
  needs: BuildingType;
}

export interface BuildingDef {
  name: string;
  age: number;
  cost: Cost;
  where: 'city' | 'any' | 'coast' | 'stone' | 'metals' | 'fuel';
  max?: number;
  pop?: number;
  money?: number;
  unpoweredMoney?: number;
  gas?: number;
  research?: number;
  boost?: Resource[];
  names?: Record<string, string>;
}

export interface AgeDef {
  id: string;
  name: string;
  cost: Cost;
  needs?: Partial<Record<BuildingType, number>>;
}

export interface ProvinceDef {
  id: string;
  name: string;
  nation: string;
  kind: 'city' | 'rural';
  price: number; // city land value from the Monopoly board (0 for rural provinces)
  deposit: Deposit;
  image: string | null;
  capital: boolean;
  poly: [number, number][];
  label: { x: number; y: number; r: number };
  links: string[];
  coast: string[];
}

export interface SeaZoneDef {
  id: string;
  name: string;
  label: { x: number; y: number };
  links: string[];
  coast: string[];
}

export interface NationDef {
  id: string;
  name: string;
  color: string;
  capital: string;
}

export interface Unit {
  id: number;
  type: UnitType;
  owner: string; // player id or NEUTRAL (tribes)
  at: string; // province id or sea zone id
  hp: number;
  movesLeft: number;
  job?: Resource | null; // villagers only: what they gather each turn
}

export interface ProvinceState {
  owner: string; // player id or NEUTRAL (wild land or tribe)
  buildings: BuildingType[];
}

export interface Player {
  id: string;
  name: string;
  nation: string;
  bot: boolean;
  alive: boolean;
  age: number;
  res: Stock;
  rp: number;
  tech: Record<TechTrack, number>;
  starving: boolean;
  unpaid: boolean;
  noFuel: boolean;
  domStreak: number;
  transportUsed: Record<string, number>; // sea zone -> land units shipped this turn
}

export interface Deal {
  id: number;
  from: string;
  to: string;
  give: Cost;
  get: Cost;
}

export interface Battle {
  at: string;
  attacker: string;
  defender: string;
  rounds: number;
  attackerLost: UnitType[];
  defenderLost: UnitType[];
  won: boolean;
  captured: boolean;
}

export interface WarState {
  version: 2;
  rng: number;
  round: number;
  roundLimit: number;
  turn: number; // index into players
  players: Player[];
  provinces: Record<string, ProvinceState>;
  units: Unit[];
  nextUnitId: number;
  prices: Record<Goods, number>;
  deals: Deal[];
  nextDealId: number;
  log: string[];
  lastBattle: Battle | null;
  stats: { battles: number; captures: number };
  winner: string | null;
  winReason: string | null;
}

export interface PlayerSetup {
  name: string;
  nation: string;
  bot: boolean;
}

export type Action =
  | { type: 'build'; province: string; building: BuildingType }
  | { type: 'recruit'; province: string; unit: UnitType; zone?: string }
  | { type: 'assign'; units: number[]; job: Resource }
  | { type: 'research'; track: TechTrack }
  | { type: 'ageUp' }
  | { type: 'buy'; good: Goods; qty: number }
  | { type: 'sell'; good: Goods; qty: number }
  | { type: 'move'; units: number[]; to: string }
  | { type: 'offer'; to: string; give: Cost; get: Cost }
  | { type: 'answer'; deal: number; accept: boolean }
  | { type: 'endTurn' };
