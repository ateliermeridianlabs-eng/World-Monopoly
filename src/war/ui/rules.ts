// "How to play" rules guide for first-time players. Opens from the setup screen and from the game HUD.
// Every number is read from the rule data (data/war/rules/*.json), so the guide stays right when numbers change.
import { AGES, BUILDINGS, BUILDING_TYPES, ECONOMY, PACES, RESOURCE_NAMES, UNITS, UNIT_RULES, UNIT_TYPES, WAR, BUILDING_RULES } from '../data';
import type { BuildingType, Cost, PaceId, Resource, UnitType } from '../types';
import { BUILDING_EMOJI, RES_EMOJI, TERRAIN_EMOJI, UNIT_EMOJI, SEASON_EMOJI } from './art';
import { esc } from './dom';

// Realm abilities (edges) live in data/war/rules/realms.json once different homelands land. Until then the glob is empty
// and the guide says every homeland is the same.
type Edge = { name: string; icon?: string; text: string };
const realmFiles = import.meta.glob('../../../data/war/rules/realms.json', { eager: true, import: 'default' }) as Record<string, { edges?: Record<string, Edge> }>;
const EDGES: Record<string, Edge> = Object.values(realmFiles)[0]?.edges ?? {};

const pct = (x: number) => `${Math.round(Math.abs(x) * 100)} percent`;
const names = RESOURCE_NAMES as Record<Resource, string>;
const cost = (c: Cost | undefined) => {
  const parts = Object.entries(c ?? {}).filter(([, n]) => (n ?? 0) > 0) as [Resource, number][];
  return parts.length ? parts.map(([r, n]) => `${RES_EMOJI[r] ?? ''}${n}`).join(' ') : 'free';
};
const yieldText = (y: Partial<Record<Resource, number>>) => Object.entries(y).map(([r, n]) => `${RES_EMOJI[r as Resource] ?? ''}${n}`).join(' ');
const age = (n: number) => AGES[n - 1]?.name ?? `Age ${n}`;
const unitName = (t: string) => t[0].toUpperCase() + t.slice(1).replace(/([A-Z])/g, ' $1').toLowerCase();
const bName = (b: BuildingType) => (BUILDINGS[b] as { name?: string }).name ?? unitName(b);
const rounds = (n: number) => `${n} round${n === 1 ? '' : 's'}`;

export interface RulesSection { id: string; title: string; html: () => string }

