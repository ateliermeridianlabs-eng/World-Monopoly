// War game types. The engine (engine.ts) is DOM-free and every state is plain JSON, so saves and a future Luau port stay simple.

export type Resource = 'money' | 'oil' | 'gas' | 'metals' | 'rareEarths';
export type Goods = Exclude<Resource, 'money'>;
export type Stock = Record<Resource, number>;
export type Cost = Partial<Record<Resource, number>>;
export type Domain = 'land' | 'sea' | 'air';
export type UnitType = 'infantry' | 'artillery' | 'tank' | 'fighter' | 'bomber' | 'transport' | 'destroyer' | 'submarine' | 'carrier';
export type BuildingType = 'factory' | 'extractor' | 'shipyard' | 'airbase' | 'lab';
export type TechTrack = 'land' | 'naval' | 'air' | 'industry';
export type Deposit = Goods | null;

export interface UnitDef {
  name: string;
  domain: Domain;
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
  needs: 'city' | 'factory' | 'shipyard' | 'airbase';
  tech?: Partial<Record<TechTrack, number>>;
}

export interface BuildingDef {
  name: string;
  cost: Cost;
  where: 'city' | 'deposit' | 'coast' | 'any';
  money?: number;
  unpoweredMoney?: number;
  gas?: number;
  output?: number;
  research?: number;
  names?: Record<string, string>;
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
  owner: string; // player id or NEUTRAL
  at: string; // province id or sea zone id
  hp: number;
  movesLeft: number;
}

export interface ProvinceState {
  owner: string;
  buildings: BuildingType[];
}

export interface Player {
  id: string;
  name: string;
  nation: string;
  bot: boolean;
  alive: boolean;
  res: Stock;
  rp: number;
  tech: Record<TechTrack, number>;
  unpaid: boolean;
  noFuel: boolean;
  econStreak: number;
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
  version: 1;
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
  | { type: 'research'; track: TechTrack }
  | { type: 'buy'; good: Goods; qty: number }
  | { type: 'sell'; good: Goods; qty: number }
  | { type: 'move'; units: number[]; to: string }
  | { type: 'offer'; to: string; give: Cost; get: Cost }
  | { type: 'answer'; deal: number; accept: boolean }
  | { type: 'endTurn' };
