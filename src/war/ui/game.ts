// The game screen: map, HUD, tabs, Ready bar and overlays. Works with any GameController (local or online).
import type { GameController } from '../controller';
import { AGES, CROWN_MAP, ECONOMY, RESOURCES } from '../data';
import crownRaw from '../../../data/war/map.json';
import { legalDestinations, projectedStock, shelterUsed, submitOrders } from '../engine';
import { NEUTRAL } from '../types';
import type { Order, PlayerView, Resource, WarState } from '../types';
import { $, esc } from './dom';
import { openRules } from './rules';
import { describeOrder, lookOf, mergeOrder } from './helpers';
import { hudHtml, landmarkNewsHtml, overHtml, passHtml, reportHtml, tickerHtml } from './hud';
import { WarMap } from './map';
import type { Highlight } from './map';
import { agePanel, armyPanel, computeOdds, diplomacyPanel, laborPanel, marketPanel, ordersPanel, provincePanel } from './panels';
import type { PanelCtx } from './panels';
import { stateFromView } from './viewstate';

type Tab = 'province' | 'army' | 'labor' | 'age' | 'diplomacy' | 'market' | 'orders';
const TABS: [Tab, string][] = [
  ['province', '🏞 Province'], ['army', '⚔️ Army'], ['labor', '👥 Workers'], ['age', '🏛 Age'], ['diplomacy', '📜 Diplomacy'], ['market', '🪙 Market'], ['orders', '📋 Orders'],
];

const TIPS_OFF_KEY = 'war-v3-tips-off';

/** Hot-seat extras the local controller has (online controllers do not need them). */
interface HotSeat {
  takeSeat?(): void;
  seatName?(): string;
}

export class GameScreen {
  private map: WarMap | null = null;
  private tab: Tab = 'labor';
  private selected: string | null = null;
  private army: { at: string; ids: number[] } | null = null;
  private v: PlayerView | null = null;
  private vs: WarState | null = null;
  private orders: Order[] = [];
  private flash: { text: string; bad: boolean } | null = null;
  private reportSeen = new Map<string, number>();
  private focusedFor = new Set<string>();
  private marketQty = 10;
  private deal: PanelCtx['dealDraft'] = { target: '', giveRes: 'wood', giveQty: 20, getRes: 'food', getQty: 20, pact: false };
  private tipsOff = false;
  private warConfirm: string | null = null;
  private ticker: ReturnType<typeof setInterval> | null = null;
  private unsub: () => void;

  constructor(private root: HTMLElement, private ctl: GameController & HotSeat, private onExit: () => void) {
    try {
      this.tipsOff = localStorage.getItem(TIPS_OFF_KEY) === '1';
    } catch {
      /* no storage */
    }
    root.innerHTML = `<div class="wg">
      <header class="hud" id="hud"></header>
      <div class="tipbar" id="tipbar" hidden></div>
      <div class="wg-main">
        <div class="mapwrap" id="mapwrap">
          <div class="mapctl"><button data-act="zoomIn" title="Zoom in">＋</button><button data-act="zoomOut" title="Zoom out">－</button><button data-act="zoomHome" title="My capital">🏠</button><button data-act="zoomAll" title="Whole map">🗺</button><button data-act="rules" title="How to play (rules)">📖</button></div>
          <div class="hint" id="maphint"></div>
        </div>
        <aside class="side">
          <nav class="tabs" id="tabs"></nav>
          <div class="panel" id="panel"></div>
          <footer class="readybar" id="readybar"></footer>
        </aside>
      </div>
      <div class="ticker" id="ticker"></div>
      <div class="overlay" id="overlay" hidden></div>
    </div>`;
    root.addEventListener('click', (e) => this.onClick(e));
    root.addEventListener('change', (e) => this.onChange(e));
    this.unsub = ctl.subscribe(() => this.render());
    this.ticker = setInterval(() => this.renderHudOnly(), 1000);
    this.render();
  }

  destroy() {
    this.unsub();
    if (this.ticker) clearInterval(this.ticker);
  }

  // ---------- rendering ----------

