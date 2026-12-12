// Bot planner (spec 17). Decides one round of orders for one seat from that seat's PlayerView only.
// Steps: answer offers, diplomacy, age-up, research, construction, training, market, labor, moves, Ready.
// Every order is checked against a state rebuilt from the view (shim.ts) and applied to it in turn, so the plan
// never overspends and the real engine accepts it.
import { AGES, BUILDINGS, ECONOMY, GOODS, RESOURCES, UNITS, UNIT_TYPES, WAR, hopDistance, hopsFrom, mapIndex } from '../data';
import { NEUTRAL } from '../types';
import type {
  BuildingType, Cost, Good, Order, PlayerState, PlayerView, Resource, TechTrack, Unit, UnitType, WarState,
} from '../types';
import {
  ageCheck, ageCost, battleOdds, buildCheck, canBuildHere, claimCost, command, commandUsed, crews, crewsBusy, dealValue,
  hasPact, isAtWar, paceRound, researchCheck, shelter, storageCap, trainCheck, unitCost, validateOrder, warOpensRound,
  willBeAtWar, yieldPer, slotsIn, capitalsOpenRound, upkeepPreview, hearths, batchSize, quote, areAllied, boatSpace,
} from '../engine';
import { applyEconomyOrder, ECONOMY_ORDERS, MARKET_ORDERS } from '../engine/orders';
import { ownedBuildings, peopleCount, soldierPeople } from '../engine/economy';
import { seasonOf, WINTER, AUTUMN, SPRING } from '../engine/season';
import { stateFromView } from './shim';
import { BOTS, difficultyRules, personalityRules } from './personality';
import type { DifficultyRules, PersonalityRules } from './personality';

const E = BOTS.economy;
const M = BOTS.military;
const NAVY = BOTS.navy;
const AIR = BOTS.air;
const PACTS = BOTS.pacts;

type Bag = Record<Resource, number>;
/**
 * Seat-neutral tie-break in [0, 1): a hash of the round, the bot and the candidate. Sorting ties by id favored
 * low seats and the realms early in the alphabet (seats 1 and 2 drew far more wars), so ties use this instead.
 */
export function tieBreak(round: number, me: string, key: string): number {
  let h = 2166136261 ^ round;
  for (const ch of `${me}|${key}`) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
  h ^= h >>> 13;
  h = Math.imul(h, 0x5bd1e995);
  h ^= h >>> 15;
  return (h >>> 0) / 4294967296;
}

const zero = (): Bag => ({ food: 0, wood: 0, stone: 0, metal: 0, gold: 0, oil: 0, rare: 0 });
const addTo = (a: Bag, c: Cost, k = 1) => { for (const [r, v] of Object.entries(c) as [Resource, number][]) a[r] += v * k; };

class Planner {
  readonly s: WarState;
  readonly me: string;
  readonly p: PlayerState;
  readonly orders: Order[] = [];
  readonly moved = new Set<number>();
  readonly per: PersonalityRules;
  readonly dif: DifficultyRules;
  /** Resources wanted soon (age-up, key buildings), kept back from optional spending. */
  reserve: Bag = zero();
  /** Requirements met: savings for the age-up come first. */
  ageLock = false;
  /** Costs of essential buildings that could not be paid yet (kept back from claims, soldiers, trades). */
  held: Bag = zero();
  /** Resources the bot needs but has no free work slot for (claims look for land that yields them). */
  slotShort = new Set<Resource>();
  /** Resource goals for labor planning. */
  goal: Bag = zero();
  readonly map;
  readonly visible: Set<string>;

  constructor(readonly v: PlayerView) {
    this.s = stateFromView(v);
    this.me = v.me;
    this.p = this.s.players.find((x) => x.id === v.me)!;
    this.per = personalityRules(this.p.personality);
    this.dif = difficultyRules(this.p.difficulty);
    this.map = mapIndex(this.s.mapId);
    this.visible = new Set(Object.entries(v.provinces).filter(([, pv]) => pv.visible).map(([id]) => id));
    for (const z of v.visibleSeas) this.visible.add(z);
  }

  // ---------- order helpers ----------

  /** Check an order against the planning state and apply it there (economy) or record it (others). */
  try(o: Order): boolean {
    if (ECONOMY_ORDERS.has(o.type) || MARKET_ORDERS.has(o.type)) {
      const why = applyEconomyOrder(this.s, null, this.me, o);
      if (why) return false;
    } else {
      if (validateOrder(this.s, this.me, o)) return false;
      if (o.type === 'move') {
        if (o.units.some((u) => this.moved.has(u))) return false;
        for (const u of o.units) this.moved.add(u);
      }
    }
    this.orders.push(o);
    return true;
  }

  get stock() { return this.p.stock; }
  _owned: string[] | null = null;
  owned(): string[] { return [...(this._owned ??= Object.keys(this.s.provinces).filter((id) => this.s.provinces[id].owner === this.me))]; }
  def(id: string) { return this.map.province.get(id); }
  myUnits(): Unit[] { return this.s.units.filter((u) => u.owner === this.me); }
  free(c: Cost): boolean {
    return (Object.entries(c) as [Resource, number][]).every(([r, v]) => this.stock[r] - this.reserve[r] - this.held[r] >= v);
  }
  people() { return peopleCount(this.s, this.p); }
  atWarWith(): string[] { return this.s.players.filter((o) => o.id !== this.me && willBeAtWar(this.s, this.me, o.id)).map((o) => o.id); }

  // ---------- main ----------

  plan(): Order[] {
    if (this.v.winner) return [{ type: 'ready' }];
    this.answerOffers();
    if (this.p.rebel) {
      this.rebel();
      this.orders.push({ type: 'ready' });
      return this.orders;
    }
    this.fixCapital();
    this.diplomacy();
    this.pactsAndAlliances();
    this.ageUp();
    this.research();
    this.construction();
    this.training();
    this.market();
    this.labor();
    this.moves();
    this.orders.push({ type: 'ready' });
    return this.orders;
  }

  // ---------- diplomacy ----------

  power(units: Unit[]): number {
    let n = 0;
    for (const u of units) {
      const d = UNITS[u.type];
      if (d.command === 0 && u.type !== 'chief') continue;
      if (d.domain !== 'land') continue;
      n += (d.attack + d.defense) / 2;
    }
    return n;
  }

  answerOffers() {
    for (const o of this.v.diplomacy.offers) {
      if (o.to !== this.me) continue;
      let accept = false;
      const them = this.s.players.find((x) => x.id === o.from)!;
      if (o.kind === 'peace') {
        const warRounds = this.warLength(o.from);
        accept = (warRounds >= M.peaceAfterRounds - 2 && !this.atCapitalOf(o.from)) || this.losingTo(o.from);
      } else if (o.kind === 'pact') {
        const mine = this.power(this.myUnits());
        const theirs = this.power(this.s.units.filter((u) => u.owner === o.from));
        accept = !(mine > theirs * M.pactIfWeaker && this.p.age >= them.age) && !this.atWarWith().includes(o.from);
      } else if (o.kind === 'deal') {
        const gain = dealValue(this.s, o.give ?? {});
        const loss = dealValue(this.s, o.get ?? {});
        const canPay = (Object.entries(o.get ?? {}) as [Resource, number][]).every(([r, v]) => this.stock[r] >= v);
        accept = canPay && gain >= loss * (1 + BOTS.deals.margin);
      }
      else if (o.kind === 'alliance') {
        // Coalitions only: accept an alliance from someone who fights one of my enemies (the Leader first).
        const theirWars = this.s.players.filter((x) => x.id !== o.from && willBeAtWar(this.s, o.from, x.id)).map((x) => x.id);
        const common = this.atWarWith().filter((w) => theirWars.includes(w));
        const coalitionTime = common.includes(this.s.diplomacy.leader ?? '') || this.s.round >= paceRound(this.s, PACTS.allianceFromRound);
        accept = PACTS.allianceVsLeader && coalitionTime && !this.atWarWith().includes(o.from) && common.length > 0;
      }
      if (!this.try({ type: 'answer', offer: o.id, accept }) && accept) this.try({ type: 'answer', offer: o.id, accept: false });
    }
  }

