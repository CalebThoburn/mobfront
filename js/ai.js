// ============================================================================
// Simple but goal-driven AI. Runs on the host and issues the same commands
// a human would, so it obeys every rule.
// ============================================================================
import { UNITS, BUILDINGS, RESEARCH, FACTIONS, BEACON_TIERS, R, G, OBJECTIVES, CARRY_KEYS, EYES_COST, BOAT_COST, DIMS, dimAt, OVER_C, OBJ_ORDER, FARM_UNITS } from './data.js';
import { TUNED } from './ai_tuned.js';
import { DECISIONS, DECIDE_EVERY } from './nn_policy.js';
const D_OBJ = [...new Set([...OBJ_ORDER, ...CARRY_KEYS])];

// Every strategic choice the AI makes is a number here. These are the hand-set starting values;
// ai_tuned.js holds the values found by self-play training (tools/train.mjs), and wins over these.
export const GENES = {
  econMin: [1, 30], econShare: [0, 0.8], econCap: [4, 60],     // mobs kept on the economy
  woodShare: [0.05, 0.9], creeperWood: [0.1, 0.8], crewSize: [2, 12],
  wave0: [2, 20], waveGrow: [0, 6], waveMax: [4, 40], firstWave: [30, 600], waveGap: [30, 400],
  defendDist: [3, 16], defendRange: [8, 50],
  raidMin: [3, 60], raidBias: [-60, 120], raidTarget: [0, 2.99],  // 0 weakest rival, 1 nearest, 2 strongest
  huntBelow: [0, 25], netherCrew: [1, 5], buildSlots: [1, 4],
  ironFarm: [0, 1],    // >= 0.5: build an Iron Farm in the nearest village
  shieldShare: [0, 1], // >= 0.5: zombie farms make Shield Zombies once Shields is researched
  nightRaid: [0, 1],   // >= 0.5: raids only set out by night (or in rain, or once Helmets are researched) - zombies burn in daylight
};
export const DEFAULT_GENOME = {
  zombie: { ironFarm: 1, shieldShare: 1, nightRaid: 1, econMin: 10, econShare: 0, econCap: 40, woodShare: 0.35, creeperWood: 0.3, crewSize: 8, wave0: 6, waveGrow: 2, waveMax: 18, firstWave: 150, waveGap: 120, defendDist: 8, defendRange: 25, raidMin: 14, raidBias: 40, raidTarget: 0, huntBelow: 6, netherCrew: 2, buildSlots: 2 },
  creeper: { ironFarm: 1, shieldShare: 1, nightRaid: 0, econMin: 9, econShare: 0.35, econCap: 40, woodShare: 0.35, creeperWood: 0.3, crewSize: 8, wave0: 6, waveGrow: 2, waveMax: 18, firstWave: 150, waveGap: 120, defendDist: 8, defendRange: 25, raidMin: 14, raidBias: 40, raidTarget: 0, huntBelow: 6, netherCrew: 2, buildSlots: 2 },
  ender: { ironFarm: 1, shieldShare: 1, nightRaid: 0, econMin: 6, econShare: 0, econCap: 40, woodShare: 0.35, creeperWood: 0.3, crewSize: 8, wave0: 6, waveGrow: 2, waveMax: 18, firstWave: 150, waveGap: 120, defendDist: 8, defendRange: 25, raidMin: 14, raidBias: 40, raidTarget: 0, huntBelow: 6, netherCrew: 2, buildSlots: 2 },
};

export class AI {
  // policy: optional neural policy (nn_policy.js). When given, it makes the strategic choices and this
  // class carries them out; without one, the scripted rules below decide.
  constructor(sim, pid, genome = null, policy = null) {
    this.sim = sim;
    this.pid = pid;
    this.policy = policy; this.dec = null; this.decT = -Infinity;
    const fac = sim.players[pid].faction;
    this.g = { ...DEFAULT_GENOME[fac], ...(TUNED[fac] || {}), ...(genome || {}) };
    this.t = Math.random();
    this.built = new Set();
    this.waveSize = this.g.wave0;
    this.nextWave = this.g.firstWave + Math.random() * 40;
    this.mission = null;
  }

  update(dt) {
    this.t += dt;
    if (this.t < 1) return;
    this.t = 0;
    try { this.think(); } catch (e) { console.error('AI error', e); }
  }

  cmd(c) { this.sim.command(this.pid, c); }
  // the closest thick patch of trees to home that no crew is working yet
  freeWood(home, taken) {
    const S = this.sim, hx = Math.floor(home.x), hy = Math.floor(home.y);
    let best = null, bs = -Infinity;
    for (let y = hy - 32; y <= hy + 32; y += 2) for (let x = hx - 32; x <= hx + 32; x += 2) {
      if (!S.inb(x, y) || S.map.res[S.idx(x, y)] !== R.TREE) continue;
      if (taken.some(o => Math.hypot(o.x - x, o.y - y) < 9)) continue;
      const k = S.nodesInBlast(x + 0.5, y + 0.5, R.TREE, 3);
      const sc = Math.min(k, 10) * 0.6 - Math.hypot(x - hx, y - hy) * 0.5;   // a thicker patch is worth a few tiles more walk, no more
      if (sc > bs) { bs = sc; best = { x, y }; }
    }
    return best;
  }

