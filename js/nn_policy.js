// ============================================================================
// The neural AI's interface to the game.
//
// The network doesn't steer single mobs. Every few seconds it makes the big
// strategic choices (DECISIONS below) and the rule-based AI in ai.js carries
// them out, exactly as it carries out its own scripted choices. That keeps the
// problem small enough to learn: ~150 decisions per game instead of thousands
// of mouse clicks.
//
// observe() turns the game into a fixed list of numbers the network reads.
// ============================================================================
import { UNITS, BUILDINGS, RESEARCH, FACTIONS, dimAt } from './data.js';
import { Net, choose } from './nn.js';

// What the network decides, and the options for each
// Option 0 of every decision is 'auto': do what the tuned rule-based AI would do. So a network that always
// answers 'auto' plays exactly like the scripts, and training only has to learn when to do otherwise.
export const DECISIONS = {
  // what the army does: hold at home, go for the egg, raid the weakest / nearest / strongest rival,
  // hunt down the weakest rival (annihilation)
  mission: ['auto', 'hold', 'egg', 'raidWeak', 'raidNear', 'raidStrong', 'hunt'],
  // how many mobs work the economy (the rest are the army)
  econ: ['auto', 2, 4, 6, 9, 12, 16, 24, 32, 48],
  // what to build next: the faction's usual build order, a specific building, or nothing for now
  build: ['auto', 'none', 'mine', 'farm', 'roof', 'ironfarm', 'wall'],
  // what farms make: the base mob, or the faction's special one (Shield Zombies)
  farm: ['auto', 'base', 'special'],
  // keep a crew in the Nether (blaze rods, the warped farm)?
  nether: ['auto', 'off'],
};
export const HEADS = Object.fromEntries(Object.entries(DECISIONS).map(([k, v]) => [k, v.length]));
export const DECIDE_EVERY = 5;   // seconds between decisions

const FACS = ['zombie', 'creeper', 'ender'];
const UNIT_TYPES = Object.keys(UNITS);
const BLD_TYPES = Object.keys(BUILDINGS);
const RES_KEYS = Object.keys(RESEARCH);
const ITEMS = ['oak_log', 'oak_planks', 'cobblestone', 'stone', 'iron_ingot', 'gold_ingot', 'diamond', 'redstone', 'coal', 'gunpowder', 'rotten_flesh',
  'ender_pearl', 'blaze_rod', 'sand', 'glass', 'obsidian', 'lava_bucket', 'water_bucket', 'wheat'];
const lg = v => Math.log1p(Math.max(0, v || 0)) / 8;

// The game as numbers, from player pid's point of view (rivals in seat order after it)
export function observe(S, pid, ai) {
  const P = S.players[pid], f = [];
  const push = (...v) => { for (const x of v) f.push(Number.isFinite(x) ? Math.max(-3, Math.min(3, x)) : 0); };   // (clamped: big numbers would swamp the net)
  const day = (S.time % 240) / 240;
  push(Math.min(1, S.time / 2400), Math.sin(day * 2 * Math.PI), Math.cos(day * 2 * Math.PI), S.isNight() ? 1 : 0, S.rain ? 1 : 0);
  push(...FACS.map(x => P.faction === x ? 1 : 0));
  // my mobs by type and where they are
  const mine = [...S.units.values()].filter(u => u.owner === pid), under = [...S.under.values()].filter(u => u.owner === pid);
  push(Math.log1p(mine.length) / 4, Math.log1p(under.length) / 3, ...UNIT_TYPES.map(t => Math.log1p(mine.filter(u => u.type === t).length) / 4));
  push(...['nether', 'end'].map(d => mine.filter(u => S.dimOf(u.x, u.y) === d).length / 10));
  push(ai ? ai.econ?.size / 30 || 0 : 0, ai ? ai.crew?.size / 5 || 0 : 0);
  // my buildings and research
  const blds = [...S.buildings.values()].filter(b => b.owner === pid);
  push(...BLD_TYPES.map(t => Math.log1p(blds.filter(b => b.type === t && b.done).length) / 2));
  push(blds.filter(b => !b.done).length / 3, S.buildings.has(P.hqId) ? 1 : 0);
  push(...RES_KEYS.map(r => P.research.has(r) ? 1 : 0));
  push(...ITEMS.map(k => lg(P.res[k])));
  // the egg and the End
  const egg = S.objectives.egg, eh = S.holderOf('egg');
  push(eh === pid ? 1 : 0, eh >= 0 && eh !== pid ? 1 : 0, egg.holder && eh === pid ? 1 : 0, S.gates.stronghold.active ? 1 : 0, (P.vpTimer || 0) / 30);
  // danger at home: enemies near my buildings
  let near = 0;
  for (const u of S.units.values()) if (u.owner !== pid && blds.some(b => S.distToRect(u.x, u.y, b) < 10)) near++;
  push(near / 20);
  // each rival, in seat order after me
  const st = S.map.starts[P.slot];
  for (let k = 1; k < 3; k++) {
    const R = S.players[(pid + k) % S.players.length];
    if (!R || R.id === pid) { push(0, 0, 0, 0, 0, 0, 0, 0, 0); continue; }
    const ru = [...S.units.values()].filter(u => u.owner === R.id), rb = [...S.buildings.values()].filter(b => b.owner === R.id);
    const rs = S.map.starts[R.slot];
    push(R.alive ? 1 : 0, ...FACS.map(x => R.faction === x ? 1 : 0), ru.length / 50, rb.length / 20, Math.hypot(rs.x - st.x, rs.y - st.y) / 90, eh === R.id ? 1 : 0, (R.vpTimer || 0) / 30);
  }
  // my current mission (a little memory of what I'm doing)
  const m = ai?.mission;
  push(!m ? 1 : 0, m?.kind === 'carry' ? 1 : 0, m?.kind === 'raze' ? 1 : 0, m?.kind === 'hunt' ? 1 : 0);
  return Float32Array.from(f);
}
export const OBS_SIZE = (() => {
  // computed once from the lists above (kept in step with observe())
  return 5 + 3 + 2 + UNIT_TYPES.length + 2 + 2 + BLD_TYPES.length + 2 + RES_KEYS.length + ITEMS.length + 5 + 1 + 2 * 9 + 4;
})();

// The label the network copies in imitation training: the rule-based AI's own choice, which is 'auto'
// (option 0) for every decision. Imitation so gives a network that starts out as strong as the scripts.
export function teacherChoice() {
  return Object.fromEntries(Object.keys(DECISIONS).map(k => [k, 0]));
}

// A trained network as a policy the AI can ask. sample: explore (training) or play its best (the game)
export class NeuralPolicy {
  constructor(net, sample = false) { this.net = net; this.sample = sample; this.log = null; }
  static fromJSON(j, sample = false) { return new NeuralPolicy(Net.fromJSON(j), sample); }
  decide(S, pid, ai) {
    const obs = observe(S, pid, ai);
    const out = this.net.forward(obs);
    const choice = {}, logp = {};
    for (const k of Object.keys(DECISIONS)) { const i = choose(out.probs[k], this.sample); choice[k] = i; logp[k] = Math.log(out.probs[k][i] + 1e-8); }
    // (training records every decision with what it saw, so rewards can be traced back to it)
    if (this.log) this.log.push({ obs: Array.from(obs), choice, logp, value: out.value, t: S.time });
    return choice;
  }
}