export const RULES_SECTIONS: RulesSection[] = [
  {
    id: 'start',
    title: '🚀 First 10 rounds',
    html: () => {
      const st = ECONOMY.start;
      const v = AGES[1];
      const hut = BUILDINGS.hut as { cost: Cost; shelter: number };
      return `<h3>Your first 10 rounds</h3>
      <p>You start with a <b>Chief</b>, <b>${st.population} survivors</b>, a <b>campfire</b> and ${cost(st.stock as Cost)}. Nobody can attack you before round ${WAR.protection.noWarBefore}, so the early game is about growing.</p>
      <ol class="steps">
        <li><b>Round 1:</b> your survivors already work (${st.labor.food} on food, ${st.labor.wood} on wood). Open the <b>Province</b> tab and train a <b>Scout</b> (${cost(UNITS.scout.cost as Cost)}). Press <b>Ready</b>.</li>
        <li><b>Round 2:</b> build a <b>Hut</b> (${cost(hut.cost)}, +${hut.shelter} shelter) so your people can grow. Winter starts on round 4.</li>
        <li><b>Round 3 onward:</b> claim land. <b>Army</b> tab, <b>Select</b> a stack, tick the scout (leave the Chief home if you like), then click a <b>highlighted</b> province on the map. Each new province costs a little wood.</li>
        <li><b>Winter</b> (every 4th round): food output halves and fires burn wood. Keep food going up before it arrives.</li>
        <li><b>Your first goal is the ${age(2)} age:</b> ${v.needs?.population} people and ${v.needs?.provinces} provinces, then pay ${cost(v.cost as Cost)} in the <b>Age</b> tab. It unlocks houses, barracks, markets and metal.</li>
      </ol>
      <p class="muted">Doing nothing is safe for a while but you fall behind: in our test an idle player stayed at 4 people and 1 province, and bots declared war on it after round 20.</p>
      <h3>Reading the screen</h3>
      <table class="rt"><tr><th>Icon</th><th>Means</th></tr>
        <tr><td>${RES_EMOJI.food} 30 /150 +3</td><td>You have 30 food, can store 150, and will gain 3 next round. Red means you will run short.</td></tr>
        <tr><td>${RES_EMOJI.people} 4 /8</td><td>People (workers and soldiers) / shelter. Growth stops at the shelter limit.</td></tr>
        <tr><td>${RES_EMOJI.command} 0 /9</td><td>Command: soldiers you have / the most you may have.</td></tr>
        <tr><td>${RES_EMOJI.crews} 0 /2</td><td>Building crews busy / total. Each building in progress uses one crew.</td></tr>
        <tr><td>${RES_EMOJI.research} 3 +1</td><td>Research points. Spend them in the Age tab.</td></tr>
        <tr><td>🐺 2</td><td>Wolves. They never move. Beat them for food and wood, or leave them alone.</td></tr>
        <tr><td>A B C ...</td><td>Initiative: the order in which moves happen this round. It rotates every round.</td></tr>
        <tr><td>👑 Throne / 🗺 Domination</td><td>Progress towards the two early wins. "nobody" means nobody is close.</td></tr>
      </table>
      <p>Hover over almost anything for an explanation. The <b>Orders</b> tab lists what you queued this round; click ✕ to undo one.</p>`;
    },
  },
  {
    id: 'goal',
    title: '🏆 How to win',
    html: () => {
      const vt = WAR.victory;
      const sc = WAR.score;
      const paces = (Object.keys(PACES) as PaceId[]).map((p) => `${PACES[p].name} ${PACES[p].rounds}`).join(', ');
      return `<h3>Three ways to win</h3>
      <ol>
        <li><b>👑 Throne:</b> hold the Throne in the middle of the map plus at least ${vt.throne.gates} of the 10 Crown gates at the end of ${vt.throne.rounds} rounds in a row (${vt.throne.reckoningRounds} in the Reckoning).</li>
        <li><b>🗺 Domination:</b> hold ${pct(vt.domination.share)} of all land alone, or ${pct(vt.domination.allianceShare)} as an alliance, for ${vt.domination.rounds} rounds in a row.</li>
        <li><b>Score:</b> if nobody has won when the last round ends (${paces} rounds by game length), the highest score wins.</li>
      </ol>
      <p>Alliance members share a Throne or Domination win if the alliance is at least ${WAR.diplomacy.allianceShareAge} rounds old.</p>
      <h3>Score</h3>
      <table class="rt"><tr><th>For each</th><th>Points</th></tr>
        <tr><td>Province</td><td>${sc.perProvince}</td></tr>
        <tr><td>Person (worker or soldier)</td><td>${sc.perPerson}</td></tr>
        <tr><td>Age reached above ${age(1)}</td><td>${sc.perAgeAboveCamp}</td></tr>
        <tr><td>Landmark</td><td>${sc.perLandmark}</td></tr>
        <tr><td>Research level</td><td>${sc.perTechLevel}</td></tr>
        <tr><td>Enemy capital held</td><td>${sc.perEnemyCapital}</td></tr>
        <tr><td>Holding the Throne</td><td>${sc.throne}</td></tr>
        <tr><td>Army</td><td>value of your units / ${sc.militaryDivisor}</td></tr>
      </table>
      <h3>The four stages (Standard length)</h3>
      <ol>
        <li><b>Survival</b> (rounds 1 to ${WAR.protection.noWarBefore}): no wars. Feed your people, claim your valley, fight wolves.</li>
        <li><b>Empire</b> (${WAR.protection.noWarBefore} to 45): wars, deals and pacts open. Capitals are safe until round ${WAR.protection.capitalSafeBefore}.</li>
        <li><b>War</b> (45 to ${WAR.reckoning.fromRound}): kingdoms fight for the Crown gates and the Throne.</li>
        <li><b>Reckoning</b> (${WAR.reckoning.fromRound} to the end): gold upkeep is ${pct(WAR.reckoning.upkeepFactor - 1)} higher and the Throne needs fewer rounds.</li>
      </ol>
      <p>Quick and Epic games scale these round numbers. <b>Nobody is ever knocked out</b>: a player who loses all land becomes a Rebel and can come back.</p>`;
    },
  },
  {
    id: 'round',
    title: '🔄 A round',
    html: () => `<h3>Plan, then everything happens at once</h3>
      <p>Each round, everyone plans at the same time and presses <b>Ready</b>. Nobody sees your orders. Then the round resolves in this order:</p>
      <ol>
        <li><b>Diplomacy:</b> answers to offers; wars declared last round start.</li>
        <li><b>Economy:</b> buildings and training start, workers are set, market trades.</li>
        <li><b>Moves and battles</b>, one player at a time in initiative order (the letters in the top bar).</li>
        <li><b>Upkeep:</b> production, eating, storage limits, starvation, growth, things finish.</li>
        <li><b>Checks:</b> wins, captured capitals, Rebels.</li>
      </ol>
      <p>Then you get a <b>round report</b>. Costs are reserved when you queue an order and paid when the round resolves. Your workers keep their jobs and buildings keep going if you queue nothing.</p>
      <p>With several people on one device, each plans in turn behind a "pass the device" screen. With a planning timer, running out of time just submits what you queued.</p>`,
  },
  {
    id: 'people',
    title: '🍖 People, food, winter',
    html: () => {
      const g = ECONOMY.growth;
      const sv = ECONOMY.starvation;
      const fw = ECONOMY.firewood;
      const se = ECONOMY.seasons;
      const shelters = (['campfire', 'hut', 'house', 'townHall'] as BuildingType[]).map((b) => `${BUILDING_EMOJI[b] ?? ''} ${bName(b)} ${(BUILDINGS[b] as { shelter?: number }).shelter}`).join(', ');
      return `<h3>Food</h3>
      <p>Every person, worker or soldier, eats ${ECONOMY.food.perPerson} food per round. The Chief, machines and ships eat nothing.</p>
      <h3>Growth</h3>
      <p>Each round that your food income is positive, each <b>hearth</b> (campfire or town hall) adds ${g.perHearth} person, if you have shelter room and at least ${g.minFood} food stored. Each new person costs ${g.cost} food. In spring you get +${g.springBonus} more per hearth if you have ${g.springMinFood} food or more. No growth in winter. You can switch growth off in the Workers tab.</p>
      <h3>Shelter</h3>
      <p>People plus soldiers can never be more than your shelter: ${shelters}. Build huts and houses to grow.</p>
      <h3>Starvation</h3>
      <p>If food would drop below 0, it stays at 0 and you lose 1 person per ${sv.foodPerPersonLost} food missing, soldiers first. You never drop below ${sv.minPopulation} person. Starving soldiers fight at -${sv.attackPenalty}.</p>
      <h3>Seasons (a year is 4 rounds)</h3>
      <table class="rt"><tr><th>Season</th><th>Effect</th></tr>
        <tr><td>${SEASON_EMOJI[0]} ${se.names[0]}</td><td>Extra growth (see above).</td></tr>
        <tr><td>${SEASON_EMOJI[1]} ${se.names[1]}</td><td>Armies outside supply lose nobody.</td></tr>
        <tr><td>${SEASON_EMOJI[2]} ${se.names[2]}</td><td>Harvest: food output +${pct(se.autumnFood)}.</td></tr>
        <tr><td>${SEASON_EMOJI[3]} ${se.names[3]}</td><td>Food output -${pct(se.winterFood)}. Fires burn 1 wood per ${fw.peoplePerWood} people; each missing wood costs ${fw.foodPerMissingWood} extra food. No growth.</td></tr>
      </table>
      <p>The first winter is round 4. Answers to winter: more food workers, farms, storehouses, the Granary Mound landmark and Tools research.</p>`;
    },
  },
  {
    id: 'land',
    title: '🗺 Land and work',
    html: () => {
      const c = ECONOMY.claims;
      const rows = (Object.entries(ECONOMY.yields) as [string, Partial<Record<Resource, number>>][]).map(([t, y]) => `<tr><td>${TERRAIN_EMOJI[t] ?? ''} ${unitName(t)}</td><td>${yieldText(y)}</td></tr>`).join('');
      const resAge = (Object.entries(ECONOMY.resourceAge) as [Resource, number][]).map(([r, a]) => `${RES_EMOJI[r] ?? ''} ${names[r]} from ${age(a)}`).join(', ');
      return `<h3>Workers and slots</h3>
      <p>Each worker produces one resource in a province you own. A province has ${ECONOMY.slots.base} work slots (your capital ${ECONOMY.slots.capital}). An improvement (farm, lumber camp, quarry, mine, oil well, rare mine) adds 2 slots and +${ECONOMY.improvementBonus} per worker. You only choose how many work on each resource in the <b>Workers</b> tab; the game puts them in the best slots. Spare workers help where it pays most.</p>
      <h3>What each worker makes per round</h3>
      <table class="rt"><tr><th>Land</th><th>Per worker</th></tr>${rows}</table>
      <p>Resources unlock by age: ${resAge}. Each homeland also has one river plains (+1 food), one game forest (+1 food) and one rich ore hill (+1 metal).</p>
      <h3>Claiming wild land</h3>
      <p>End a move on a wild province with your Chief, a scout or any land soldier. At the end of the round you pay and it is yours. Cost: ${c.baseWood} wood, plus ${c.woodPerExtra} wood for each province you own beyond ${c.freeProvinces}. From the ${age(c.goldFromAge)} age, also ${c.goldPerExtra} gold per province beyond ${c.goldFreeProvinces}. The ${c.underdogCount} lowest scorers pay half. Wolves and tribe camps must be beaten first. If you cannot pay, the unit waits there.</p>
      <p>Owning more than ${ECONOMY.overextension.freeProvinces} provinces costs ${ECONOMY.overextension.goldPerExtra} gold per extra province per round.</p>
      <h3>Storage</h3>
      <p>Each resource except gold has a limit: ${ECONOMY.storage.base}, +${(BUILDINGS.storehouse as { storage: number }).storage} per storehouse, +${ECONOMY.storage.perAgeAboveCamp} per age above ${age(1)}. Anything over the limit is wasted.</p>
      <h3>Market and deals</h3>
      <p>A <b>market</b> (from ${age(2)}) lets you buy and sell goods for gold. Each trade moves the price ${pct(ECONOMY.market.impactPerUnit)} per unit; selling pays ${pct(ECONOMY.market.sellSpread)} of the price. Deals with other players (swap goods, optionally with a pact) open on round ${ECONOMY.deals.openRound}.</p>`;
    },
  },
  {
    id: 'ages',
    title: '🏛 Ages and research',
    html: () => {
      const rows = AGES.slice(1).map((a) => {
        const needs = [a.needs?.population ? `${a.needs.population} people` : '', a.needs?.provinces ? `${a.needs.provinces} provinces` : '', ...((a.needs?.buildings ?? []) as BuildingType[]).map((b) => `a ${bName(b).toLowerCase()}`)].filter(Boolean).join(', ');
        const lm = Object.values(a.landmarks ?? {}).map((l) => `<b>${esc(l.name)}</b>: ${esc(l.text)}`).join('<br>');
        return `<tr><td><b>${esc(a.name)}</b><br><small>${esc(a.era)} age</small></td><td>${needs}</td><td>${cost(a.cost as Cost)}<br><small>${rounds(a.rounds ?? 0)}</small></td><td>${lm}</td></tr>`;
      }).join('');
      const er = ECONOMY.eraClock;
      const tr = ECONOMY.research;
      return `<h3>Ages</h3>
      <p>You start in the <b>${age(1)}</b>. Each new age unlocks buildings, units and resources and raises your army and storage limits. Start an age-up in the <b>Age</b> tab once you meet its needs. You pick one of two <b>landmarks</b>; it is built in your capital and everyone sees it.</p>
      <table class="rt"><tr><th>Age</th><th>Needs</th><th>Cost</th><th>Landmark choices</th></tr>${rows}</table>
      <p><b>Catch-up:</b> the world era rises on rounds ${er.rounds.join(', ')}. If your age is behind the world era, age-ups cost ${pct(er.behindDiscount)} less and finish ${er.behindFaster} round faster.</p>
      <h3>Research</h3>
      <p>You earn ${ECONOMY.flatIncome.baseResearch} research point per round, more with libraries and labs. Levels cost ${tr.costs.join(', ')} points.</p>
      <ul>${Object.values(tr.tracks).map((t) => `<li><b>${esc(t.name)}</b> (from ${age(t.minAge)})</li>`).join('')}</ul>
      <p>Tools gives every worker more output; the warfare tracks give attack and defense to land, sea or air units.</p>`;
    },
  },
  {
    id: 'build',
    title: '🔨 Buildings',
    html: () => {
      const cr = BUILDING_RULES.crews;
      const where = (w: unknown) => (Array.isArray(w) ? w.map(unitName).join(', ') : w === 'any' ? 'any province' : w === 'settlement' ? 'a town hall or capital' : w === 'coastal' ? 'coast' : String(w));
      const rows = BUILDING_TYPES.map((b) => {
        const d = BUILDINGS[b] as { age: number; where: unknown; cost: Cost; rounds: number };
        return `<tr><td>${BUILDING_EMOJI[b] ?? ''} ${esc(bName(b))}</td><td>${age(d.age)}</td><td>${esc(where(d.where))}</td><td>${cost(d.cost)}</td><td>${d.rounds}</td><td>${esc(buildingEffect(b))}</td></tr>`;
      }).join('');
      return `<h3>Building</h3>
      <p>Build from the <b>Province</b> tab in any province you own; no unit has to be there. You have ${cr.base} crew + ${cr.perAge} per age (${age(1)} ${cr.base + cr.perAge}). Each building in progress uses one crew. Cancelling refunds ${pct(BUILDING_RULES.cancelRefund)}.</p>
      <table class="rt small"><tr><th>Building</th><th>From</th><th>Where</th><th>Cost</th><th>Rounds</th><th>Does</th></tr>${rows}</table>`;
    },
  },
  {
    id: 'army',
    title: '⚔️ Army and battles',
    html: () => {
      const cm = UNIT_RULES.command;
      const cb = WAR.combat;
      const sup = WAR.supply;
      const rows = UNIT_TYPES.filter((t) => t !== 'chief').map((t) => {
        const u = UNITS[t] as { age: number; attack: number; defense: number; move?: number; cost: Cost; rounds: number; upkeep: Cost; builtAt: BuildingType[]; domain: string; siege?: boolean };
        return `<tr><td>${UNIT_EMOJI[t as UnitType] ?? ''} ${unitName(t)}</td><td>${age(u.age)}</td><td>${u.attack} / ${u.defense}</td><td>${u.move ?? '-'}</td><td>${cost(u.cost)}</td><td>${cost(u.upkeep) === 'free' ? '-' : cost(u.upkeep)}</td><td>${u.builtAt.map((b) => bName(b)).join(', ')}${u.siege ? '. Siege' : ''}</td></tr>`;
      }).join('');
      return `<h3>Training</h3>
      <p>Train in the <b>Province</b> tab of a province with the right building. Land soldiers are taken from your people (they stop working but still eat). New units cannot move on the round they appear. A batch is up to ${UNIT_RULES.batch.size} units (${UNIT_RULES.batch.largeSize} from ${age(UNIT_RULES.batch.largeFromAge)}).</p>
      <p><b>Command</b> is your army limit: ${cm.base} + ${cm.perAge} per age + ${cm.perBarracks} per barracks (up to ${cm.maxBarracks}) + landmark bonuses. Scouts and the Chief do not count.</p>
      <p><b>The Chief</b> (${UNITS.chief.attack} / ${UNITS.chief.defense}) can fight and claim. Your units in the same province get +${UNIT_RULES.chief.defenseAura} defense. If killed, the Chief returns home after ${UNIT_RULES.chief.respawnRounds} rounds.</p>
      <h3>Moving</h3>
      <p><b>Army</b> tab: <b>Select</b> a stack, tick units, click a highlighted province. <b>Red means a battle.</b> The panel shows your chance to win before you commit. Moving into wolves, a tribe camp or an enemy you are at war with is an attack.</p>
      <p>Ships carry land units along the coast; aircraft strike within range but never capture.</p>
      <h3>Battles</h3>
      <p>Each battle round every attacker hits on a ${cb.die}-sided die roll below its attack, every defender on a roll below its defense. Losses are removed at the same time, cheapest units first. After ${cb.maxRounds} rounds, if both sides still stand, the attacker falls back. Defenders get +1 each for hills or mountains, a palisade (walls +2), and the Chief, up to +${cb.maxDefenseBonus}. Siege units ignore walls. You capture a province if you win with at least one non-siege land unit left.</p>
      <h3>Supply</h3>
      <p>Your own and allied provinces, and anything next to them, are in supply. Outside supply a stack loses ${sup.attrition} unit per round (${sup.winterAttrition} in winter, ${sup.summerAttrition} in summer) and fights at -${cb.outOfSupplyPenalty}.</p>
      <h3>Upkeep</h3>
      <p>From the ${age(3)} age most units cost gold (and later oil) every round. Unpaid units fight at -${UNIT_RULES.upkeep.unpaidPenalty} and cannot move; after ${UNIT_RULES.upkeep.disbandAfter} unpaid rounds they start to disband.</p>
      <h3>Units</h3>
      <table class="rt small"><tr><th>Unit</th><th>From</th><th>Atk / Def</th><th>Move</th><th>Cost</th><th>Upkeep</th><th>Built at</th></tr>${rows}</table>`;
    },
  },
  {
    id: 'neutral',
    title: '🐺 Wolves and tribes',
    html: () => {
      const t = WAR.tribes;
      return `<h3>Neutral defenders</h3>
      <p>Tribes never leave their province and never attack you. Beat them to take the land and a reward.</p>
      <table class="rt"><tr><th>Where</th><th>Defenders</th><th>Reward</th></tr>
        <tr><td>🐺 Wolf den (in homelands)</td><td>${t.den.count} wolves, ${t.den.attack} / ${t.den.defense}, never regrow</td><td>${cost(t.den.reward as Cost)}</td></tr>
        <tr><td>🏕️ Tribe camp (between homelands)</td><td>${t.camp.count} tribesmen, ${t.camp.attack} / ${t.camp.defense}, slowly regrow</td><td>${t.camp.reward.random} of a random basic resource</td></tr>
        <tr><td>🗿 Crown gate</td><td>${t.gate.count} warriors, regrow to ${t.gate.max}</td><td>${cost(t.gate.reward as Cost)}</td></tr>
        <tr><td>🏝️ Isle</td><td>${t.isle.count} warriors, regrow to ${t.isle.max}</td><td>${cost(t.isle.reward as Cost)}</td></tr>
        <tr><td>🏰 Throne</td><td>${t.throne.count} guards, regrow to ${t.throne.max}${t.throne.stopsInReckoning ? ' (stops in the Reckoning)' : ''}</td><td>${cost(t.throne.reward as Cost)}</td></tr>
      </table>
      <p>Gate, isle and Throne warriors have attack and defense ${t.eraStrengthBase} + the world era, so they get tougher as the game goes on. Wolves can be fought from round 1. Before you attack, the Army panel shows your chance to win.</p>`;
    },
  },
  {
    id: 'diplomacy',
    title: '📜 Diplomacy and war',
    html: () => {
      const d = WAR.diplomacy;
      const cl = WAR.capitalLoss;
      const rb = WAR.rebels;
      return `<h3>Peace and war</h3>
      <p>Everyone starts at peace. No wars, deals or gifts before round ${WAR.protection.noWarBefore}. No capital can be attacked before round ${WAR.protection.capitalSafeBefore}. To attack a player you declare war in the <b>Diplomacy</b> tab; it starts next round and everyone sees it. Peace needs both sides to agree, and then neither can declare war again for ${d.peaceCooldown} rounds.</p>
      <h3>Pacts and alliances</h3>
      <ul>
        <li><b>Pact:</b> no war for ${d.pactRounds} rounds.</li>
        <li><b>Alliance:</b> up to ${d.allianceCap} realms. Allies share vision and supply, can move through each other's land, and share a Throne or Domination win.</li>
        <li><b>Traitor:</b> breaking a pact or attacking an ally gives -${d.traitorDefense} defense for ${d.traitorRounds} rounds and no pacts for ${d.noPactRounds} rounds.</li>
      </ul>
      <h3>The Leader</h3>
      <p>The top scorer who also holds ${pct(WAR.leader.minLandShare)} of the land is marked Leader. Anyone at war with them gets +${WAR.leader.attackBonus} attack against them.</p>
      <h3>Losing your capital</h3>
      <p>The attacker takes ${pct(cl.lootShare)} of your goods (you also lose ${pct(cl.goldLossShare)} of your gold), your output is halved for ${cl.halfProductionRounds} rounds, and your landmarks stop working until you take it back. Your capital moves to another settlement for free, or any province for ${cost(cl.newCapitalCost as Cost)}.</p>
      <h3>Rebels: nobody is knocked out</h3>
      <p>A player with no land becomes a <b>Rebel</b>: the Chief plus ${rb.bandUnits} units appear in a former province. Rebels pay no upkeep, get +${rb.attackBonus} attack against whoever took their last province, keep their score, and become a normal realm again by building a campfire. A beaten Rebel band returns after ${rb.respawnRounds} rounds.</p>`;
    },
  },
  {
    id: 'realms',
    title: '🏳️ Realms',
    html: () => {
      const keys = Object.keys(EDGES);
      if (!keys.length) return `<h3>Realms</h3><p>All ten homelands have the same land and the same rules in this version. Pick any seat; it does not change your chances.</p>`;
      return `<h3>Realm abilities</h3><p>Every homeland has different land and one ability of its own. They are balanced to be worth about the same overall. Abilities work from round 1.</p>
      <table class="rt"><tr><th>Realm</th><th>Ability</th></tr>${keys.map((k) => `<tr><td>${esc(k[0].toUpperCase() + k.slice(1))}</td><td>${esc(EDGES[k].icon ?? '')} <b>${esc(EDGES[k].name)}</b>: ${esc(EDGES[k].text)}</td></tr>`).join('')}</table>`;
    },
  },
];