  think() {
    const S = this.sim, pid = this.pid, P = S.players[pid];
    if (!P.alive || S.winner !== null) return;
    const F = FACTIONS[P.faction];
    if (this.policy && S.time - this.decT >= DECIDE_EVERY) { this.dec = this.policy.decide(S, pid, this); this.decT = S.time; }
    const dec = this.dec;
    const units = [...S.units.values()].filter(u => u.owner === pid);
    const below = [...S.under.values()].filter(u => u.owner === pid);
    const blds = [...S.buildings.values()].filter(b => b.owner === pid);
    const hq = S.buildings.get(P.hqId);
    const st = S.map.starts[P.slot];
    const home = hq ? S.bcenter(hq) : { x: st.x + 0.5, y: st.y + 0.5 };
    this.home = home;
    // every unit can work or fight: keep a fixed number on the economy, the rest form the army
    this.econ ||= new Set();
    const alive = new Set([...units, ...below].map(u => u.id));
    for (const id of [...this.econ]) if (!alive.has(id)) this.econ.delete(id);
    // (creepers with a farm behind them put a good share of a big horde to work: every blast costs one)
    const g = this.g;
    let econMax = Math.min(g.econCap, Math.max(Math.round(g.econMin), Math.ceil(units.length * g.econShare)));
    this.lastEconMax = econMax;
    if (dec && dec.econ > 0) econMax = DECISIONS.econ[dec.econ];
    const want = Math.min(econMax, alive.size);
    this.crew ||= new Set();
    for (const id of [...this.crew]) if (!alive.has(id)) this.crew.delete(id);
    const inOver = u => S.dimOf(u.x, u.y) === 'over';
    for (const u of units) { if (this.econ.size >= want) break; if (!this.econ.has(u.id) && !this.crew.has(u.id) && inOver(u)) this.econ.add(u.id); }
    const workers = units.filter(u => this.econ.has(u.id) && inOver(u));
    const allWorkers = workers.length + below.length;
    const army = units.filter(u => !this.econ.has(u.id) && !this.crew.has(u.id));
    const afford = c => S.canAfford(pid, c);

    // idle workers → wood, mines, cobblestone generator
    // creepers lose a mob every blast, so they stay out of the mines until a Creeper Farm replaces them
    const noBlasting = P.faction === 'creeper' && !blds.some(b => b.done && (BUILDINGS[b.type].farm === 'creeper' || BUILDINGS[b.type].farm === 'hourglass'));
    const mines = noBlasting ? [] : blds.filter(b => b.done && BUILDINGS[b.type].mine && S.mineFace(b));
    const gens = blds.filter(b => b.done && BUILDINGS[b.type].cobblegen);
    const job = w => { const k = w.order.k === 'return' && w.lastGather ? w.lastGather.k : w.order.k; return k === 'haul' || k === 'blast' ? 'gather' : k; };
    let nWood = 0, nMine = below.length, nGen = 0;
    for (const w of workers) { const j = job(w); if (j === 'gather') nWood++; else if (j === 'mine') nMine++; else if (j === 'cobble') nGen++; }
    // creepers chop by blowing up (one mob per blast): send pairs, and only a few before the Creeper Farm
    const creeperWoodCap = noBlasting ? (allWorkers >= 2 ? 2 : 0) : Math.max(2, Math.ceil(allWorkers * g.creeperWood));
    const woodShare = !mines.length ? 1 : P.res.oak_planks + P.res.oak_log * 4 > 400 ? 0.1 : g.woodShare;
    // keep the cobblestone generator staffed (2 per generator) while cobblestone is short
    if (gens.length && nGen < 2 * gens.length && P.res.cobblestone < 300) {
      const w = workers.find(x => x.order.k === 'gather') || workers.find(x => x.order.k === 'mine');
      if (w) { this.cmd({ c: 'work', ids: [w.id], bid: gens[nGen % gens.length].id }); if (w.order.k === 'gather') nWood--; nGen++; }
    } else if (gens.length && P.res.cobblestone > 600) {
      const w = workers.find(x => x.order.k === 'cobble');
      if (w) this.cmd({ c: 'stop', ids: [w.id] });
    }
    // rebalance: move a woodcutter to a mine when wood is over its share
    if (mines.length && nWood > Math.ceil(woodShare * allWorkers) && (P.faction !== 'creeper' || nMine < 2 * mines.length)) {
      const w = workers.find(x => x.order.k === 'gather');
      if (w) { this.cmd({ c: 'work', ids: [w.id], bid: mines[(nMine++) % mines.length].id }); nWood--; }
    }
    for (const w of workers) {
      if (w.order.k !== 'idle') continue;
      if (gens.length && nGen < 2 * gens.length && P.res.cobblestone < 300) { this.cmd({ c: 'work', ids: [w.id], bid: gens[nGen % gens.length].id }); nGen++; continue; }
      const mineCap = P.faction === 'creeper' ? 2 * mines.length : Infinity;   // each creeper in a mine blasts once and is gone
      if (mines.length && nWood >= woodShare * allWorkers && nMine < mineCap) {
        // spread miners over mines, preferring the one with the shortest tunnels
        const m = mines.map(b => ({ b, d: S.mineFace(b).d })).sort((a, c) => a.d - c.d)[nMine % Math.min(mines.length, 2)].b;
        this.cmd({ c: 'work', ids: [w.id], bid: m.id }); nMine++; continue;
      }
      const n = S.findNode(Math.floor(home.x), Math.floor(home.y), R.TREE, 16) || S.findNode(Math.floor(home.x), Math.floor(home.y), R.TREE, 32);
      if (n && P.faction === 'creeper') {
        // creepers go out as crews (one blaster to about four carriers), each to its own patch of wood
        const size = Math.min(noBlasting ? 2 : Math.round(g.crewSize), creeperWoodCap - nWood);
        if (size < 2) continue;
        const crew = [w, ...workers.filter(x => x !== w && x.order.k === 'idle')].slice(0, size);
        if (crew.length < 2) continue;
        // short of cobblestone (a Redstone Workshop needs 30): blow up stone instead of a tree, if there's any near
        const stone = P.res.cobblestone < 80 && !workers.some(x => (x.order.k === 'haul' || x.order.k === 'blast') && x.order.rt === R.STONE)
          && S.findNode(Math.floor(home.x), Math.floor(home.y), R.STONE, 32);
        const taken = workers.filter(x => x.order.k === 'haul' || x.order.k === 'blast').map(x => x.order);
        const t = stone || this.freeWood(home, taken) || n;
        this.cmd({ c: 'gather', ids: crew.map(x => x.id), x: t.x, y: t.y }); nWood += crew.length;
        continue;
      }
      if (n) { this.cmd({ c: 'gather', ids: [w.id], x: n.x, y: n.y }); nWood++; }
      else if (mines.length) { this.cmd({ c: 'work', ids: [w.id], bid: mines[0].id }); nMine++; }
    }
    // when every mine's tunnels get long, dig a fresh shaft
    if (mines.length && mines.every(b => S.mineFace(b).d >= 2) && !blds.some(b => !b.done && BUILDINGS[b.type].mine) && afford(BUILDINGS.mine.cost)) this.build('mine', home, workers);

    // ---- construction
    const underConstruction = blds.filter(b => !b.done);
    // blocks only get placed by builders: re-staff any site nobody is working on
    for (const b of underConstruction) {
      if (b.decon) continue;
      const staffed = workers.some(w => w.order.k === 'build' && w.order.target === b.id);
      if (staffed) continue;
      const bd = dimAt(b.x, b.y);
      const w = workers.filter(w => w.order.k !== 'build' && this.dim(w) === bd && !S.carrying(w)).sort((p, q) => Math.hypot(p.x - b.x, p.y - b.y) - Math.hypot(q.x - b.x, q.y - b.y))[0];
      if (w) this.cmd({ c: 'assist', ids: [w.id], target: b.id });
    }
    const canStartBuilding = underConstruction.length < (S.time > 300 ? Math.round(this.g.buildSlots) : 1);
    const pickB = dec ? DECISIONS.build[dec.build] : 'auto';
    if (canStartBuilding && pickB !== 'auto' && pickB !== 'none' && pickB !== 'ironfarm') {
      // the network asked for a particular building
      const type = { mine: 'mine', roof: 'roof', wall: 'wall', farm: P.faction === 'creeper' ? (blds.some(b => b.type === 'hourglass') ? 'powderfarm' : 'hourglass') : 'mobfarm' }[pickB];
      const def = BUILDINGS[type];
      if (def && (def.faction === 'all' || def.faction === P.faction || def.also?.includes(P.faction)) && S.unlocked(pid, def) && afford(def.cost)) this.build(type, home, workers);
    } else if (canStartBuilding && pickB === 'auto') {
      const order = F.ai.build;
      for (let i = 0; i < order.length; i++) {
        if (this.built.has(i)) continue;
        const type = order[i];
        const def = BUILDINGS[type];
        if (!S.unlocked(pid, def)) continue;
        if (afford(def.cost)) { if (this.build(type, home, workers)) this.built.add(i); }
        break;
      }
    }
    // re-queue destroyed key buildings
    for (const i of [...this.built]) {
      const type = F.ai.build[i];
      const have = [...S.buildings.values()].filter(b => b.owner === pid && b.type === type).length;
      const planned = F.ai.build.slice(0, i + 1).filter((t, j) => t === type && this.built.has(j)).length;
      if (have < planned) this.built.delete(i);
    }

    // ---- research
    const labs = blds.filter(b => b.done && BUILDINGS[b.type].lab);
    for (const lab of labs) {
      if (lab.queue.length) continue;
      for (const r of F.ai.research) {
        if (P.research.has(r)) continue;
        const def = RESEARCH[r];
        if (def.req && !P.research.has(def.req)) continue;
        if (blds.some(b => b.queue.some(q => q.r && q.type === r))) continue;
        if (def.cost.ender_pearl && this.needPearls()) continue;
        if (afford(def.cost)) this.cmd({ c: 'research', bid: lab.id, type: r });
        break;
      }
    }

    // ---- farms: recruit while under the mob cap, rally new mobs forward
    for (const b of blds) {
      if (!b.done || !BUILDINGS[b.type].farm) continue;
      if (BUILDINGS[b.type].warped) {
        const want = this.needPearls() ? 'kill' : 'recruit';
        if ((b.farm?.mode || 'recruit') !== want) this.cmd({ c: 'farmmode', bid: b.id, m: want });
        continue;
      }
      const opts = FARM_UNITS[S.players[pid].faction] || [];
      if (opts.length > 1) {
        const pick = (dec && dec.farm > 0 ? dec.farm === 2 : this.g.shieldShare >= 0.5) && opts.slice(1).find(t => !UNITS[t].req || S.has(pid, UNITS[t].req));
        const want = pick || opts[0];
        if ((b.produce || opts[0]) !== want) this.cmd({ c: 'farmunit', bid: b.id, unit: want });
      }
      if (!b.rally) this.cmd({ c: 'rally', bid: b.id, x: home.x + Math.sign(OVER_C.x - home.x) * 4, y: home.y + Math.sign(OVER_C.y - home.y) * 4 });
    }

    // ---- an Iron Farm in the nearest village (creepers need Courage to even go in)
    const vill = (S.map.features.villages || []).slice().sort((a, b) => Math.hypot(a.x - home.x, a.y - home.y) - Math.hypot(b.x - home.x, b.y - home.y))[0];
    if ((dec && dec.build > 0 ? DECISIONS.build[dec.build] === 'ironfarm' : this.g.ironFarm >= 0.5) && vill && workers.length >= 4 && (P.faction !== 'creeper' || S.has(pid, 'courage')) && !blds.some(b => BUILDINGS[b.type].ironfarm) && afford(BUILDINGS.ironfarm.cost) && underConstruction.length < 2) {
      if (!this.build('ironfarm', vill, workers)) {
        // (the Void builds only near its own endermen: send one over first)
        const w = workers.find(x => x.order.k === 'gather' || x.order.k === 'idle');
        if (w && Math.hypot(w.x - vill.x, w.y - vill.y) > 5) this.cmd({ c: 'move', ids: [w.id], x: vill.x + 0.5, y: vill.y + 0.5 });
      }
    }

    // ---- villages: kill the Iron Golem once the army can take it (it guards the Iron Farm site and the cats),
    // then tame the cats there (a String each every morning; creepers need Courage to go near one)
    if (vill && (this.villT = (this.villT || 0) - 1) <= 0) {
      this.villT = 20;   // (the AI thinks once a second: about every 20 s)
      const army = units.filter(u => !this.econ.has(u.id) && !this.crew.has(u.id) && !UNITS[u.type].flying && (u.type !== 'creeper' || S.has(pid, 'courage')));
      const golem = [...S.golems.values()].find(g => Math.hypot(g.hx - vill.x, g.hy - vill.y) < 12);
      if (golem && army.length >= 8 && (P.faction !== 'creeper' || S.has(pid, 'courage'))) {
        const ids = army.filter(u => u.order.k === 'idle' || u.order.k === 'move').sort((a, b) => Math.hypot(a.x - golem.x, a.y - golem.y) - Math.hypot(b.x - golem.x, b.y - golem.y)).slice(0, 8).map(u => u.id);
        if (ids.length >= 6) this.cmd({ c: 'attack', ids, target: golem.id });
      } else if (!golem) {
        const mine = S.cats.filter(c => c.owner === pid).length;
        const cat = S.cats.filter(c => c.owner !== pid && Math.hypot(c.hx - vill.x, c.hy - vill.y) < 12)[0];
        const busy = units.some(u => u.order.k === 'tame');
        if (cat && mine < 3 && !busy) {
          const u = army.filter(u => u.order.k === 'idle' || u.order.k === 'move').sort((a, b) => Math.hypot(a.x - cat.x, a.y - cat.y) - Math.hypot(b.x - cat.x, b.y - cat.y))[0];
          if (u) this.cmd({ c: 'tame', ids: [u.id], cat: cat.id });
        }
      }
    }

    // ---- the Void: a Super Smelter once it's researched (every ore it mines needs smelting)
    if (P.faction === 'ender' && S.has(pid, 'supersmelters') && !blds.some(b => b.type === 'supersmelter') && afford(BUILDINGS.supersmelter.cost) && underConstruction.length < 2) this.build('supersmelter', home, workers);

    // ---- the Void: a Redstone Farm in the swamp (the only place one can go)
    const swamp = S.map.features.swamp;
    if (P.faction === 'ender' && swamp && workers.length >= 5 && S.has(pid, 'witchFarm') && !blds.some(b => BUILDINGS[b.type].witchfarm) && afford(BUILDINGS.redstonefarm.cost) && underConstruction.length < 2 && blds.some(b => BUILDINGS[b.type].lab)) {
      if (!this.build('redstonefarm', swamp, workers)) {
        // (the Void builds only near its own endermen: send one over first)
        const w = workers.find(x => x.order.k === 'gather' || x.order.k === 'idle');
        if (w && Math.hypot(w.x - swamp.x, w.y - swamp.y) > 4) this.cmd({ c: 'move', ids: [w.id], x: swamp.x + 0.5, y: swamp.y + 0.5 });
      }
    }

    this.expeditions(P, units, blds, home, hq, workers, afford);
    this.military(units, army, blds, home, hq);
  }