  warLength(other: string): number {
    const news = this.v.news.filter((n) => n.kind === 'war' && n.players?.includes(other) && n.players.includes(this.me));
    if (!news.length) return 99;
    return this.s.round - Math.min(...news.map((n) => n.round));
  }

  /** My field units stand next to this player's capital. */
  atCapitalOf(other: string): boolean {
    const cap = this.s.players.find((x) => x.id === other)?.capital;
    if (!cap) return false;
    const links = this.def(cap)?.links ?? [];
    return this.myUnits().some((u) => links.includes(u.at) && UNITS[u.type].command > 0);
  }

  /** Tie-break that changes every round (one-off choices such as whom to declare war on). */
  tie(key: string): number {
    return tieBreak(this.s.round, this.me, key);
  }

  private _salt: number | null = null;
  /**
   * Tie-break that stays the same for the whole game (targets the army walks to, so it does not turn around every
   * round). Salted per game, so the same seat does not always make the same choice.
   */
  stableTie(key: string): number {
    if (this._salt === null) {
      // Per-game salt from the options (older saves: the seeded bonus-land layout of my homeland).
      let salt = this.v.options.botSalt ?? 0;
      if (!this.v.options.botSalt) for (const [id, pv] of Object.entries(this.s.provinces)) if (pv.variant && this.def(id)?.realm === this.p.realm) salt = (salt + Math.floor(tieBreak(0, id, pv.variant) * 1e9)) | 0;
      this._salt = salt;
    }
    return tieBreak(this._salt, this.me, key);
  }

  losingTo(other: string): boolean {
    const mine = this.power(this.myUnits());
    const theirs = this.power(this.s.units.filter((u) => u.owner === other));
    const cap = this.p.capital;
    const threatened = !!cap && this.s.units.some((u) => u.owner === other && this.map.province.get(cap)!.links.includes(u.at));
    return mine < theirs * M.peaceIfWeaker || threatened && mine < theirs;
  }

  diplomacy() {
    const s = this.s;
    const wars = this.atWarWith();
    // Peace when a war goes badly.
    for (const w of wars) {
      // War weariness: news is kept 10 rounds, so a war with no news is at least that old.
      const len = this.warLength(w);
      const theirs = this.power(s.units.filter((u) => u.owner === w));
      const winning = this.power(this.myUnits()) >= theirs * M.keepWarIfStronger && this.atCapitalOf(w);
      if ((this.losingTo(w) && len >= 4) || (len >= M.peaceAfterRounds && !winning)) this.try({ type: 'offerPeace', target: w });
    }
    if (s.round < Math.max(warOpensRound(s), paceRound(s, this.dif.warFrom))) return;
    if (this.p.age < this.per.warFromAge) return;
    if (wars.length >= this.per.maxWars) return;
    const field = this.fieldUnits();
    const myPower = this.power(field);
    if (field.length < M.minWarUnits) return;
    const mine = new Set(this.owned());
    let best: { id: string; score: number } | null = null;
    for (const o of s.players) {
      if (o.id === this.me || wars.includes(o.id) || hasPact(s, this.me, o.id) || areAllied(s, this.me, o.id)) continue;
      if (validateOrder(s, this.me, { type: 'declareWar', target: o.id })) continue;
      // Reach: their known provinces near mine (their homeland counts: the map layout is public).
      const theirs = this.enemyLand(o.id);
      let reach = Infinity;
      for (const t of theirs) for (const m of mine) reach = Math.min(reach, hopDistance(s.mapId, m, t, 'land'));
      if (reach > M.warReach) continue;
      const near = s.units.filter((u) => u.owner === o.id && UNITS[u.type].domain === 'land');
      const est = Math.max(this.power(near), o.age * 4);
      if (myPower < est * this.per.warRatio * this.dif.warRatioFactor) continue;
      let score = myPower / Math.max(1, est) + (s.diplomacy.leader === o.id ? 2 : 0) + (o.rebel ? -5 : 0) - reach * 0.2;
      // Crown gates they hold are worth a war from the Kingdom age.
      if (this.p.age >= M.crownFromAge && theirs.some((t) => this.def(t)?.region === 'gate')) score += 1;
      if (!best || score > best.score || (score === best.score && this.tie(o.id) > this.tie(best.id))) best = { id: o.id, score };
    }
    if (best) this.try({ type: 'declareWar', target: best.id });
  }

  /**
   * Pacts and coalitions (runs after the war decision). At war, secure the other flank with a non-aggression pact;
   * against the Leader, ask another of its enemies for an alliance.
   */
  pactsAndAlliances() {
    const s = this.s;
    if (s.round < warOpensRound(s) || this.p.rebel) return;
    const wars = this.atWarWith();
    if (!wars.length) return;
    let offers = 0;
    const mine = new Set(this.owned());
    const reachOf = (pid: string) => {
      let r = Infinity;
      for (const t of this.enemyLand(pid)) for (const m of mine) r = Math.min(r, hopDistance(s.mapId, m, t, 'land'));
      return r;
    };
    if (PACTS.flankWhenAtWar) {
      const others = s.players
        .filter((o) => o.id !== this.me && !o.rebel && !wars.includes(o.id) && !hasPact(s, this.me, o.id) && !areAllied(s, this.me, o.id))
        .map((o) => ({ id: o.id, reach: reachOf(o.id) }))
        .filter((x) => x.reach <= M.warReach)
        // Only a flank that could hurt me: its army is at least close to mine.
        .filter((x) => this.power(s.units.filter((u) => u.owner === x.id)) >= this.power(this.myUnits()) * PACTS.flankIfTheirPower)
        .sort((a, b) => a.reach - b.reach || this.tie(b.id) - this.tie(a.id));
      for (const o of others) {
        if (offers >= PACTS.maxOffersPerRound) break;
        // Ask the same neighbour again only every few rounds (bots keep no memory between rounds).
        if ((s.round + Math.floor(this.stableTie(o.id) * PACTS.offerEvery)) % PACTS.offerEvery !== 0) continue;
        if (this.try({ type: 'offerPact', target: o.id })) offers++;
      }
    }
    // The common enemy: the Leader, else the top scorer among my enemies.
    const top = [...wars].sort((a, b) => (s.players.find((x) => x.id === b)?.score ?? 0) - (s.players.find((x) => x.id === a)?.score ?? 0))[0];
    const leader = s.diplomacy.leader && wars.includes(s.diplomacy.leader) ? s.diplomacy.leader : PACTS.allianceVsTopScorer ? top : null;
    // Before the War act, only the Leader mark (20 percent of the land) brings bots into an alliance.
    const coalitionTime = s.diplomacy.leader === leader || s.round >= paceRound(s, PACTS.allianceFromRound);
    if (PACTS.allianceVsLeader && coalitionTime && leader && leader !== this.me && (s.round + Math.floor(this.stableTie(leader) * PACTS.offerEvery)) % PACTS.offerEvery === 0) {
      const friends = s.players
        .filter((o) => o.id !== this.me && o.id !== leader && !o.rebel && willBeAtWar(s, o.id, leader) && !wars.includes(o.id) && !areAllied(s, this.me, o.id))
        .sort((a, b) => this.tie(b.id) - this.tie(a.id));
      for (const o of friends) if (this.try({ type: 'offerAlliance', target: o.id })) break;
    }
  }

  /** Where the army waits in peace: my province nearest to the closest neighbour's land (or the capital). */
  frontProvince(): string | null {
    const s = this.s;
    const mine = this.owned();
    if (!mine.length) return null;
    let best: string | null = null, bd = Infinity;
    const myCap = this.p.capital ?? mine[0];
    for (const o of s.players) {
      if (o.id === this.me || hasPact(s, this.me, o.id) || o.rebel) continue;
      const cap = o.capital ?? this.map.capitals.get(o.realm);
      if (!cap || hopDistance(s.mapId, myCap, cap, 'land') > 10) continue;
      const from = hopsFrom(s.mapId, cap, 'land');
      for (const m of mine) {
        const d = from.get(m) ?? Infinity;
        if (d < bd || (d === bd && best && m < best)) { bd = d; best = m; }
      }
    }
    return best ?? myCap;
  }