  private ctx(): PanelCtx {
    const v = this.v!;
    const vs = this.vs!;
    return {
      v,
      vs,
      orders: this.orders,
      stock: projectedStock(vs, v.me, this.orders),
      why: (o) => {
        const res = submitOrders(vs, v.me, [...this.orders, o]);
        return res.errors.find((e) => e.index === this.orders.length)?.error ?? null;
      },
      selected: this.selected,
      army: this.army,
      dealDraft: this.deal,
    };
  }

  private render() {
    const phase = this.ctl.phase;
    const overlay = $('#overlay', this.root)!;
    const v = this.ctl.view();
    if (phase === 'pass') {
      const seatView = v;
      const look = seatView ? lookOf(seatView, seatView.me) : { color: '#888', emblem: '?' };
      overlay.hidden = false;
      overlay.className = 'overlay solid';
      overlay.innerHTML = passHtml(this.ctl.seatName?.() ?? seatView?.self.name ?? '', look.color, look.emblem, seatView?.round ?? 1);
      this.root.querySelector('.wg')!.classList.add('hidden-behind');
      return;
    }
    this.root.querySelector('.wg')!.classList.remove('hidden-behind');
    if (!v) return;
    const newSeat = this.v?.me !== v.me || this.v?.round !== v.round;
    this.v = v;
    this.vs = stateFromView(v);
    this.orders = v.orders.filter((o) => o.type !== 'ready');
    if (newSeat) {
      this.army = null;
      this.warConfirm = null;
      this.deal.target = '';
      if (!this.selected || !this.focusedFor.has(v.me)) this.selected = v.self.capital;
    }
    if (!this.map) {
      const raw = CROWN_MAP && v.mapId === CROWN_MAP.id ? crownRaw : undefined;
      this.map = new WarMap($('#mapwrap', this.root)!, v.mapId, (id) => this.onMapPick(id), raw);
    }
    if (!this.focusedFor.has(v.me) && v.self.capital) {
      this.focusedFor.add(v.me);
      this.map.focus(v.self.capital, 2.6);
    }
    this.renderAll();

    // Overlays: resolving, report, game over.
    if (phase === 'resolving') {
      overlay.hidden = false;
      overlay.className = 'overlay';
      overlay.innerHTML = `<div class="resolving"><div class="spinner"></div><h2>Resolving round ${v.round}</h2><p>Diplomacy, economy, moves and battles, upkeep...</p></div>`;
      return;
    }
    if (phase === 'over' && v.winner) {
      overlay.hidden = false;
      overlay.className = 'overlay';
      overlay.innerHTML = overHtml(v);
      return;
    }
    if (phase === 'waiting') {
      overlay.hidden = false;
      overlay.className = 'overlay';
      const waiting = this.ctl.waitingFor().map((id) => v.players.find((p) => p.id === id)?.name ?? id);
      overlay.innerHTML = `<div class="resolving"><h2>Waiting for other players</h2><p>${waiting.length ? `Still planning: ${waiting.map(esc).join(', ')}` : 'Resolving soon.'}</p></div>`;
      return;
    }
    if (v.report && v.report.round === v.round - 1 && this.reportSeen.get(v.me) !== v.report.round) {
      overlay.hidden = false;
      overlay.className = 'overlay';
      overlay.innerHTML = `<div class="report">${reportHtml(v, v.report)}<p><button class="primary" data-act="closeReport">Plan round ${v.round}</button></p></div>`;
      return;
    }
    overlay.hidden = true;
    overlay.innerHTML = '';
  }