  needPearls() { const S = this.sim; return !S.gates.stronghold.active && (S.players[this.pid].res.ender_pearl || 0) < EYES_COST.ender_pearl; }

  // ---- dimension travel helpers
  dim(u) { return this.sim.dimOf(u.x, u.y); }
  portalFor(from, to) {
    const S = this.sim, pid = this.pid;
    if (from === to) return null;
    if (to === 'end' || from === 'end') {
      if (from === 'nether') return this.portalFor('nether', 'over');
      if (to === 'nether') return { gate: 'exit' };
      if (from === 'end') return { gate: 'exit' };
      const g = S.gates.stronghold;
      return g.active || S.canAfford(pid, EYES_COST) ? { gate: 'stronghold' } : null;
    }
    let best = null;
    for (const b of S.buildings.values()) {
      if (!BUILDINGS[b.type].portal || !b.done || !b.link) continue;
      if (dimAt(b.x, b.y) !== from) continue;
      if (!best || (b.owner === pid && best.owner !== pid)) best = b;
    }
    return best ? { bid: best.id } : null;
  }
  // send units toward dimension `dim`; returns those already there
  route(list, dim) {
    const here = [];
    for (const u of list) {
      const d = this.dim(u);
      if (d === dim) { here.push(u); continue; }
      if (u.order.k === 'travel') continue;
      const p = this.portalFor(d, dim);
      if (p) this.cmd({ c: 'travel', ids: [u.id], ...p });
    }
    return here;
  }

