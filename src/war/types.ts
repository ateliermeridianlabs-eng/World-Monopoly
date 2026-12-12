// World Civilizations v3: shared types (the contract between engine, war layer, bots, UI and online play).
// The engine is DOM-free and every WarState is plain JSON: JSON.parse(JSON.stringify(state)) is a full copy.
// Numbers never live in code: they come from data/war/rules/*.json (see data.ts).

// ---------- resources ----------

export type Resource = 'food' | 'wood' | 'stone' | 'metal' | 'gold' | 'oil' | 'rare';
/** Everything except gold can be stored (capped) and traded on the world market. */
export type Good = Exclude<Resource, 'gold'>;
export type Stock = Record<Resource, number>;
export type Cost = Partial<Record<Resource, number>>;

// ---------- map (data/war/map.json, written by the map package) ----------

export type Terrain = 'capital' | 'plains' | 'forest' | 'hills' | 'mountain' | 'coast' | 'oil' | 'rare' | 'isle' | 'throne';
export type Region = 'homeland' | 'march' | 'gate' | 'throne' | 'isle';
export type VariantKind = 'riverPlains' | 'gameForest' | 'richOre';

export interface ProvinceDef {
  id: string;
  name: string;
  region: Region;
  terrain: Terrain;
  /** Realm (homeland) id for homeland provinces, null elsewhere. */
  realm: string | null;
  capital: boolean;
  /** Base work slots (capital 5, others 3); the engine also reads economy.json slots when this is missing. */
  slots?: number;
  /** Map defense bonus (mountain passes +1). */
  defense?: number;
  poly: [number, number][];
  label: { x: number; y: number; r?: number };
  /** Land borders. */
  links: string[];
  /** Sea zones this province touches. */
  coast: string[];
}

export interface SeaDef {
  id: string;
  name: string;
  label: { x: number; y: number };
  /** Neighbouring sea zones. */
  links: string[];
  /** Coastal provinces (including isles) this zone touches. */
  coast: string[];
}

/**
 * Seeded variation candidates. Lists are in rotation order: index k means the same template province
 * in every homeland, so picking the same k for every seat keeps hop distances identical.
 */
export interface HomelandVariants {
  riverPlains: string[];
  gameForest: string[];
  richOre: string[];
  /** Den candidates (non-capital homeland provinces); the engine picks tribes.densPerHomeland of them. */
  dens: string[];
}

export interface MapDef {
  id: string;
  name: string;
  size: { width: number; height: number };
  provinces: ProvinceDef[];
  seas: SeaDef[];
  /** Realm ids in ring order; seat i plays homelands[i]. */
  homelands: string[];
  /** Per realm id. */
  variantSlots: Record<string, HomelandVariants>;
  /** March provinces of each gap between neighbours, in rotation order (gap i sits between homelands i and i+1). */
  gaps: string[][];
}

// ---------- rules ----------

export type PaceId = 'quick' | 'standard' | 'epic';
export type TechTrack = 'tools' | 'land' | 'naval' | 'air';
export type Domain = 'land' | 'sea' | 'air';
export type LandmarkChoice = 'A' | 'B';

export type UnitType =
  | 'chief' | 'scout' | 'clubman' | 'raft' | 'spearman' | 'archer' | 'galley' | 'swordsman' | 'cavalry' | 'catapult'
  | 'frigate' | 'infantry' | 'artillery' | 'transport' | 'destroyer' | 'tank' | 'submarine' | 'carrier' | 'fighter' | 'bomber';

export type BuildingType =
  | 'campfire' | 'hut' | 'farm' | 'lumberCamp' | 'quarry' | 'storehouse' | 'dock' | 'palisade' | 'house' | 'townHall'
  | 'barracks' | 'mine' | 'market' | 'walls' | 'library' | 'workshop' | 'stable' | 'factory' | 'oilWell' | 'rareMine'
  | 'airbase' | 'lab';

export interface UnitDef {
  name: string;
  domain: Domain;
  age: number;
  builtAt: BuildingType[];
  cost: Cost;
  rounds: number;
  attack: number;
  defense: number;
  move?: number;
  range?: number;
  sight: number;
  upkeep: Cost;
  command: number;
  /** Land soldier: taken from population, eats, needs shelter. */
  people: boolean;
  /** Default true for people; the Chief does not eat. */
  eats?: boolean;
  claims?: boolean;
  noAttack?: boolean;
  carries?: number;
  bombard?: number;
  siege?: boolean;
  shipsOnly?: boolean;
  hits?: number;
  airRange?: number;
}