  /** Provinces of a player as far as the bot knows: seen ones, plus unseen land of their homeland. */
  enemyLand(pid: string): string[] {
    const s = this.s;
    const realm = s.players.find((x) => x.id === pid)?.realm;
    return Object.keys(s.provinces).filter((id) => {
      if (s.provinces[id].owner === pid) return true;
      if (this.visible.has(id) || this.v.provinces[id]?.owner !== undefined) return false;
      return this.def(id)?.realm === realm;
    });
  }

  fixCapital() {
    if (this.p.capital && this.s.provinces[this.p.capital]?.owner === this.me) return;
    const owned = this.owned();
    const towns = owned.filter((id) => this.s.provinces[id].buildings.includes('townHall'));
    for (const id of [...towns, ...owned]) if (this.try({ type: 'setCapital', province: id })) return;
  }

  // ---------- rebels ----------

  rebel() {
    const band = this.myUnits().filter((u) => UNITS[u.type].domain === 'land' && u.readyRound <= this.s.round);
    const owned = this.owned();
    if (owned.length) {
      for (const id of owned) if (this.try({ type: 'build', province: id, building: 'campfire' })) break;
      return;
    }
    if (!band.length) return;
    const at = band[0].at;
    const def = this.def(at);
    if (!def) return;
    if (this.s.provinces[at].owner === NEUTRAL && !this.s.tribes[at]) return; // stay and claim here
    const spot = def.links.find((n) => this.s.provinces[n].owner === NEUTRAL && !this.s.tribes[n] && !this.s.units.some((u) => u.at === n && u.owner !== this.me));
    const here = band.filter((u) => u.at === at).map((u) => u.id);
    if (spot) this.try({ type: 'move', units: here, to: spot });
    else for (const n of def.links) if (this.try({ type: 'move', units: here, to: n })) break;
  }

  // ---------- ages and research ----------

  nextAgeReady(): boolean { return !ageCheck(this.s, this.me); }

  ageUp() {
    const next = AGES[this.p.age];
    if (!next || this.s.queues.landmark.some((j) => j.player === this.me)) return;
    const cost = ageCost(this.s, this.me);
    const choice = this.per.landmarks[this.p.age - 1] ?? 'A';
    if (this.nextAgeReady()) {
      if (this.try({ type: 'startAge', landmark: choice })) return;
      // Save for it: nothing but shelter and defence may spend what the age-up needs.
      this.reserve = zero();
      addTo(this.reserve, cost);
      this.ageLock = true;
    } else if (this.nearlyReady()) {
      this.reserve = zero();
      addTo(this.reserve, cost);
      for (const r of RESOURCES) this.reserve[r] *= 0.6;
    }
  }

  /** Requirements close enough that the bot starts saving for the age-up. */
  nearlyReady(): boolean {
    const next = AGES[this.p.age];
    if (!next?.needs) return false;
    const n = next.needs;
    const popGap = (n.population ?? 0) - this.people();
    const provGap = (n.provinces ?? 0) - this.owned().length;
    const have = this.built();
    const queued = this.s.queues.construction.filter((j) => j.player === this.me).map((j) => j.building);
    const bGap = (n.buildings ?? []).filter((b) => !have.includes(b) && !queued.includes(b)).length;
    return popGap <= 4 && provGap <= 2 && bGap === 0;
  }

  research() {
    const order: TechTrack[] = this.p.age >= M.armyFromAge ? ['land', 'tools', 'naval', 'air'] : ['tools', 'land', 'naval', 'air'];
    for (const t of order) {
      while (!researchCheck(this.s, this.me, t)) if (!this.try({ type: 'research', track: t })) break;
    }
  }

  // ---------- construction ----------

  build(province: string, b: BuildingType, essential = false): boolean {
    if (buildCheck(this.s, this.me, province, b)) return false;
    const cost = BUILDINGS[b].cost;
    if (!essential && !this.free(cost)) return false;
    return this.try({ type: 'build', province, building: b });
  }

  crewsFree() { return crews(this.s, this.me) - crewsBusy(this.s, this.me); }

  _cap = new Map<Resource, number>();
  cap(r: Resource): number {
    let v = this._cap.get(r);
    if (v === undefined) this._cap.set(r, (v = storageCap(this.s, this.me, r)));
    return v;
  }
  _command: number | null = null;
  cmd(): number { return (this._command ??= command(this.s, this.me)); }
  _dist = new Map<string, Map<string, number>>();

  _built: BuildingType[] | null = null;
  /** Buildings standing in my provinces (cached: they only change at resolution). */
  built(): BuildingType[] {
    return (this._built ??= ownedBuildings(this.s, this.me));
  }
  has(b: BuildingType): boolean {
    return this.built().includes(b) || this.s.queues.construction.some((j) => j.player === this.me && j.building === b);
  }
  count(b: BuildingType): number {
    return this.built().filter((x) => x === b).length + this.s.queues.construction.filter((j) => j.player === this.me && j.building === b).length;
  }

  /** Best province for a building (by how much the province yields its resource). */
  bestSite(b: BuildingType, score: (id: string) => number = () => 0): string | null {
    const bd = BUILDINGS[b];
    const sites = this.owned().filter((id) => {
      if (!canBuildHere(this.s, id, b)) return false;
      const n = this.s.provinces[id].buildings.filter((x) => x === b).length + this.s.queues.construction.filter((j) => j.province === id && j.building === b).length;
      return n < bd.max;
    });
    sites.sort((a, c) => score(c) - score(a) || (a < c ? -1 : 1));
    for (const id of sites.slice(0, 4)) if (!buildCheck(this.s, this.me, id, b)) return id;
    return sites[0] ?? null;
  }

  shelterRoom(): number {
    const queued = this.s.queues.construction.filter((j) => j.player === this.me).reduce((n, j) => n + (BUILDINGS[j.building].shelter ?? 0), 0);
    return shelter(this.s, this.me) + queued - this.people();
  }