  private renderAll() {
    const v = this.v!;
    const c = this.ctx();
    $('#hud', this.root)!.innerHTML = hudHtml(v, this.vs!, c.stock, this.timerLeft());
    // Tips for the first rounds, then a goal line.
    const tip = $('#tipbar', this.root)!;
    const tipText = !this.tipsOff ? this.tipFor(v) : null;
    tip.hidden = !tipText;
    tip.innerHTML = tipText ? `<span>💡 ${esc(tipText)}</span><button class="small" data-act="tipsOff">Hide tips</button>` : '';
    // Map overlay.
    const highlights = new Map<string, Highlight>();
    if (this.army?.ids.length) {
      for (const to of legalDestinations(this.vs!, v.me, this.army.ids)) {
        const owner = v.provinces[to]?.owner;
        const hostile = !!v.provinces[to]?.tribe || (owner !== undefined && owner !== NEUTRAL && owner !== v.me && !v.diplomacy.alliances.some((a) => a.members.includes(owner) && a.members.includes(v.me)));
        highlights.set(to, hostile ? 'attack' : 'move');
      }
    }
    const arrows = this.orders.filter((o): o is Extract<Order, { type: 'move' }> => o.type === 'move').map((o) => {
      const u = v.units.find((x) => x.id === o.units[0]);
      const owner = v.provinces[o.to]?.owner;
      return { from: u?.at ?? o.to, to: o.to, attack: !!v.provinces[o.to]?.tribe || (!!owner && owner !== NEUTRAL && owner !== v.me) };
    });
    this.map!.update(v, { selected: this.selected, highlights, arrows, pickedAt: this.army?.at ?? null });
    $('#maphint', this.root)!.textContent = this.army ? (this.army.ids.length ? 'Click a highlighted place to move there. Red is a battle.' : 'Tick at least one unit.') : '';
    // Tabs.
    const nOrders = this.orders.length;
    $('#tabs', this.root)!.innerHTML = TABS.map(([t, label]) => `<button class="${t === this.tab ? 'on' : ''}" data-act="tab" data-t="${t}">${label}${t === 'orders' && nOrders ? ` <span class="badge-n">${nOrders}</span>` : ''}${t === 'diplomacy' && v.diplomacy.offers.some((o) => o.to === v.me) ? ' <span class="badge-n">!</span>' : ''}</button>`).join('');
    let html = '';
    if (this.tab === 'province') html = provincePanel(c);
    else if (this.tab === 'army') {
      const odds = this.army ? computeOdds(c, highlights) : new Map();
      html = armyPanel(c, odds);
    } else if (this.tab === 'labor') html = laborPanel(c);
    else if (this.tab === 'age') html = agePanel(c);
    else if (this.tab === 'diplomacy') html = diplomacyPanel(c) + this.warConfirmHtml();
    else if (this.tab === 'market') html = marketPanel(c, this.marketQty);
    else html = ordersPanel(c);
    const panel = $('#panel', this.root)!;
    const scroll = panel.scrollTop;
    panel.innerHTML = (this.flash ? `<div class="flash${this.flash.bad ? ' bad' : ''}">${esc(this.flash.text)}</div>` : '') + html;
    panel.scrollTop = scroll;
    // Ready bar.
    const waiting = this.ctl.waitingFor().filter((id) => id !== v.me);
    $('#readybar', this.root)!.innerHTML = `<div class="rb-info"><b>${nOrders}</b> order${nOrders === 1 ? '' : 's'} queued${waiting.length && this.ctl.phase === 'planning' ? `<br><small class="muted">Still planning: ${waiting.map((id) => esc(v.players.find((p) => p.id === id)?.name ?? id)).join(', ')}</small>` : ''}</div><button class="primary big" data-act="ready" ${this.ctl.phase !== 'planning' ? 'disabled' : ''}>Ready ✔</button>`;
    $('#ticker', this.root)!.innerHTML = landmarkNewsHtml(v) + tickerHtml(v);
  }

  private renderHudOnly() {
    if (!this.v || this.ctl.timerEndsAt() === null || this.ctl.phase !== 'planning') return;
    $('#hud', this.root)!.innerHTML = hudHtml(this.v, this.vs!, projectedStock(this.vs!, this.v.me, this.orders), this.timerLeft());
  }

  private timerLeft(): number | null {
    const t = this.ctl.timerEndsAt();
    return t === null ? null : Math.max(0, Math.ceil((t - Date.now()) / 1000));
  }