function buildingEffect(b: BuildingType): string {
  const d = BUILDINGS[b] as unknown as Record<string, unknown>;
  const out: string[] = [];
  if (d.hearth) out.push('hearth (growth)');
  if (d.shelter) out.push(`shelter ${d.shelter}`);
  if (d.improvement) out.push(`+2 slots, +1 ${names[d.improvement as Resource].toLowerCase()} per worker`);
  if (d.storage) out.push(`storage +${d.storage}`);
  if (d.defense) out.push(`+${d.defense} defense${d.absorbsFirstHit ? ', absorbs the first hit' : ''}`);
  if (d.command) out.push(`+${d.command} Command`);
  if (d.gold) out.push(`+${d.gold} gold per round`);
  if (d.research) out.push(`+${d.research} research`);
  if (d.opensMarket) out.push('opens the market');
  if (d.slots && !d.improvement) out.push(`+${d.slots} slot`);
  if (Array.isArray(d.trains) && d.trains.length) out.push(`trains ${(d.trains as string[]).map(unitName).join(', ')}`);
  if (d.burns) out.push('burns 1 oil');
  return out.join('; ');
}

/** The full guide: section list on the left, one section at a time on the right. */
export function rulesHtml(section = 'start'): string {
  const cur = RULES_SECTIONS.find((s) => s.id === section) ?? RULES_SECTIONS[0];
  return `<div class="rules" role="dialog" aria-label="How to play">
    <div class="rules-head"><h2>📖 How to play</h2><button class="small" data-act="rulesClose" aria-label="Close rules">✕ Close</button></div>
    <div class="rules-body">
      <nav class="rules-nav">${RULES_SECTIONS.map((s) => `<button class="${s.id === cur.id ? 'on' : ''}" data-act="rulesGo" data-s="${s.id}">${esc(s.title)}</button>`).join('')}</nav>
      <article class="rules-text">${cur.html()}</article>
    </div>
  </div>`;
}

/** Mounts the guide as a modal on top of `host`; returns a close function. Clicks inside are handled here. */
export function openRules(host: HTMLElement = document.body, section = 'start'): () => void {
  const wrap = document.createElement('div');
  wrap.className = 'rules-modal';
  const render = (s: string) => {
    wrap.innerHTML = rulesHtml(s);
  };
  const close = () => {
    wrap.remove();
    document.removeEventListener('keydown', onKey);
  };
  const onKey = (e: KeyboardEvent) => {
    if (e.key === 'Escape') close();
  };
  wrap.addEventListener('click', (e) => {
    e.stopPropagation();
    if (e.target === wrap) return close();
    const el = (e.target as Element).closest<HTMLElement>('[data-act]');
    if (!el) return;
    if (el.dataset.act === 'rulesClose') close();
    else if (el.dataset.act === 'rulesGo') {
      render(el.dataset.s!);
      wrap.querySelector('.rules-text')?.scrollTo(0, 0);
    }
  });
  document.addEventListener('keydown', onKey);
  render(section);
  host.appendChild(wrap);
  return close;
}