  // ---- portals, blaze rods, Eyes of Ender, the beacon
  expeditions(P, units, blds, home, hq, workers, afford) {
    const S = this.sim, pid = this.pid;
    const has = t => blds.some(b => b.type === t);
    // a Nether portal at home: 10 lava buckets and 1 water bucket (Buckets research)
    const myPortal = blds.find(b => BUILDINGS[b.type].portal && dimAt(b.x, b.y) === 'over');
    if (!myPortal && S.has(pid, 'buckets') && workers.length >= 3) {
      const filling = w => w.order.k === 'pour' || (w.order.k === 'return' && w.lastGather?.k === 'pour');
      for (const [what, need, g] of [['lava', 10, G.LAVA], ['water', 1, G.WATER]]) {
        const have = P.res[what + '_bucket'] || 0;
        const crew = workers.filter(w => filling(w) && (w.order.what || w.lastGather?.what) === what);
        if (have >= need) { if (crew.length) this.cmd({ c: 'stop', ids: crew.map(w => w.id) }); continue; }
        if (crew.length >= (what === 'lava' && workers.length >= 6 ? 2 : 1)) continue;
        const w = workers.find(w => (w.order.k === 'gather' || w.order.k === 'idle') && !S.carrying(w) && this.dim(w) === 'over');
        if (!w) continue;
        // the search is big, so remember the spot (and a miss, for a minute)
        this.spots ||= {};
        const sp = this.spots[what];
        if (!sp || (sp.miss && S.time > sp.t + 60) || (!sp.miss && S.map.ground[S.idx(sp.x, sp.y)] !== g)) {
          // lava: the nearest of the map's pools (they're far from every base), then its shore tile nearest home
          let from = home;
          if (what === 'lava') from = (S.map.features.lava || []).slice().sort((p, q) => Math.hypot(p.x - home.x, p.y - home.y) - Math.hypot(q.x - home.x, q.y - home.y))[0] || home;
          const n = S.findLava(Math.floor(from.x), Math.floor(from.y), what === 'lava' ? Math.ceil(from.r || 6) + 6 : 40, g);
          this.spots[what] = n ? { x: n.x, y: n.y } : { miss: true, t: S.time };
        }
        const n = this.spots[what];
        if (!n.miss) this.cmd({ c: 'pour', what, ids: [w.id], x: n.x, y: n.y });
      }
    }
    if (!myPortal && afford(BUILDINGS.netherportal.cost) && workers.length) this.build('netherportal', home, workers);
    const portal = this.portalFor('over', 'nether');
    // blaze-rod crew: two mobs go to the Nether, set up a storage pile and farm the spawners
    const needRods = !S.gates.stronghold.active && P.res.blaze_rod < EYES_COST.blaze_rod;
    // ...and they set up a Warped Enderman Farm for the 12 pearls the End portal needs
    const needPearls = this.needPearls();
    const myWarped = blds.find(b => BUILDINGS[b.type].warped);
    const needNether = (needRods || (needPearls && !myWarped?.done)) && (!this.dec || this.dec.nether !== 1);
    const nCrew = Math.round(this.g.netherCrew);
    if (portal && needNether && this.crew.size < nCrew) {
      const pickable = units.filter(u => !this.econ.has(u.id) && !this.crew.has(u.id) && this.dim(u) === 'over' && !S.carrying(u));
      for (const u of pickable.slice(0, nCrew - this.crew.size)) this.crew.add(u.id);
    }
    const crew = units.filter(u => this.crew.has(u.id));
    if (!needNether) {
      const back = this.route(crew, 'over');
      for (const u of back) this.crew.delete(u.id);
    } else if (crew.length) {
      const there = this.route(crew, 'nether');
      const netherStore = blds.find(b => BUILDINGS[b.type].dropoff && dimAt(b.x, b.y) === 'nether');
      if (there.length && !netherStore && !blds.some(b => !b.done && dimAt(b.x, b.y) === 'nether') && afford(BUILDINGS.storage.cost)) {
        const op = portal && S.buildings.get(portal.bid);
        const np = op && op.link && S.buildings.get(op.link);
        const c = np ? S.bcenter(np) : there[0];
        this.build('storage', c, there);
      }
      const wf = S.map.features.warped;
      if (needPearls && !myWarped && netherStore && wf && there.length && afford(BUILDINGS.warpedfarm.cost) && !this.build('warpedfarm', wf, there)) {
        // no spot in reach yet (the Void can only build near its own endermen): walk the crew over
        const idle = there.filter(u => u.order.k === 'idle' && Math.hypot(u.x - wf.x, u.y - wf.y) > 4);
        if (idle.length) this.cmd({ c: 'move', ids: idle.map(u => u.id), x: wf.x + 0.5, y: wf.y + 0.5 });
      }
      if (myWarped && !myWarped.done) { const idle = there.filter(u => u.order.k === 'idle'); if (idle.length) this.cmd({ c: 'assist', ids: idle.map(u => u.id), target: myWarped.id }); }
      for (const u of there) {
        if (u.order.k !== 'idle' || !netherStore || !needRods) continue;
        const n = S.findNode(Math.floor(u.x), Math.floor(u.y), R.BLAZE, 120);
        if (n) this.cmd({ c: 'gather', ids: [u.id], x: n.x, y: n.y });
      }
    }
    // sand for glass once the Nether Star is in reach
    const starStage = D_OBJ.includes('beacon') && S.objectives.star.stored === pid || S.objectives.star.holder && S.units.get(S.objectives.star.holder)?.owner === pid;
    if ((starStage || portal) && P.res.sand + P.res.glass < 6 && workers.length > 3 && !workers.some(w => w.order.k === 'gather' && w.order.rt === R.SAND)) {
      const n = S.findNode(Math.floor(home.x), Math.floor(home.y), R.SAND, 30);
      const w = workers.find(x => x.order.k === 'gather');
      if (n && w) this.cmd({ c: 'gather', ids: [w.id], x: n.x, y: n.y });
    }
    // build the beacon at home, then stack its pyramid (only while the Beacon is a prize)
    if (D_OBJ.includes('beacon') && S.objectives.star.stored === pid && !blds.some(b => BUILDINGS[b.type].beacon) && afford(BUILDINGS.beacon.cost) && workers.length) this.build('beacon', home, workers);
    const bc = blds.find(b => BUILDINGS[b.type].beacon && b.done);
    if (bc && (bc.tier || 0) < 4 && afford(BEACON_TIERS[bc.tier || 0])) this.cmd({ c: 'beacon', bid: bc.id });
  }