  private tipFor(v: PlayerView): string | null {
    if (v.tip) return v.tip;
    const ownProvinces = Object.values(v.provinces).filter((p) => p.owner === v.me).length;
    if (v.round <= 6) {
      if (v.season !== 3 && v.round < 4) return 'Winter comes on round 4: food yields halve and fires burn wood. Stock up food and wood.';
      if (ownProvinces < 3) return 'Claim nearby land: Army tab, Select, tick a unit, then click a highlighted province. More land means more work slots.';
    }
    // After the first rounds: one line with the next age goal, so a new player always knows what to aim for.
    const next = AGES[v.self.age];
    if (!next?.needs || v.round > 45 || v.queues.landmark.length) return null;
    const people = this.vs ? shelterUsed(this.vs, v.me) : v.self.population;
    const lacks: string[] = [];
    if ((next.needs.population ?? 0) > people) lacks.push(`${next.needs.population} people (you have ${people})`);
    if ((next.needs.provinces ?? 0) > ownProvinces) lacks.push(`${next.needs.provinces} provinces (you have ${ownProvinces})`);
    const have = new Set<string>(Object.values(v.provinces).filter((p) => p.owner === v.me).flatMap((p) => p.buildings ?? []));
    for (const b of next.needs.buildings ?? []) if (!have.has(b)) lacks.push(`a ${b.replace(/([A-Z])/g, ' $1').toLowerCase()}`);
    return lacks.length
      ? `Next goal, the ${next.name} age: you still need ${lacks.join(', ')}. See the Age tab.`
      : `You can start the ${next.name} age now: open the Age tab and pick a landmark.`;
  }

  private warConfirmHtml(): string {
    if (!this.warConfirm || !this.v) return '';
    const name = this.v.players.find((p) => p.id === this.warConfirm)?.name ?? '';
    return `<div class="overlay-inline"><div class="box warnbox"><b>Declare war on ${esc(name)}?</b><p>Everyone sees it in the world news. It takes effect next round. Breaking a pact makes you a Traitor.</p><button class="danger" data-act="order" data-o="${esc(JSON.stringify({ type: 'declareWar', target: this.warConfirm }))}">Declare war</button> <button data-act="warCancel">Cancel</button></div></div>`;
  }

  // ---------- orders ----------

  private queue(o: Order) {
    const next = mergeOrder(this.orders, o);
    this.send(next, o);
  }

  private send(next: Order[], focus?: Order) {
    const fb = this.ctl.submit(next);
    const err = fb.errors[fb.errors.length - 1];
    this.flash = err ? { text: `Not possible: ${err.error}`, bad: true } : focus ? { text: `Queued: ${this.describe(focus)}`, bad: false } : null;
    this.render();
  }

  private describe(o: Order) {
    return this.v ? describeOrder(this.v, o) : '';
  }

  // ---------- input ----------

  private onMapPick(id: string) {
    if (!this.v || this.ctl.phase !== 'planning') return;
    if (this.army?.ids.length) {
      const legal = legalDestinations(this.vs!, this.v.me, this.army.ids);
      if (legal.includes(id)) {
        const o: Order = { type: 'move', units: [...this.army.ids], to: id };
        this.army = null;
        this.queue(o);
        return;
      }
    }
    this.selected = id;
    this.flash = null;
    const mineHere = this.v.units.some((u) => u.at === id && u.owner === this.v!.me && u.readyRound <= this.v!.round);
    if (this.army && !mineHere) this.army = null;
    if (this.tab !== 'army' || !mineHere) this.tab = 'province';
    else this.pickArmy(id);
    this.renderAll();
  }

  private pickArmy(at: string) {
    const v = this.v!;
    const queued = new Set(this.orders.flatMap((o) => (o.type === 'move' ? o.units : [])));
    const ids = v.units.filter((u) => u.at === at && u.owner === v.me && u.readyRound <= v.round && !queued.has(u.id)).map((u) => u.id);
    this.army = { at, ids };
    this.selected = at;
    this.tab = 'army';
  }