  construction() {
    const s = this.s;
    const age = this.p.age;
    const cap = this.p.capital;
    if (!cap || s.provinces[cap]?.owner !== this.me) return;
    const next = AGES[age];
    const wants: [BuildingType, () => string | null, boolean][] = [];
    const yieldScore = (r: Resource) => (id: string) => yieldPer(s, this.p, id, r) * slotsIn(s, id);
    // Hearth first (a Rebel refound or a lost campfire).
    if (hearths(s, this.me) === 0) wants.push(['campfire', () => cap, true]);
    // Shelter before the cap stops growth.
    if (this.shelterRoom() <= E.shelterHeadroom + hearths(s, this.me)) {
      const home = age >= 2 ? 'house' : 'hut';
      wants.push([home, () => this.bestSite(home, (id) => (id === cap ? 1 : 0)), true]);
    }
    // Age requirements. Buildings that need a settlement (library) need a town hall first.
    const capHall = s.provinces[cap].buildings.includes('townHall') || s.queues.construction.some((j) => j.player === this.me && j.province === cap && j.building === 'townHall');
    if (age >= 2 && !capHall && (next?.needs?.buildings ?? []).some((b) => !this.has(b) && BUILDINGS[b].where === 'settlement')) wants.push(['townHall', () => cap, true]);
    for (const b of next?.needs?.buildings ?? []) {
      if (!this.has(b)) {
        const r = BUILDINGS[b].improvement;
        wants.push([b, () => this.bestSite(b, r ? yieldScore(r) : (id) => (id === cap ? 1 : 0)), true]);
      }
    }
    // Town hall in the capital at Village (shelter, gold, slot), then extra settlements.
    if (age >= 2 && !s.provinces[cap].buildings.includes('townHall') && !s.queues.construction.some((j) => j.player === this.me && j.province === cap && j.building === 'townHall')) {
      wants.push(['townHall', () => cap, true]);
    }
    // Improvements.
    const food = this.foodTight();
    wants.push(['farm', () => this.bestSite('farm', yieldScore('food')), food]);
    if (age >= 1) wants.push(['lumberCamp', () => this.bestSite('lumberCamp', yieldScore('wood')), false]);
    if (age >= 2 && !this.has('mine')) wants.push(['mine', () => this.bestSite('mine', yieldScore('metal')), true]);
    if (this.count('quarry') < 1) wants.push(['quarry', () => this.bestSite('quarry', (id) => yieldScore('stone')(id) - yieldScore('metal')(id)), false]);
    // Storage.
    for (const r of GOODS) {
      if (this.stock[r] >= this.cap(r) * E.storeAtShare) { wants.push(['storehouse', () => this.bestSite('storehouse'), true]); break; }
    }
    if (age >= 2) wants.push(['market', () => this.bestSite('market', (id) => (id === cap ? 1 : 0)), this.has('townHall')]);
    if (age >= 2) wants.push(['barracks', () => (this.count('barracks') < Math.max(1, (age - 1) * E.barracksPerAge) ? this.bestSite('barracks', (id) => (id === cap ? 2 : this.def(id)?.terrain === 'mountain' ? 1 : 0)) : null), false]);
    if (age >= 3) {
      const towns = this.count('townHall');
      if (towns < 1 + (age - 2) * E.extraTownHallsPerAge) wants.push(['townHall', () => this.bestSite('townHall', yieldScore('food')), false]);
      wants.push(['library', () => this.bestSite('library', (id) => (id === cap ? 1 : 0)), false]);
      wants.push(['walls', () => (this.atWarWith().length || age >= 4 ? this.bestSite('walls', (id) => (id === cap ? 2 : 0)) : null), false]);
    }
    if (age >= 4) {
      wants.push(['oilWell', () => this.bestSite('oilWell'), true]);
      wants.push(['rareMine', () => this.bestSite('rareMine'), true]);
      wants.push(['factory', () => this.bestSite('factory', (id) => (id === cap ? 1 : 0)), false]);
    }
    if (age >= 5) wants.push(['lab', () => this.bestSite('lab', (id) => (id === cap ? 1 : 0)), false]);
    // Navy for the isle, air force in the Empire age.
    const isle = this.islePlan();
    if (isle && !this.dockFor(isle.zone)) wants.push(['dock', () => (canBuildHere(s, isle.stage, 'dock') ? isle.stage : null), false]);
    if (age >= AIR.fromAge && !this.has('airbase')) wants.push(['airbase', () => this.bestSite('airbase', (id) => (id === cap ? 1 : 0)), false]);
    // More improvements when crews idle.
    wants.push(['farm', () => this.bestSite('farm', yieldScore('food')), false]);
    wants.push(['lumberCamp', () => this.bestSite('lumberCamp', yieldScore('wood')), false]);
    if (age >= 2) wants.push(['mine', () => this.bestSite('mine', yieldScore('metal')), false]);
    if (age >= 2 && this.shelterRoom() <= E.shelterHeadroom + 4) wants.push(['house', () => this.bestSite('house', (id) => (id === cap ? 1 : 0)), false]);

    // In priority order; an essential building that cannot be paid yet holds its cost back from later wants.
    const tried = new Set<string>();
    const held = this.held;
    for (const [b, site, essential] of wants) {
      if (this.crewsFree() <= 0) break;
      const at = site();
      if (!at || tried.has(`${b}@${at}`)) continue;
      tried.add(`${b}@${at}`);
      const cost = BUILDINGS[b].cost as Cost;
      // Buildings the next age needs are part of the age-up, so the age-up savings do not hold them back.
      const vital = b === 'campfire' || b === 'hut' || b === 'house' || !!next?.needs?.buildings?.includes(b) || (b === 'townHall' && at === cap);
      const ok = (Object.entries(cost) as [Resource, number][]).every(([r, v]) => this.stock[r] - held[r] - (essential && (!this.ageLock || vital) ? 0 : this.reserve[r]) >= v);
      if (ok && this.build(at, b, true)) continue;
      if (essential) addTo(held, cost);
    }
  }

  foodTight(): boolean {
    return this.netFood() < 2 || this.stock.food < this.eaters() * 2;
  }

  eaters(): number {
    return this.p.population + this.s.units.filter((u) => u.owner === this.me && UNITS[u.type].people && UNITS[u.type].eats !== false).length;
  }

  netFood(): number {
    let out = 0;
    for (const id of this.owned()) out += yieldPer(this.s, this.p, id, 'food') > 0 ? 0 : 0;
    return (this.p.labor.food ?? 0) * 3 - this.eaters();
  }

  // ---------- training ----------

  bestUnit(building: BuildingType): UnitType | null {
    return this.unitChoices(building)[0] ?? null;
  }

  /** Land units this building can train, best first (current and previous age only). */
  unitChoices(building: BuildingType): UnitType[] {
    const opts = (BUILDINGS[building].trains ?? []).filter((t) => UNITS[t].age <= this.p.age && UNITS[t].age >= this.p.age - 1 && UNITS[t].domain === 'land' && !UNITS[t].noAttack && !UNITS[t].siege);
    opts.sort((a, b) => UNITS[b].age - UNITS[a].age || UNITS[b].attack + UNITS[b].defense - (UNITS[a].attack + UNITS[a].defense));
    return opts;
  }

  trainAt(building: BuildingType, unit: UnitType, want: number, essential = false): number {
    const sites = this.owned().filter((id) => this.s.provinces[id].buildings.includes(building));
    let made = 0;
    for (const at of sites) {
      if (made >= want) break;
      let n = Math.min(batchSize(this.s, this.me), want - made);
      while (n > 0) {
        const o = { type: 'train' as const, province: at, building, unit, count: n };
        const cost = unitCost(this.s, this.me, unit, n);
        const ok = essential && (!this.ageLock || this.per.armyFirst) ? (Object.entries(cost) as [Resource, number][]).every(([r, v]) => this.stock[r] - this.held[r] >= v) : this.free(cost);
        if (!trainCheck(this.s, this.me, o) && ok) {
          if (this.try(o)) { made += n; break; }
        }
        n--;
      }
    }
    return made;
  }

  // ---------- navy and air ----------

  /** The isle to take next: the bot's own facing isle first, then any isle in a sea zone it touches. */
  _isle: { isle: string; zone: string; stage: string } | null | undefined;
  islePlan(): { isle: string; zone: string; stage: string } | null {
    if (this._isle !== undefined) return this._isle;
    this._isle = null;
    const s = this.s;
    if (this.p.age < NAVY.fromAge) return null;
    const mine = this.owned();
    const coastal = mine.filter((id) => (this.def(id)?.coast ?? []).length && this.def(id)?.region !== 'isle');
    // One isle per bot: its own facing isle (or, once that is held, nothing more), so the navy stays a side show.
    const own = `isle-${this.p.realm}`;
    if (s.provinces[own]?.owner === this.me) return null;
    const isles = Object.keys(s.provinces).filter((id) => id === own && !(s.provinces[id].owner !== NEUTRAL && !willBeAtWar(s, this.me, s.provinces[id].owner)));
    isles.sort((a, b) => (b === `isle-${this.p.realm}` ? 1 : 0) - (a === `isle-${this.p.realm}` ? 1 : 0) || this.stableTie(b) - this.stableTie(a));
    for (const isle of isles) {
      const zone = this.def(isle)!.coast[0];
      const stage = coastal.filter((id) => this.def(id)!.coast.includes(zone)).sort((a, b) => (a === this.p.capital ? 1 : 0) - (b === this.p.capital ? 1 : 0) || this.stableTie(b) - this.stableTie(a))[0];
      if (stage) return (this._isle = { isle, zone, stage });
    }
    return null;
  }

  /** An owned province with a dock that launches into this sea zone. */
  dockFor(zone: string): string | null {
    const withDock = this.owned().filter((id) => this.s.provinces[id].buildings.includes('dock') && this.def(id)!.coast.includes(zone));
    if (withDock.length) return withDock[0];
    return this.s.queues.construction.some((j) => j.player === this.me && j.building === 'dock') ? 'queued' : null;
  }