  build(type, home, workers) {
    const S = this.sim, pid = this.pid;
    const spot = this.findSpot(type, home);
    if (!spot) return false;
    const fac = S.players[pid].faction;
    let ids = [];
    {
      const sd = dimAt(spot.x, spot.y);
      let best = null, bd = Infinity;
      for (const w of workers) {
        if (w.order.k === 'build' || this.dim(w) !== sd) continue;
        const d = Math.hypot(w.x - spot.x, w.y - spot.y);
        if (d < bd) { bd = d; best = w; }
      }
      if (!best) return false;
      ids = [best.id];
      if (BUILDINGS[type].size >= 2) {
        const second = workers.find(w => w !== best && w.order.k === 'gather' && this.dim(w) === sd);
        if (second) ids.push(second.id);
      }
    }
    this.cmd({ c: 'build', ids, type, x: spot.x, y: spot.y });
    return true;
  }

  findSpot(type, home) {
    const S = this.sim;
    const s = BUILDINGS[type].size;
    if (BUILDINGS[type].roof) {
      // roofs snap to chunks: the free chunk nearest home (home's own first)
      const C = 8, hx = Math.floor(home.x / C), hy = Math.floor(home.y / C);
      let best = null, bd = Infinity;
      for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) {
        const x = (hx + dx) * C, y = (hy + dy) * C;
        if (!S.canPlace(type, this.pid, x, y)) continue;
        const d = Math.abs(dx) + Math.abs(dy);
        if (d < bd) { bd = d; best = { x, y }; }
      }
      return best;
    }
    const cx = Math.floor(home.x), cy = Math.floor(home.y);
    const towardCenter = { x: Math.sign(OVER_C.x - cx), y: Math.sign(OVER_C.y - cy) };
    let best = null, bd = Infinity;
    for (let r = 2; r <= 12; r++) {
      for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
        const x = cx + dx, y = cy + dy;
        if (!S.canPlace(type, this.pid, x, y)) continue;
        let ok = true;   // keep a free ring so paths stay open
        for (let yy = y - 1; yy <= y + s && ok; yy++) for (let xx = x - 1; xx <= x + s; xx++) {
          if (!S.inb(xx, yy)) continue;
          if (S.occ[S.idx(xx, yy)]) { ok = false; break; }
        }
        if (!ok) continue;
        const def = BUILDINGS[type];
        const fwd = dx * towardCenter.x + dy * towardCenter.y;
        const score = r + (def.farm ? -fwd * 0.6 : fwd * 0.3) + Math.random();
        if (score < bd) { bd = score; best = { x, y }; }
      }
      if (best && r >= 3) break;
    }
    return best;
  }

  military(units, army, blds, home, hq) {
    const S = this.sim, pid = this.pid;
    const enemies = [...S.units.values()].filter(u => u.owner !== pid);
    const ids = a => a.map(u => u.id);

    // carriers head home (through portals if needed); the Nether Star too
    for (const k of CARRY_KEYS) {
      const o = S.objectives[k];
      const u = o.holder && S.units.get(o.holder);
      if (!u || u.owner !== pid || !hq) continue;
      const here = this.route([u], 'over');
      if (here.length && u.order.k !== 'move') {
        const a = S.approachRect(u, hq.x, hq.y, BUILDINGS[hq.type].size) || home;
        this.cmd({ c: 'move', ids: [u.id], x: a.x, y: a.y });
      }
    }
    const carriers = new Set(CARRY_KEYS.map(k => S.objectives[k].holder).filter(Boolean));
    let free = army.filter(u => !carriers.has(u.id));

    // defend base (overworld buildings)
    let threat = null, td = Infinity;
    for (const e of enemies) {
      if (this.dim(e) !== 'over') continue;
      for (const b of blds) {
        const d = S.distToRect(e.x, e.y, b);
        if (d < this.g.defendDist && d < td && !S.hiddenFrom(e, { x: b.x, y: b.y })) { td = d; threat = e; }
      }
    }
    if (threat) {
      const defenders = free.filter(u => this.dim(u) === 'over' && Math.hypot(u.x - threat.x, u.y - threat.y) < this.g.defendRange);
      if (defenders.length) { this.cmd({ c: 'move', ids: ids(defenders), x: threat.x, y: threat.y, attack: true }); free = free.filter(u => !defenders.includes(u)); }
    }

    // someone is about to win: pile onto one of their objectives
    const winner = S.players.find(p => p.id !== pid && p.vpTimer > 0);
    if (winner && free.length && (!this.mission || this.mission.vs !== winner.id)) {
      const keys = D_OBJ.filter(k => S.holderOf(k) === winner.id);
      const k = keys[0];
      if (k === 'beacon') { const b = S.fullBeacon(); if (b) this.mission = { kind: 'raze', id: b.id, vs: winner.id }; }
      else if (k) this.mission = { kind: OBJECTIVES[k].kind, key: k, vs: winner.id };
    }

    // a rival who's nearly gone: finish them (Total Annihilation)
    const auto = !this.dec || this.dec.mission === 0;   // (the scripted missions, unless the network chose one)
    if (auto && free.length >= 3 && (!this.mission || this.mission.kind !== 'hunt')) {
      for (const p of S.players) {
        if (p.id === pid || !p.alive) continue;
        if (this.holdings(p.id).length <= this.g.huntBelow) { this.mission = { kind: 'hunt', vs: p.id }; break; }
      }
    }

    // garrison the island once held
    const isl = S.objectives.island;
    if (isl.owner === pid) {
      const near = free.filter(u => Math.hypot(u.x - isl.x, u.y - isl.y) < 4).slice(0, 2);
      free = free.filter(u => !near.includes(u));
    }

    // launch expeditions (the network's choice, or the scripted waves)
    if (!auto) this.applyMission(home, free);
    else if (!this.mission && (free.length >= this.waveSize || (S.time > this.nextWave && free.length >= 3))) {
      this.mission = this.pickTarget(home);
      if (this.mission) { this.waveSize = Math.min(this.g.waveMax, this.waveSize + this.g.waveGrow); this.nextWave = S.time + this.g.waveGap; }
    }
    if (!this.mission) {
      // idle army waits at home (bring stragglers back from other dimensions)
      this.route(free.filter(u => u.order.k === 'idle'), 'over');
      return;
    }
    const m = this.mission;
    if (this.missionDone(m) || free.length < 1) { this.mission = null; return; }
    if (m.kind === 'hunt') {
      // everything they have left, nearest first, in whatever dimension it's in
      const left = this.holdings(m.vs);
      if (!left.length || !S.players[m.vs].alive) { this.mission = null; return; }
      const c0 = free[0];
      const t = left.sort((a, b) => Math.hypot(a.x - c0.x, a.y - c0.y) - Math.hypot(b.x - c0.x, b.y - c0.y))[0];
      const here = this.route(free, S.dimOf(t.x, t.y));
      const idle = here.filter(u => u.order.k !== 'attack');
      if (idle.length) this.cmd(t.kind === 'b' ? { c: 'attack', ids: ids(idle), target: t.id } : { c: 'move', ids: ids(idle), x: t.x, y: t.y, attack: true });
      return;
    }
    if (m.kind === 'raze') {
      let b = S.buildings.get(m.id);
      // a raid moves on to the next building of the same rival while the army holds up
      if (!b && m.raid && free.length >= 3) {
        const next = this.raidBuilding(m.vs, free[0]);
        if (next) { m.id = next.id; b = next; }
      }
      if (!b) { this.mission = null; return; }
      const here = this.route(free, dimAt(b.x, b.y));
      const c = S.bcenter(b);
      const idle = here.filter(u => u.order.k !== 'attack');
      if (idle.length) this.cmd({ c: 'move', ids: ids(idle), x: c.x, y: c.y, attack: true });
      return;
    }
    const o = S.objectives[m.key];
    const od = S.dimOf(o.x, o.y);
    if (m.kind === 'point') {
      // the island: everyone gets a boat first
      const noBoat = free.filter(u => !u.boat);
      if (noBoat.length && S.canAfford(pid, BOAT_COST)) this.cmd({ c: 'boat', ids: ids(noBoat) });
      const here = this.route(free.filter(u => u.boat), od);
      const away = here.filter(u => Math.hypot(u.x - o.x, u.y - o.y) > 2 && u.order.k !== 'attack');
      if (away.length) this.cmd({ c: 'move', ids: ids(away), x: o.x, y: o.y, attack: true });
      return;
    }
    // carry objectives
    const here = this.route(free, od);
    if (!here.length) return;
    if (o.holder) {
      const h = S.units.get(o.holder);
      if (h && h.owner !== pid) this.cmd({ c: 'attack', ids: ids(here), target: h.id });
    } else if (!here.some(u => u.order.k === 'pickup')) this.cmd({ c: 'pickup', ids: ids(here), obj: m.key });
  }

  // turn the network's mission choice into a mission (kept while it stays the same choice)
  applyMission(home, free) {
    const S = this.sim, pid = this.pid, want = DECISIONS.mission[this.dec.mission];
    if (this.mission?.choice === want && !this.missionDone(this.mission)) return;
    if (this.mission?.vs !== undefined && this.mission.key && S.players[this.mission.vs]?.vpTimer > 0) return;   // (stopping a rival's egg win comes first)
    let m = null;
    if (want === 'egg') {
      const o = S.objectives.egg, od = S.dimOf(o.x, o.y);
      if (S.holderOf('egg') !== pid && !(o.holder && S.units.get(o.holder)?.owner === pid) && (od === 'over' || this.portalFor('over', od))) m = { kind: 'carry', key: 'egg' };
    } else if (want.startsWith('raid')) {
      const vs = this.raidVictim(home, { raidWeak: 0, raidNear: 1, raidStrong: 2 }[want]);
      const b = vs !== null && this.raidBuilding(vs, home);
      if (b) m = { kind: 'raze', raid: true, vs, id: b.id };
    } else if (want === 'hunt') {
      const vs = this.raidVictim(home, 0);
      if (vs !== null) m = { kind: 'hunt', vs };
    }
    if (m) m.choice = want;
    this.mission = m;
  }

  missionDone(m) {
    const S = this.sim, pid = this.pid;
    if (m.vs !== undefined && m.key && S.holderOf(m.key) !== m.vs && S.players[m.vs].vpTimer === 0) return true;
    if (m.kind === 'hunt') return !S.players[m.vs].alive;
    if (m.kind === 'raze') return m.raid ? !S.players[m.vs].alive : !S.buildings.has(m.id);
    if (m.kind === 'carry') { const o = S.objectives[m.key]; return o.used || S.holderOf(m.key) === pid || (o.holder && S.units.get(o.holder)?.owner === pid); }
    if (m.kind === 'point') return S.objectives[m.key].owner === pid;
    return true;
  }

  // every mob and building a player still has (what Total Annihilation needs gone)
  holdings(vs) {
    const S = this.sim, out = [];
    for (const b of S.buildings.values()) if (b.owner === vs) { const c = S.bcenter(b); out.push({ kind: 'b', id: b.id, x: c.x, y: c.y }); }
    for (const u of S.units.values()) if (u.owner === vs) out.push({ kind: 'u', id: u.id, x: u.x, y: u.y });
    for (const u of S.under.values()) if (u.owner === vs) { const b = S.buildings.get(u.order.bid); if (b) { const c = S.bcenter(b); out.push({ kind: 'b', id: b.id, x: c.x, y: c.y }); } }
    return out;
  }
  raidVictim(home, pick = null) {
    const S = this.sim, rivals = S.players.filter(p => p.id !== this.pid && p.alive);
    if (!rivals.length) return null;
    const size = p => this.holdings(p.id).length;
    const near = p => { const st = S.map.starts[p.slot]; return Math.hypot(st.x - home.x, st.y - home.y); };
    const k = pick ?? Math.floor(this.g.raidTarget);
    const key = k === 0 ? size : k === 1 ? near : p => -size(p);
    return rivals.sort((a, b) => key(a) - key(b))[0].id;
  }
  // the rival's overworld building nearest a point (their farms and mines before roofs and walls)
  raidBuilding(vs, from) {
    const S = this.sim;
    let best = null, bd = Infinity;
    for (const b of S.buildings.values()) {
      if (b.owner !== vs || dimAt(b.x, b.y) !== 'over') continue;
      const def = BUILDINGS[b.type], c = S.bcenter(b);
      const d = Math.hypot(c.x - from.x, c.y - from.y) + (def.roof || b.type === 'wall' ? 25 : 0) - (def.farm ? 10 : 0);
      if (d < bd) { bd = d; best = b; }
    }
    return best;
  }

  pickTarget(home) {
    const S = this.sim, pid = this.pid;
    const cands = [];
    for (const k of D_OBJ) {
      const o = S.objectives[k];
      if (o.used) continue;
      if (S.holderOf(k) === pid || (o.holder && S.units.get(o.holder)?.owner === pid)) continue;
      const od = S.dimOf(o.x, o.y);
      if (od !== 'over' && !this.portalFor('over', od)) continue;   // can't get there yet
      let score = Math.hypot(o.x - home.x, o.y - home.y) * (od === 'over' ? 1 : 0.4);
      if (k === 'star') score += S.objectives.star.stored >= 0 ? 40 : 0;
      if (OBJECTIVES[k].kind === 'carry') {
        if (o.stored >= 0) score += 25;
        else if (o.holder) score += 8;
        cands.push({ kind: 'carry', key: k, score });
      } else {
        if (!S.canAfford(pid, BOAT_COST) && !S.units.size) continue;
        if (o.owner >= 0) score += 10;
        cands.push({ kind: 'point', key: k, score });
      }
    }
    const fb = S.fullBeacon();
    if (fb && fb.owner !== pid) cands.push({ kind: 'raze', id: fb.id, score: 20 });
    // a raid on a rival's base, once the army is big enough
    const army = [...S.units.values()].filter(u => u.owner === pid && !this.econ.has(u.id) && !this.crew.has(u.id));
    const safe = this.g.nightRaid < 0.5 || S.isNight() || S.rain || S.has(pid, 'helmets');
    if (army.length >= this.g.raidMin && safe) {
      const vs = this.raidVictim(home);
      const b = vs !== null && this.raidBuilding(vs, home);
      if (b) cands.push({ kind: 'raze', raid: true, vs, id: b.id, score: this.g.raidBias + Math.hypot(b.x - home.x, b.y - home.y) * 0.5 });
    }
    const leader = S.players.find(p => p.id !== pid && p.vp >= 1);
    if (leader) for (const c of cands) if ((c.key && S.holderOf(c.key) === leader.id) || (c.kind === 'raze')) c.score -= 30;
    cands.sort((a, b) => a.score - b.score);
    return cands[0] || null;
  }
}