export type BuildingWhere = 'any' | 'capital' | 'settlement' | 'coastal' | Terrain[];

export interface BuildingDef {
  name: string;
  age: number;
  where: BuildingWhere;
  cost: Cost;
  rounds: number;
  max: number;
  hearth?: boolean;
  shelter?: number;
  improvement?: Resource;
  slots?: number;
  storage?: number;
  gold?: number;
  unpoweredGold?: number;
  burns?: Cost;
  research?: number;
  defense?: number;
  absorbsFirstHit?: boolean;
  command?: number;
  trains?: UnitType[];
  replaces?: BuildingType;
  exclusive?: BuildingType[];
  opensMarket?: boolean;
  onlyWithoutHearth?: boolean;
}

export interface LandmarkEffects {
  storage?: Cost;
  winterFood?: number;
  earlyUnitAttack?: number;
  command?: number;
  workerBonus?: Cost;
  unitMetalDiscount?: number;
  gold?: number;
  sellSpread?: number;
  research?: number;
  trainingTime?: number;
  slots?: number;
  airRange?: number;
  homeDefense?: number;
}

/** A realm's own ability (data/war/rules/realms.json edges). Always on from round 1. */
export interface RealmEdgeEffects {
  terrainBonus?: Partial<Record<Terrain, Cost>>;
  workerBonus?: Cost;
  storage?: Cost;
  /** Added to the winter food factor (base -0.5). */
  winterFoodRelief?: number;
  unitBonus?: { types?: UnitType[]; domain?: Domain; attack?: number; defense?: number }[];
  homeDefense?: number;
  command?: number;
  /** Gold per round once gold is open (Village). */
  gold?: number;
  research?: number;
  sellSpread?: number;
  /** Share taken off claim costs. */
  claimDiscount?: number;
  unitMetalDiscount?: number;
}

export interface RealmEdge {
  name: string;
  icon?: string;
  text: string;
  effects: RealmEdgeEffects;
  value?: number;
}

export interface LandmarkDef {
  id: string;
  name: string;
  text: string;
  effects: LandmarkEffects;
}

export interface AgeDef {
  id: number;
  name: string;
  era: string;
  needs?: { population?: number; provinces?: number; buildings?: BuildingType[]; stock?: Cost };
  cost?: Cost;
  rounds?: number;
  landmarks?: Record<LandmarkChoice, LandmarkDef>;
}

// ---------- state ----------

export type Season = 0 | 1 | 2 | 3; // Spring, Summer, Autumn, Winter
export type PlayerKind = 'human' | 'bot';
export type Difficulty = 'easy' | 'normal' | 'hard';
export type Personality = 'builder' | 'warlord' | 'merchant';
export type Stance = 'peace' | 'war';
export const NEUTRAL = 'neutral';

export interface PlayerState {
  id: string; // 'p1'..'p10', seat order
  seat: number; // 0-based
  name: string;
  realm: string;
  kind: PlayerKind;
  difficulty: Difficulty;
  personality: Personality;
  /** Province id of the capital, or null (Rebel or between capitals). */
  capital: string | null;
  /** The capital the player founded; landmarks work only while they hold it. */
  homeCapital: string;
  age: number; // 1 Camp .. 5 Empire
  /** Abstract population (workers). Soldiers are units and are not counted here. */
  population: number;
  stock: Stock;
  /** Standing labor target: workers wanted per resource. */
  labor: Record<Resource, number>;
  growth: boolean;
  research: number; // unspent research points
  tech: Record<TechTrack, number>;
  landmarks: string[]; // landmark ids built
  explored: string[]; // provinces and sea zones ever seen
  chiefRespawn: number; // round the Chief returns, 0 when alive
  /** Rounds in a row with unpaid gold or oil upkeep. */
  unpaidRounds: number;
  starving: boolean;
  /** Production halved until this round (capital loss). */
  halfProductionUntil: number;
  rebel: boolean;
  rebelRespawn: number; // round a wiped Rebel band returns, 0 when not waiting
  /** Player id that took this player's last province (Rebel attack bonus). */
  rebelTarget: string | null;
  /** Missed online rounds in a row (2 = botted). */
  missedRounds: number;
  botControlled: boolean;
  score: number;
}

export interface ProvinceState {
  owner: string; // player id or NEUTRAL
  buildings: BuildingType[];
  variant: VariantKind | null;
}