  private onClick(e: Event) {
    const el = (e.target as Element).closest<HTMLElement>('[data-act]');
    if (!el || !this.root.contains(el)) return;
    const act = el.dataset.act!;
    const v = this.v;
    switch (act) {
      case 'takeSeat':
        this.ctl.takeSeat?.();
        return;
      case 'closeReport':
        if (v?.report) this.reportSeen.set(v.me, v.report.round);
        this.render();
        return;
      case 'newGame':
        this.destroy();
        this.onExit();
        return;
      case 'zoomIn':
        this.map?.zoom(1.4);
        return;
      case 'zoomOut':
        this.map?.zoom(1 / 1.4);
        return;
      case 'zoomAll':
        this.map?.reset();
        return;
      case 'zoomHome':
        if (v?.self.capital) this.map?.focus(v.self.capital, 2.6);
        return;
    }
    if (!v) return;
    switch (act) {
      case 'tab':
        this.tab = el.dataset.t as Tab;
        this.flash = null;
        if (this.tab !== 'army') this.army = null;
        break;
      case 'rules':
        openRules(document.body, el.dataset.s ?? (this.v && this.v.round <= 10 ? 'start' : 'goal'));
        break;
      case 'tipsOff':
        this.tipsOff = true;
        try {
          localStorage.setItem(TIPS_OFF_KEY, '1');
        } catch {
          /* ignore */
        }
        break;
      case 'order':
        this.warConfirm = null;
        this.queue(JSON.parse(el.dataset.o!) as Order);
        return;
      case 'unorder': {
        const i = Number(el.dataset.i);
        this.send(this.orders.filter((_, k) => k !== i));
        this.flash = { text: 'Order removed.', bad: false };
        this.renderAll();
        return;
      }
      case 'labor': {
        const r = el.dataset.r as Resource;
        const plan = { ...this.currentLabor() };
        plan[r] = Math.max(0, (plan[r] ?? 0) + Number(el.dataset.d));
        this.queue({ type: 'setLabor', labor: plan });
        return;
      }
      case 'laborPreset': {
        const weights = (ECONOMY.laborPresets as Record<string, Record<Resource, number>>)[el.dataset.k!];
        this.queue({ type: 'setLabor', labor: scalePreset(weights, v.self.population, v.self.age) });
        return;
      }
      case 'armyPick':
        this.pickArmy(el.dataset.at!);
        break;
      case 'armyClear':
        this.army = null;
        break;
      case 'confirmWar':
        this.warConfirm = el.dataset.t!;
        break;
      case 'warCancel':
        this.warConfirm = null;
        break;
      case 'dealWith':
        this.deal.target = el.dataset.t!;
        break;
      case 'dealClose':
        this.deal.target = '';
        break;
      case 'mqty':
        this.marketQty = Number(el.dataset.n);
        break;
      case 'ready':
        this.flash = null;
        this.ctl.ready();
        return;
      default:
        return;
    }
    this.renderAll();
  }

  private onChange(e: Event) {
    const el = e.target as HTMLInputElement;
    if (el.dataset.act === 'growth') {
      this.queue({ type: 'setGrowth', on: el.checked });
      return;
    }
    if (el.dataset.act === 'armyToggle' && this.army) {
      const id = Number(el.dataset.u);
      this.army.ids = el.checked ? [...new Set([...this.army.ids, id])] : this.army.ids.filter((x) => x !== id);
      this.renderAll();
      return;
    }
    const d = el.dataset.deal;
    if (d) {
      if (d === 'pact') this.deal.pact = el.checked;
      else if (d === 'giveQty' || d === 'getQty') this.deal[d] = Math.max(0, Math.floor(Number(el.value) || 0));
      else (this.deal as unknown as Record<string, string>)[d] = el.value;
      this.renderAll();
    }
  }

  private currentLabor(): Partial<Record<Resource, number>> {
    const o = this.orders.find((x) => x.type === 'setLabor') as Extract<Order, { type: 'setLabor' }> | undefined;
    return o?.labor ?? this.v!.self.labor;
  }
}

/** Turn preset weights into whole workers for the current population (only unlocked resources). */
export function scalePreset(weights: Record<Resource, number>, pop: number, age: number): Partial<Record<Resource, number>> {
  const open = RESOURCES.filter((r) => (ECONOMY.resourceAge as Record<string, number>)[r] <= age && (weights[r] ?? 0) > 0);
  const total = open.reduce((n, r) => n + weights[r], 0) || 1;
  const out: Partial<Record<Resource, number>> = {};
  for (const r of RESOURCES) out[r] = 0;
  let left = pop;
  const shares = open.map((r) => ({ r, exact: (weights[r] / total) * pop }));
  for (const s of shares) {
    const n = Math.floor(s.exact);
    out[s.r] = n;
    left -= n;
  }
  shares.sort((a, b) => (b.exact % 1) - (a.exact % 1));
  for (const s of shares) {
    if (left <= 0) break;
    out[s.r]! += 1;
    left--;
  }
  return out;
}