  trainNavyAndAir() {
    const s = this.s;
    const cmdLeft = this.cmd() - commandUsed(s, this.me);
    if (cmdLeft <= 0) return;
    const isle = this.islePlan();
    const atWar = this.atWarWith();
    const calm = !atWar.length || (!atWar.some((w) => this.losingTo(w)) && this.fieldUnits().length >= NAVY.landingParty + NAVY.spareFieldAtWar);
    if (isle && this.combatUnits().length >= NAVY.landingParty && calm) {
      const dock = this.dockFor(isle.zone);
      const ships = this.myUnits().filter((u) => UNITS[u.type].domain === 'sea').length + s.queues.training.filter((j) => j.player === this.me && UNITS[j.unit].domain === 'sea').reduce((n, j) => n + j.count, 0);
      const queued = s.queues.training.filter((j) => j.player === this.me && UNITS[j.unit].domain === 'sea').reduce((n, j) => n + j.count * (UNITS[j.unit].carries ?? 0), 0);
      if (dock && dock !== 'queued' && ships < NAVY.maxShips && boatSpace(s, this.me, isle.zone) + queued < NAVY.landingParty) {
        const kinds = (['transport', 'galley', 'raft'] as UnitType[]).filter((u) => UNITS[u].age <= this.p.age);
        for (const u of kinds) if (this.trainAt('dock', u, 1) > 0) break;
      }
    }
    if (this.p.age >= AIR.fromAge && this.has('airbase')) {
      const planes = this.myUnits().filter((u) => UNITS[u.type].domain === 'air').length + s.queues.training.filter((j) => j.player === this.me && UNITS[j.unit].domain === 'air').reduce((n, j) => n + j.count, 0);
      if (planes < AIR.maxPlanes) this.trainAt('airbase', 'fighter', 1);
    }
  }

  /** Land a party on the isle: gather at the staging coast, then cross when the boats and the odds allow. */
  isleMoves(field: Unit[]): Set<number> {
    const used = new Set<number>();
    const plan = this.islePlan();
    if (!plan) return used;
    const s = this.s;
    const space = boatSpace(s, this.me, plan.zone);
    if (space <= 0 || s.units.some((u) => u.at === plan.zone && u.owner !== this.me && UNITS[u.type].domain === 'sea')) return used;
    // The isle waits while a war is on (the army is needed at home), unless the party is already afloat.
    const atWar = this.atWarWith();
    const busy = atWar.some((w) => this.losingTo(w)) || (atWar.length && field.length < NAVY.landingParty + NAVY.spareFieldAtWar);
    if (field.length < NAVY.landingParty + NAVY.spareField || (busy && !field.some((u) => u.at === plan.stage))) return used;
    const need = Math.max(2, this.targetPower(plan.isle) * NAVY.isleMargin);
    const pool = field.filter((u) => u.type !== 'chief').sort((a, b) => hopDistance(s.mapId, a.at, plan.stage, 'land') - hopDistance(s.mapId, b.at, plan.stage, 'land') || a.id - b.id);
    const party: Unit[] = [];
    let power = 0;
    for (const u of pool) {
      if (party.length >= Math.min(space, NAVY.landingParty) || power >= need * M.objectiveMargin) break;
      party.push(u);
      power += this.power([u]);
    }
    if (power < need) return used;
    for (const u of party) used.add(u.id);
    const ready = party.filter((u) => u.at === plan.stage);
    if (ready.length === party.length && this.odds(ready.map((u) => u.id), plan.isle) >= this.dif.attackOdds) {
      this.try({ type: 'move', units: ready.map((u) => u.id), to: plan.isle });
      return used;
    }
    for (const u of party) if (u.at !== plan.stage) this.stepToward([u.id], u.at, plan.stage);
    return used;
  }

  /** Aircraft strike the biggest enemy stack in range when the odds are fair. */
  airMoves() {
    const s = this.s;
    const planes = this.myUnits().filter((u) => UNITS[u.type].domain === 'air' && u.readyRound <= s.round && !this.moved.has(u.id));
    if (!planes.length || !this.atWarWith().length) return;
    const targets = new Map<string, number>();
    for (const u of s.units) if (u.owner !== this.me && willBeAtWar(s, this.me, u.owner) && this.def(u.at)) targets.set(u.at, (targets.get(u.at) ?? 0) + 1);
    const byBase = new Map<string, Unit[]>();
    for (const p of planes) (byBase.get(p.at) ?? byBase.set(p.at, []).get(p.at)!).push(p);
    for (const [, group] of byBase) {
      const ids = group.map((u) => u.id);
      const opts = [...targets].sort((a, b) => b[1] - a[1] || this.tie(b[0]) - this.tie(a[0]));
      for (const [at] of opts) {
        if (validateOrder(s, this.me, { type: 'move', units: ids, to: at })) continue;
        if (this.odds(ids, at) < AIR.strikeOdds) continue;
        if (this.try({ type: 'move', units: ids, to: at })) break;
      }
    }
  }

  combatUnits(): Unit[] {
    return this.myUnits().filter((u) => UNITS[u.type].domain === 'land' && UNITS[u.type].command > 0);
  }

  inTraining(): number {
    return this.s.queues.training.filter((j) => j.player === this.me).reduce((n, j) => n + j.count, 0);
  }

  training() {
    this.trainNavyAndAir();
    const s = this.s;
    const age = this.p.age;
    const cmd = this.cmd();
    const used = commandUsed(s, this.me);
    const army = this.combatUnits().length + this.inTraining();
    const hearth: BuildingType = this.has('townHall') ? 'townHall' : 'campfire';
    // Scout once the camp can spare a worker.
    const scouts = this.myUnits().filter((u) => u.type === 'scout').length + s.queues.training.filter((j) => j.player === this.me && j.unit === 'scout').length;
    if (scouts === 0 && this.p.population >= 5) this.trainAt(hearth, 'scout', 1);
    // Early guard: clubmen to clear dens and claim (Camp and Village).
    const dens = Object.entries(s.tribes).filter(([id, t]) => t.kind === 'den' && this.v.provinces[id]?.visible).length;
    const early = age < M.armyFromAge ? (dens > 0 || s.round >= paceRound(s, 14) ? M.earlyGuard : 0) : 0;
    let target = early;
    const atWar = this.atWarWith().length > 0;
    if (age >= M.armyFromAge || atWar) target = Math.floor(cmd * this.per.armyShare);
    // Before Town, march camps need a few more soldiers.
    if (age === 2 && this.has('barracks')) target = Math.max(target, M.earlyGuard + 3, Math.floor(cmd * this.per.villageArmy));
    const people = this.p.population;
    if (army >= target || used >= cmd) return;
    // Do not starve the economy: keep enough workers.
    const minWorkers = Math.max(age >= 3 ? 8 : 4, Math.ceil(this.people() * E.minWorkerShare));
    let want = Math.min(target - army, cmd - used, Math.max(0, people - minWorkers));
    if (want <= 0) return;
    for (const b of ['barracks', 'factory', 'stable', 'townHall', 'campfire'] as BuildingType[]) {
      if (want <= 0) break;
      for (const u of this.unitChoices(b)) {
        if (want <= 0) break;
        if (b === 'factory' && UNITS[u].age < age) continue;
      // Soldiers below half the target ignore the age-up savings (not the held-back essentials).
        want -= this.trainAt(b, u, want, (atWar && army < target * 0.7) || (age >= 2 && army < target * 0.5));
      }
    }
  }

  // ---------- market ----------