export interface Unit {
  id: number;
  type: UnitType;
  owner: string; // player id
  at: string; // province or sea zone id
  /** Round the unit can first move (new units cannot move on the round they appear). */
  readyRound: number;
  hits: number; // damage taken (carriers have 2 hits)
  /** Land unit currently aboard a ship in this sea zone (landings). */
  aboard?: string | null;
}

export type TribeKind = 'den' | 'camp' | 'gate' | 'isle' | 'throne';
export interface TribeState {
  kind: TribeKind;
  count: number;
  /** Last round a warrior regrew. */
  lastGrowth: number;
}

export interface ConstructionJob {
  id: number;
  player: string;
  province: string;
  building: BuildingType;
  roundsLeft: number;
  paid: Cost;
}

export interface TrainingJob {
  id: number;
  player: string;
  province: string;
  building: BuildingType;
  unit: UnitType;
  count: number;
  roundsLeft: number;
  /** Sea zone for ships. */
  zone?: string;
}

export interface LandmarkJob {
  player: string;
  age: number;
  choice: LandmarkChoice;
  landmark: string;
  roundsLeft: number;
  paid: Cost;
}

export interface ResearchJob {
  player: string;
  track: TechTrack;
}

export type OfferKind = 'peace' | 'pact' | 'alliance' | 'deal';
export interface Offer {
  id: number;
  kind: OfferKind;
  from: string;
  to: string;
  round: number;
  give?: Cost; // deal: what `from` gives
  get?: Cost; // deal: what `from` gets
  pact?: boolean; // deal with a non-aggression pact attached
}

export interface Pact {
  a: string;
  b: string;
  until: number; // last round it holds
}

export interface Alliance {
  id: number;
  members: string[];
  since: number;
  leaving: string[]; // members whose leave takes effect next round
}

export interface Marks {
  traitorUntil: number;
  noPactsUntil: number;
}

export interface DiplomacyState {
  /** Pair key `${a}|${b}` with a < b. Missing means peace. */
  stances: Record<string, Stance>;
  /** War declared this round, takes effect next resolution. */
  pendingWars: { from: string; to: string; round: number }[];
  /** Pair key -> first round a new war may be declared (after peace). */
  warBlockedUntil: Record<string, number>;
  pacts: Pact[];
  alliances: Alliance[];
  offers: Offer[];
  marks: Record<string, Marks>;
  /** Current Leader (anti-runaway), or null. */
  leader: string | null;
}

export interface VictoryState {
  throne: { holders: string[]; streak: number };
  domination: { holders: string[]; streak: number };
}

export interface Winner {
  players: string[];
  reason: 'throne' | 'domination' | 'reckoning';
  round: number;
}

export interface RoundEvent {
  kind:
    | 'built' | 'trained' | 'researched' | 'age' | 'landmark' | 'claimed' | 'claimFailed' | 'starved' | 'grew' | 'wasted'
    | 'battle' | 'captured' | 'lost' | 'cleared' | 'disbanded' | 'unpaid' | 'chief' | 'deal' | 'diplomacy' | 'market'
    | 'rebel' | 'season' | 'invalid' | 'info';
  text: string;
  at?: string;
}

export interface BattleReport {
  at: string;
  attacker: string; // player id or NEUTRAL
  defender: string;
  attackerLost: UnitType[];
  defenderLost: UnitType[];
  /** Tribe warriors lost (neutral defender). */
  tribeLost?: number;
  rounds: number;
  attackerWon: boolean;
  captured: boolean;
}

export interface Report {
  round: number;
  produced: Cost;
  consumed: Cost;
  wasted: Cost;
  starved: number;
  grown: number;
  events: RoundEvent[];
  battles: BattleReport[];
}

export interface NewsItem {
  round: number;
  kind: 'age' | 'landmark' | 'war' | 'peace' | 'pact' | 'alliance' | 'betrayal' | 'capital' | 'crown' | 'throne' | 'rebel' | 'victory' | 'era' | 'season' | 'info';
  text: string;
  players?: string[];
}

export interface GameOptions {
  pace: PaceId;
  /** Seconds per planning phase, or null for no timer. Used by controllers, not by the engine. */
  timer: number | null;
  /** Empty homelands become wild tribal land instead of bot seats (setup helper only). */
  openLands: boolean;
  /** Map id registered with data.ts (default: the generated Crown of Ten). */
  mapId: string;
  tips: boolean;
  /**
   * Public per-game number for bot tie-breaks (a hash of the seed, so it cannot be used to predict the RNG).
   * Optional: saves from before it existed load without it.
   */
  botSalt?: number;
}

export interface WarState {
  version: 3;
  mapId: string;
  options: GameOptions;
  round: number;
  season: Season;
  era: number; // world era 1..5
  roundLimit: number;
  rng: number;
  nextId: number;
  players: PlayerState[];
  provinces: Record<string, ProvinceState>;
  units: Unit[];
  /** Neutral garrisons by province id. */
  tribes: Record<string, TribeState>;
  queues: { construction: ConstructionJob[]; training: TrainingJob[]; landmark: LandmarkJob[] };
  prices: Record<Good, number>;
  diplomacy: DiplomacyState;
  /** Orders submitted this round (planning), cleared after resolution. */
  orders: Record<string, Order[]>;
  ready: Record<string, boolean>;
  /** Player ids in this round's initiative order. */
  initiative: string[];
  reports: Record<string, Report>;
  news: NewsItem[];
  victory: VictoryState;
  winner: Winner | null;
  stats: { battles: number; captures: number; starvation: number; firstPvpBattle: number | null };
}

// ---------- setup ----------

export interface PlayerSetup {
  name: string;
  kind: PlayerKind;
  difficulty?: Difficulty;
  personality?: Personality;
  /** Homeland realm id; default: the seat's homeland in ring order. */
  realm?: string;
}

// ---------- orders ----------

export type Order =
  | { type: 'setLabor'; labor: Partial<Record<Resource, number>> }
  | { type: 'setGrowth'; on: boolean }
  | { type: 'build'; province: string; building: BuildingType }
  | { type: 'cancelBuild'; job: number }
  | { type: 'train'; province: string; building: BuildingType; unit: UnitType; count: number; zone?: string }
  | { type: 'research'; track: TechTrack }
  | { type: 'startAge'; landmark: LandmarkChoice }
  | { type: 'buy'; good: Good; qty: number }
  | { type: 'sell'; good: Good; qty: number }
  | { type: 'move'; units: number[]; to: string; path?: string[] }
  | { type: 'declareWar'; target: string }
  | { type: 'offerPeace'; target: string }
  | { type: 'offerPact'; target: string }
  | { type: 'offerAlliance'; target: string }
  | { type: 'leaveAlliance' }
  | { type: 'offerDeal'; target: string; give: Cost; get: Cost; pact?: boolean }
  | { type: 'answer'; offer: number; accept: boolean }
  | { type: 'setCapital'; province: string }
  | { type: 'ready' };

export type OrderType = Order['type'];

export interface SubmitResult {
  state: WarState;
  /** One entry per rejected order: its index in the submitted list and a player-readable reason. */
  errors: { index: number; order: Order; error: string }[];
}

// ---------- player view (fog-filtered; what UI, bots and online guests get) ----------

export interface PublicPlayer {
  id: string;
  seat: number;
  name: string;
  realm: string;
  kind: PlayerKind;
  difficulty: Difficulty;
  age: number;
  capital: string | null;
  provinces: number;
  population: number;
  score: number;
  landmarks: string[];
  rebel: boolean;
  traitor: boolean;
  leader: boolean;
  ready: boolean;
  botControlled: boolean;
}

export interface ProvinceView {
  /** Owner if this province was ever seen by the viewer, else undefined. */
  owner?: string;
  visible: boolean;
  /** Buildings and tribe only while visible. */
  buildings?: BuildingType[];
  tribe?: TribeState;
  variant?: VariantKind | null;
}

export interface PlayerView {
  me: string;
  mapId: string;
  options: GameOptions;
  round: number;
  season: Season;
  era: number;
  roundLimit: number;
  self: PlayerState;
  players: PublicPlayer[];
  provinces: Record<string, ProvinceView>;
  /** Own units, allied units, and units in visible places. */
  units: Unit[];
  /** Ids of sea zones currently visible. */
  visibleSeas: string[];
  queues: { construction: ConstructionJob[]; training: TrainingJob[]; landmark: LandmarkJob[] };
  /** Public landmark progress of everyone ("NAME is building the Great Forge"). */
  landmarksInProgress: LandmarkJob[];
  prices: Record<Good, number>;
  diplomacy: {
    stances: Record<string, Stance>;
    pendingWars: DiplomacyState['pendingWars'];
    pacts: Pact[];
    alliances: Alliance[];
    offers: Offer[]; // only offers to or from me
    marks: Record<string, Marks>;
    leader: string | null;
  };
  orders: Order[];
  ready: boolean;
  initiative: string[];
  report: Report | null;
  news: NewsItem[];
  victory: VictoryState;
  winner: Winner | null;
  tip: string | null;
}