  market() {
    const s = this.s;
    if (!this.has('market')) return;
    if (!this.built().includes('market')) return;
    const upkeep = upkeepPreview(s, this.me).gold ?? 0;
    const goldNeed = Math.max(this.reserve.gold, upkeep * E.goldReserveRounds);
    // Buy what blocks the age-up when gold is spare.
    if (this.nextAgeReady()) {
      const cost = ageCost(s, this.me);
      for (const r of GOODS) {
        const miss = Math.ceil((cost[r] ?? 0) - this.stock[r]);
        if (miss <= 0) continue;
        const qty = Math.min(miss, E.buyMaxPerRound);
        const price = quote(s, r, qty, true, this.me);
        if (this.stock.gold - price >= (cost.gold ?? 0)) this.try({ type: 'buy', good: r, qty });
      }
    }
    // Sell surplus for gold: anything near the cap, plus metal and stone when gold runs short.
    for (const r of GOODS) {
      const cap = this.cap(r);
      const keep = Math.max(this.reserve[r], r === 'food' ? this.eaters() * 4 + 20 : 40);
      let surplus = this.stock[r] - keep;
      if (this.stock[r] < cap * E.sellAbove && this.stock.gold >= goldNeed) surplus = Math.min(surplus, 0);
      const qty = Math.floor(Math.min(surplus, E.sellMaxPerRound * (r === 'metal' ? this.per.tradeBias : 1)));
      if (qty >= 3 && s.prices[r] > (ECONOMY.market.basePrice as Record<Good, number>)[r] * 0.6) this.try({ type: 'sell', good: r, qty });
    }
  }

  // ---------- labor ----------

  labor() {
    const s = this.s;
    const season = seasonOf(s.round);
    const workers = this.p.population;
    const owned = this.owned().sort();
    const free = new Map(owned.map((id) => [id, slotsIn(s, id)]));
    const labor = zero();
    const out = zero();
    const assign = (r: Resource): number => {
      let best: string | null = null, by = 0;
      for (const id of owned) {
        if (free.get(id)! <= 0) continue;
        const y = yieldPer(s, this.p, id, r);
        if (y > by) { by = y; best = id; }
      }
      if (!best) return 0;
      free.set(best, free.get(best)! - 1);
      labor[r]++;
      out[r] += by;
      return by;
    };
    let left = workers;
    // Food first.
    const mult = season === AUTUMN ? 1 + ECONOMY.seasons.autumnFood : season === WINTER ? 1 + (this.p.landmarks.includes('granaryMound') ? -0.25 : ECONOMY.seasons.winterFood) : 1;
    const eat = this.eaters();
    const roomToGrow = this.shelterRoom() > 0 && this.p.growth && season !== WINTER;
    const births = roomToGrow ? hearths(s, this.me) * (1 + (season === SPRING ? 1 : 0)) : 0;
    const need = eat + births * ECONOMY.growth.cost + (season === WINTER ? 0 : 0);
    const preWinter = season === 1 || season === AUTUMN;
    const target = eat * (preWinter ? E.winterReserveRounds : E.foodReserveRounds) + E.foodReserveBase;
    const wantNet = Math.min((target - this.stock.food) / 3, eat * 0.5 + 3);
    // Deadlock guard: no wood and no forest means no claims; put two workers on wood first (food stock permitting).
    const forests = owned.some((id) => yieldPer(s, this.p, id, 'wood') >= 3);
    if (!forests && s.round > 8 && this.stock.wood < 20 && this.stock.food >= eat * 2) {
      for (let i = 0; i < 2 && left > 0; i++) if (assign('wood')) left--;
    }
    // Growth needs a positive food income this round (births are paid from the stock).
    while (left > 0) {
      if (out.food * mult - need >= wantNet && (!roomToGrow || out.food * mult - eat >= 1)) break;
      if (!assign('food')) break;
      left--;
    }
    // Urgent: what the held-back essentials (buildings that could not be paid this round) still miss.
    const urgent = zero();
    for (const r of RESOURCES) if (r !== 'food') urgent[r] = Math.max(0, this.held[r] - this.stock[r]);
    while (left > 0) {
      let pick: Resource | null = null, pv = 0;
      for (const r of RESOURCES) {
        if (r === 'food' || urgent[r] <= 0) continue;
        const v = urgent[r] / Math.max(1, out[r]);
        if (v > pv) { pv = v; pick = r; }
      }
      if (!pick) break;
      const y = assign(pick);
      if (!y) { urgent[pick] = 0; this.slotShort.add(pick); continue; }
      urgent[pick] -= y * 2;
      left--;
    }
    // Other resources by what is missing.
    const g = this.goals();
    const remain = zero();
    for (const r of RESOURCES) if (r !== 'food') remain[r] = Math.max(0, g[r] - this.stock[r]);
    while (left > 0) {
      let pick: Resource | null = null, pv = 0;
      for (const r of RESOURCES) {
        if (r === 'food' || remain[r] <= 0) continue;
        // Rounds needed to reach the goal at the current rate: the slowest resource gets the next worker.
        const v = remain[r] / Math.max(1, out[r]);
        if (v > pv) { pv = v; pick = r; }
      }
      if (!pick) {
        // Everything covered: the resource lowest against its goal (sellable goods count once there is a market).
        const pool: Resource[] = ['wood', 'stone', 'metal', 'gold', 'food', 'oil', 'rare'];
        const ratio = (r: Resource) => (this.stock[r] + out[r] * E.horizon) / Math.max(1, g[r] || 1) / (this.has('market') && (r === 'metal' || r === 'gold') ? 2 : 1);
        const order = pool.filter((r) => owned.some((id) => free.get(id)! > 0 && yieldPer(s, this.p, id, r) > 0)).sort((a, b) => ratio(a) - ratio(b));
        if (!order.length || !assign(order[0])) break;
        left--;
        continue;
      }
      const y = assign(pick);
      if (!y) { remain[pick] = 0; this.slotShort.add(pick); continue; }
      remain[pick] -= y * E.horizon;
      left--;
    }
    this.try({ type: 'setLabor', labor: labor as Partial<Record<Resource, number>> });
  }

  /** Key buildings the bot still wants soon (age needs, town hall, market). */
  plannedBuildings(): BuildingType[] {
    const out: BuildingType[] = [];
    const next = AGES[this.p.age];
    for (const b of next?.needs?.buildings ?? []) if (!this.has(b)) out.push(b);
    if (this.p.age >= 2 && !this.has('townHall')) out.push('townHall');
    if (this.p.age >= 2 && !this.has('market')) out.push('market');
    return out;
  }

  /** Resource goals for the next few rounds. */
  goals(): Bag {
    const s = this.s;
    const g = zero();
    const next = AGES[this.p.age];
    if (next?.cost) addTo(g, ageCost(s, this.me));
    for (const [r, v] of Object.entries(next?.needs?.stock ?? {}) as [Resource, number][]) g[r] += v;
    for (const b of this.plannedBuildings()) addTo(g, BUILDINGS[b].cost);
    const cc = claimCost(s, this.me);
    g.wood = Math.max(g.wood, E.minWood) + cc.wood! * 2;
    g.gold += (cc.gold ?? 0) * 3;
    g.stone = Math.max(g.stone, E.minStone);
    if (this.p.age >= 2) g.metal = Math.max(g.metal, 30);
    const up = upkeepPreview(s, this.me);
    g.gold += (up.gold ?? 0) * E.goldReserveRounds;
    g.oil += (up.oil ?? 0) * E.goldReserveRounds;
    if (seasonOf(s.round) !== WINTER) g.wood += Math.ceil(this.eaters() / ECONOMY.firewood.peoplePerWood) * 2;
    // Army costs from Town.
    if (this.p.age >= M.armyFromAge) {
      const u = this.bestUnit('barracks');
      if (u) addTo(g, UNITS[u].cost, 3);
    }
    for (const r of RESOURCES) g[r] = Math.min(g[r], this.cap(r));
    // Goods the bot can sell turn spare labor into gold.
    if (this.p.age >= 2) g.metal = Math.max(g.metal, 60 * this.per.tradeBias);
    return g;
  }

  // ---------- moves ----------

  /** Combat units not kept home as a garrison. */
  fieldUnits(): Unit[] {
    const g = this.garrisonIds();
    return this.combatUnits().filter((u) => !g.has(u.id));
  }

  _garrison: Set<number> | null = null;
  garrisonIds(): Set<number> {
    if (this._garrison) return this._garrison;
    const cap = this.p.capital;
    const set = new Set<number>();
    if (cap && this.p.age >= M.armyFromAge) {
      // A third of the army at most in peace (garrisonPeaceShare), more at war; the rest clears land and fights.
      const share = this.atWarWith().length ? M.garrisonWarShare : M.garrisonPeaceShare;
      const want = Math.ceil(Math.min(this.cmd() * M.garrisonShare, this.combatUnits().length * share));
      const here = this.combatUnits().filter((u) => u.at === cap).sort((a, b) => UNITS[b.type].defense - UNITS[a.type].defense || a.id - b.id);
      for (const u of here.slice(0, want)) set.add(u.id);
    }
    this._garrison = set;
    return set;
  }

  /** Land BFS distances to a target over places the bot can walk through (own, allied, empty wild land). */
  distTo(target: string): Map<string, number> {
    const cached = this._dist.get(target);
    if (cached) return cached;
    const d = new Map<string, number>([[target, 0]]);
    const q = [target];
    while (q.length) {
      const cur = q.shift()!;
      for (const n of this.map.land.get(cur) ?? []) {
        if (d.has(n)) continue;
        if (!this.walkable(n)) continue;
        d.set(n, d.get(cur)! + 1);
        q.push(n);
      }
    }
    this._dist.set(target, d);
    return d;
  }

  walkable(id: string): boolean {
    const s = this.s;
    const owner = s.provinces[id]?.owner;
    if (owner === this.me || (owner && owner !== NEUTRAL && areAllied(s, owner, this.me))) return true;
    if (owner && owner !== NEUTRAL && isAtWar(s, this.me, owner)) return true;
    if (owner === NEUTRAL && !s.tribes[id]) return !s.units.some((u) => u.at === id && u.owner !== this.me && !areAllied(s, u.owner, this.me));
    return false;
  }

  hostileTo(id: string): boolean {
    const s = this.s;
    const owner = s.provinces[id]?.owner ?? NEUTRAL;
    if (s.tribes[id]) return true;
    if (owner !== NEUTRAL && owner !== this.me && willBeAtWar(s, this.me, owner)) return true;
    return s.units.some((u) => u.at === id && u.owner !== this.me && willBeAtWar(s, this.me, u.owner));
  }

  odds(ids: number[], at: string): number {
    return battleOdds(this.s, this.me, ids, at, M.oddsSamples);
  }

  /** Strength a target needs (rough, for assigning units). */
  targetPower(at: string): number {
    const t = this.s.tribes[at];
    let n = 0;
    if (t) {
      const st = t.kind === 'den' ? WAR.tribes.den : t.kind === 'camp' ? WAR.tribes.camp : { attack: 2 + this.s.era, defense: 2 + this.s.era };
      n += t.count * ((st.attack ?? 3) + (st.defense ?? 3)) / 2;
    }
    n += this.power(this.s.units.filter((u) => u.at === at && u.owner !== this.me && willBeAtWar(this.s, this.me, u.owner)));
    return n;
  }

  objectives(): { at: string; need: number; prio: number }[] {
    const s = this.s;
    const mine = this.owned();
    const mineSet = new Set(mine);
    const out: { at: string; need: number; prio: number }[] = [];
    const seen = new Set<string>();
    const add = (at: string, prio: number) => {
      if (seen.has(at)) return;
      seen.add(at);
      out.push({ at, need: Math.max(2, this.targetPower(at) * M.tribeMargin), prio });
    };
    // Enemy provinces at war (capital first), near my land.
    for (const w of this.atWarWith()) {
      if (!isAtWar(s, this.me, w)) continue;
      const theirs = this.enemyLand(w);
      const capOpen = s.round >= capitalsOpenRound(s);
      for (const t of theirs) {
        const near = Math.min(...mine.map((m) => hopDistance(s.mapId, m, t, 'land')));
        if (near > 4) continue;
        const isCap = s.players.some((pl) => pl.capital === t);
        if (isCap && (!capOpen || this.p.age < M.capitalFromAge)) continue;
        const reg = this.def(t)?.region;
        add(t, 100 - near * 5 + (isCap ? M.capitalPrio : 0) + (reg === 'gate' || reg === 'throne' ? 15 : 0));
      }
    }
    // Tribes: dens and camps next to my land, then the Crown from the Kingdom age.
    for (const [id, t] of Object.entries(s.tribes)) {
      if (!this.visible.has(id)) continue;
      const def = this.def(id);
      if (!def || def.region === 'isle') continue;
      const adj = def.links.some((n) => mineSet.has(n));
      if (t.kind === 'den' && adj) add(id, 60);
      else if (t.kind === 'camp' && this.p.age >= 2 && (adj || def.links.some((n) => def.region === 'march' && this.def(n)?.region === 'march' && !s.tribes[n] && s.provinces[n].owner === NEUTRAL && this.def(n)!.links.some((m) => mineSet.has(m))))) add(id, 65);
      else if (t.kind === 'gate' && adj && this.p.age >= M.crownFromAge) add(id, 70);
      else if (t.kind === 'throne' && this.p.age >= M.crownFromAge) {
        const gates = mine.filter((m) => this.def(m)?.region === 'gate').length;
        if (gates >= M.throneGates) add(id, 90);
      }
    }
    out.sort((a, b) => b.prio - a.prio || this.stableTie(b.at) - this.stableTie(a.at));
    return out;
  }

  moves() {
    const s = this.s;
    const round = s.round;
    const unpaid = this.p.unpaidRounds > 0;
    const movable = (u: Unit) => u.readyRound <= round && !this.moved.has(u.id) && !(unpaid && Object.keys(UNITS[u.type].upkeep).length) && UNITS[u.type].domain === 'land';
    const garrison = this.garrisonIds();
    const field = this.combatUnits().filter((u) => movable(u) && !garrison.has(u.id));
    // Before the Town age the Chief fights with the early guard (it returns 3 rounds after a death).
    const chief = this.myUnits().find((u) => u.type === 'chief' && movable(u));
    if (chief && this.p.age < M.armyFromAge && field.length >= 2 && !this.atWarWith().length) field.push(chief);
    const toIsle = this.isleMoves(field);
    this.fieldMoves(field.filter((u) => !toIsle.has(u.id)));
    this.airMoves();
    this.claimMoves(movable);
  }

  fieldMoves(field: Unit[]) {
    if (!field.length) return;
    const objs = this.objectives();
    // Assign units to objectives by distance until each one's need is covered.
    const assigned = new Map<number, string>();
    let spare = this.power(field);
    for (const o of objs) {
      // Skip targets the free army cannot hope to beat; smaller ones come next.
      if (spare < o.need) continue;
      const d = this.distTo(o.at);
      // Neighbours of a hostile target are reachable even if the target itself is not walkable.
      const cand = field.filter((u) => !assigned.has(u.id)).map((u) => ({ u, dist: this.distFrom(d, u.at, o.at) })).filter((x) => x.dist < 12).sort((a, b) => a.dist - b.dist || a.u.id - b.u.id);
      let power = 0;
      for (const c of cand) {
        if (power >= o.need * M.objectiveMargin) break;
        assigned.set(c.u.id, o.at);
        power += this.power([c.u]);
        spare -= this.power([c.u]);
      }
    }
    // Free units wait at the front (from the Village age), ready for the next war.
    const front = this.p.age >= 2 ? this.frontProvince() : null;
    if (front) for (const u of field) if (!assigned.has(u.id) && u.at !== front && u.type !== 'chief') assigned.set(u.id, front);
    // Group by (place, objective).
    const groups = new Map<string, Unit[]>();
    for (const u of field) {
      const at = assigned.get(u.id);
      if (!at) continue;
      const k = `${u.at}>${at}`;
      (groups.get(k) ?? groups.set(k, []).get(k)!).push(u);
    }
    for (const [k, units] of groups) {
      const [from, target] = k.split('>');
      const def = this.def(from);
      if (!def) continue;
      const ids = units.map((u) => u.id);
      if (def.links.includes(target)) {
        // Attack when the odds are good (all units of mine next to the target join if they are assigned to it).
        const allNear = field.filter((u) => assigned.get(u.id) === target && this.def(u.at)?.links.includes(target) && !this.moved.has(u.id));
        const byPlace = new Map<string, number[]>();
        for (const u of allNear) (byPlace.get(u.at) ?? byPlace.set(u.at, []).get(u.at)!).push(u.id);
        const allIds = allNear.map((u) => u.id);
        if (this.hostileTo(target) && this.odds(allIds, target) < this.dif.attackOdds) continue;
        for (const [, grp] of byPlace) this.try({ type: 'move', units: grp, to: target });
        continue;
      }
      const d = this.distTo(target);
      const here = this.distFrom(d, from, target);
      const steps = def.links.filter((n) => (d.get(n) ?? Infinity) < here || (n === target)).sort((a, b) => (d.get(a) ?? 99) - (d.get(b) ?? 99) || (a < b ? -1 : 1));
      for (const n of steps) {
        if (this.hostileTo(n)) {
          if (this.odds(ids, n) < this.dif.attackOdds) continue;
        }
        if (this.try({ type: 'move', units: ids, to: n })) break;
      }
    }
  }

  distFrom(d: Map<string, number>, at: string, target: string): number {
    if (at === target) return 0;
    if (d.has(at)) return d.get(at)!;
    const def = this.def(at);
    if (!def) return Infinity;
    let best = Infinity;
    for (const n of def.links) if (d.has(n)) best = Math.min(best, d.get(n)! + 1);
    return best;
  }

  /** Scouts, the Chief and early clubmen walk to wild land and claim it. */
  claimMoves(movable: (u: Unit) => boolean) {
    const s = this.s;
    const mine = new Set(this.owned());
    const claimers = this.myUnits().filter((u) => movable(u) && UNITS[u.type].claims && (u.type === 'scout' || u.type === 'chief' || !this.garrisonIds().has(u.id)));
    const chief = claimers.find((u) => u.type === 'chief');
    // Budget: wood for claims this round.
    // Land is the base of everything (work slots), so claims only respect the age-up reserve once the bot has
    // the provinces the next age needs.
    const needProv = AGES[this.p.age]?.needs?.provinces ?? 0;
    const urgent = mine.size < needProv || this.slotShort.size > 0;
    let wood = this.stock.wood - (urgent && !this.ageLock ? 0 : this.held.wood) - (this.ageLock || (mine.size >= needProv + 2 && !urgent) ? this.reserve.wood : 0);
    let owned = mine.size;
    const taken = new Set<string>();
    // Units already standing on claimable land wait there (claim resolves after movement).
    for (const u of this.myUnits()) {
      if (s.provinces[u.at]?.owner === NEUTRAL && !s.tribes[u.at] && this.def(u.at)) taken.add(u.at);
    }
    const value = (id: string) => {
      const def = this.def(id)!;
      let v = 0;
      for (const r of RESOURCES) v = Math.max(v, (ECONOMY.yields as Record<string, Cost>)[def.terrain]?.[r] ?? 0);
      if (def.realm === this.p.realm) v += 3;
      if (def.region === 'gate') v += 4;
      if (def.region === 'march') v += 1;
      if (def.terrain === 'mountain' && def.realm === this.p.realm && this.p.age >= 2) v += 2;
      for (const r of this.slotShort) if (((ECONOMY.yields as Record<string, Cost>)[def.terrain]?.[r] ?? 0) > 0) v += 4;
      // Keep a mix of land: at least two forests and two plains, and hills for stone and metal.
      const haveT = (tt: string) => [...mine].filter((m) => this.def(m)?.terrain === tt).length;
      if (def.terrain === 'forest' && haveT('forest') < 2) v += 4;
      if (def.terrain === 'plains' && haveT('plains') < 2) v += 2;
      const hasHill = [...mine].some((m) => ['hills', 'mountain'].includes(this.def(m)?.terrain ?? ''));
      if ((def.terrain === 'hills' || def.terrain === 'mountain') && !hasHill && (this.p.age >= 2 || mine.size >= 3)) v += 3;
      if (def.terrain === 'oil' && this.p.age >= 3) v += 4;
      if (def.terrain === 'rare' && this.p.age >= 3) v += 4;
      return v;
    };
    const targets = Object.keys(s.provinces).filter((id) => {
      const def = this.def(id);
      if (!def || def.region === 'isle' || def.region === 'throne') return false;
      if (s.provinces[id].owner !== NEUTRAL || s.tribes[id] || !this.visible.has(id) || taken.has(id)) return false;
      if (s.units.some((u) => u.at === id && u.owner !== this.me)) return false;
      return def.links.some((n) => mine.has(n));
    }).sort((a, b) => value(b) - value(a) || this.stableTie(b) - this.stableTie(a));
    // Claim when land is short: the next age needs provinces, workers run out of slots, or the place is special.
    const slots = this.owned().reduce((n, id) => n + slotsIn(s, id), 0);
    const landShort = mine.size < needProv || slots - this.p.population < Math.max(3, this.p.population * 0.25) || this.p.age >= 4 || this.slotShort.size > 0;
    for (const u of claimers) {
      if (!landShort && !targets.some((t) => this.def(t)?.region === 'gate' || this.def(t)?.terrain === 'rare' || this.def(t)?.terrain === 'oil')) break;
      if (s.provinces[u.at]?.owner === NEUTRAL && !s.tribes[u.at]) {
        const c = claimCost(s, this.me).wood ?? 0;
        if (wood >= c && this.stock.gold >= (claimCost(s, this.me).gold ?? 0)) { wood -= c; owned++; continue; } // claim where it stands
      }
      // Chief stays home from the Town age or in a war.
      if (u.type === 'chief' && (this.p.age >= M.armyFromAge || this.atWarWith().length)) {
        if (this.p.capital && u.at !== this.p.capital) this.stepToward([u.id], u.at, this.p.capital);
        continue;
      }
      const cost = (ECONOMY.claims.baseWood + ECONOMY.claims.woodPerExtra * Math.max(0, owned - ECONOMY.claims.freeProvinces));
      if (wood < cost) continue;
      const d0 = new Map<string, number>();
      let best: string | null = null, bd = Infinity;
      for (const t of targets) {
        if (taken.has(t)) continue;
        const dist = hopDistance(s.mapId, u.at, t, 'land');
        const score = dist - value(t) * 0.3;
        if (score < bd) { bd = score; best = t; }
      }
      void d0;
      if (!best) continue;
      taken.add(best);
      wood -= cost;
      owned++;
      if (!this.stepToward([u.id], u.at, best, UNITS[u.type].move ?? 1)) { taken.delete(best); wood += cost; owned--; }
    }
    void chief;
  }

  /** One move toward a target through walkable land; tries a two-step move for fast units. */
  stepToward(ids: number[], from: string, target: string, moves = 1): boolean {
    const def = this.def(from);
    if (!def) return false;
    if (def.links.includes(target)) return this.try({ type: 'move', units: ids, to: target });
    const d = this.distTo(target);
    if (moves >= 2) {
      for (const [t, dist] of [...d.entries()].sort((a, b) => a[1] - b[1])) {
        if (this.visible.has(t) && hopDistance(this.s.mapId, from, t, 'land') === 2 && dist < (this.distFrom(d, from, target) - 1) && !this.hostileTo(t)) {
          if (this.try({ type: 'move', units: ids, to: t })) return true;
        }
      }
    }
    const steps = def.links.filter((n) => d.has(n) && !this.hostileTo(n)).sort((a, b) => d.get(a)! - d.get(b)! || (a < b ? -1 : 1));
    for (const n of steps) if (this.try({ type: 'move', units: ids, to: n })) return true;
    return false;
  }
}

/** Plan one round of orders for the seat that owns this view (ends with a Ready order). */
export function planFromView(view: PlayerView): Order[] {
  return new Planner(view).plan();
}

export const _test = { Planner, soldierPeople, UNIT_TYPES, isAtWar };
