// ============================================================================
// Authoritative game simulation. Runs only on the host; clients receive
// snapshots. AI players issue commands through the same command() API.
// ============================================================================
import * as D from './data.js';
import { generateMap, villageMask } from './map.js';

const { UNITS, BUILDINGS, RESEARCH, FACTIONS, OBJECTIVES, G } = D;

// ---------------------------------------------------------------------------
// Binary heap for A*
// ---------------------------------------------------------------------------
const ORDER_CMDS = new Set(['move', 'attack', 'gather', 'work', 'build', 'assist', 'pickup', 'travel', 'deconstruct', 'stop', 'pour', 'plant', 'haul']);
class Heap {
  constructor() { this.a = []; this.p = []; }
  push(v, pri) {
    const a = this.a, p = this.p; a.push(v); p.push(pri);
    let i = a.length - 1;
    while (i > 0) {
      const j = (i - 1) >> 1;
      if (p[j] <= p[i]) break;
      [a[i], a[j]] = [a[j], a[i]]; [p[i], p[j]] = [p[j], p[i]]; i = j;
    }
  }
  pop() {
    const a = this.a, p = this.p;
    const top = a[0];
    const lv = a.pop(), lp = p.pop();
    if (a.length) {
      a[0] = lv; p[0] = lp;
      let i = 0;
      for (;;) {
        const l = i * 2 + 1, r = l + 1; let m = i;
        if (l < a.length && p[l] < p[m]) m = l;
        if (r < a.length && p[r] < p[m]) m = r;
        if (m === i) break;
        [a[i], a[m]] = [a[m], a[i]]; [p[i], p[m]] = [p[m], p[i]]; i = m;
      }
    }
    return top;
  }
  get size() { return this.a.length; }
}

const dist = (ax, ay, bx, by) => Math.hypot(ax - bx, ay - by);
const PLAYER_COLORS = { zombie: '#3a9be0', creeper: '#56c93d', ender: '#b04ae0' };

function pickWeighted(w) {
  let tot = 0;
  for (const k in w) tot += w[k];
  let r = Math.random() * tot;
  for (const k in w) { r -= w[k]; if (r < 0) return k; }
  return Object.keys(w)[0];
}

export class Sim {
  /**
   * @param {{seed:number, players:{name:string, faction:string, isAI:boolean}[]}} opts
   */
  constructor(opts) {
    this.seed = opts.seed;
    this.map = generateMap(opts.seed);
    const N = this.N = this.map.w;
    this.occ = new Int32Array(N * N);
    this.units = new Map();
    this.under = new Map();      // workers down in the mines (not on the surface)
    this.buildings = new Map();
    this.nextId = 1;
    this.tick = 0;
    this.time = 0;
    this.rain = false;
    this.rainTimer = 150 + Math.random() * 40;
    this.fx = [];
    this.events = [];
    this.mapChanges = [];
    this.chunkChanges = new Set();
    this.winner = null;
    this.pathBudget = 0;
    this.roofAt = new Int32Array(this.N * this.N);   // tile -> Roof building id over it (0: open sky)
    this.plots = new Map();      // Plant orders: id -> { kind, tiles: Set of tile indexes still to plant, claim: Map tile -> unit }
    this.growing = new Map();    // tile -> time it's grown (saplings, crops)
    this.piles = new Map();      // items a creeper blast left on the ground: id -> { x, y, items, n }
    this.shells = [];            // TNT in flight
    // villageAt marks village ground: creepers without Courage won't set foot on it, and Iron Farms go there
    this.villageAt = villageMask(this.map.features, this.N);
    // village cats: real mobs again. Creepers without Courage run from them (a wide berth), and any mob
    // can tame one (creepers only with Courage): a tamed cat stays in its village and brings its owner
    // one String every morning. Each village also has one Iron Golem that attacks any mob in it.
    this.cats = [];
    this.golems = new Map();
    this.day = 0;
    for (const v of this.map.features.villages || []) {
      for (let k = 0; k < D.CATS_PER_VILLAGE; k++) {
        const w = this.nearestWalkable(v.x + (Math.random() - 0.5) * 8, v.y + (Math.random() - 0.5) * 8, 4);
        if (w) this.cats.push({ id: this.nextId++, x: w.x + 0.5, y: w.y + 0.5, hx: v.x + 0.5, hy: v.y + 0.5, tx: w.x + 0.5, ty: w.y + 0.5, face: 0, wait: Math.random() * 4, owner: -1 });
      }
      const w = this.nearestWalkable(v.x, v.y, 5);
      if (w) {
        const g = { kind: 'g', id: this.nextId++, type: 'iron_golem', owner: -1, x: w.x + 0.5, y: w.y + 0.5, hx: w.x + 0.5, hy: w.y + 0.5,
          tx: w.x + 0.5, ty: w.y + 0.5, hp: D.GOLEM.hp, maxHp: D.GOLEM.hp, face: 0, cd: 0, wait: 0, target: 0, attacking: 0, path: [] };
        this.golems.set(g.id, g);
      }
    }

    this.players = opts.players.map((p, i) => ({
      id: i, name: p.name, faction: p.faction, isAI: !!p.isAI,
      color: PLAYER_COLORS[p.faction],
      res: Object.assign(Object.fromEntries(D.ITEM_ORDER.map(k => [k, 0])), D.START_ITEMS, { [FACTIONS[p.faction].special.item]: D.START_SPECIAL }),
      fuel: 0, special: FACTIONS[p.faction].special.item,
      research: new Set([D.RESEARCH_ROOT]), supply: 0, cap: 0, alive: true,
      abilityCd: {}, rush: 0, vpTimer: 0, hqId: 0, slot: i,
    }));

    // starting mobs; only the Zombies start with a base: their dungeon spawner farm
    for (const p of this.players) {
      const s = this.map.starts[p.slot];
      const f = FACTIONS[p.faction];
      f.startUnits.forEach((t, k) => {
        const a = k / f.startUnits.length * Math.PI * 2;
        this.spawnUnit(this.babyRoll(t, p.id, false), p.id, s.x + 0.5 + Math.cos(a) * 2.2, s.y + 0.5 + Math.sin(a) * 2.2);   // (exactly one starting Leader)
      });
      for (const type of f.startBuildings || []) {
        const C = D.OVER_C, dx = Math.sign(s.x - C.x) || 1, dy = Math.sign(s.y - C.y) || 1;
        for (const [ox, oy] of [[dx * 3, dy * 3], [dx * 3, 0], [0, dy * 3], [-dx * 3, dy * 3], [dx * 3, -dy * 3]]) {
          if (this.canPlaceRaw(type, s.x + ox, s.y + oy)) { this.placeBuilding(type, p.id, s.x + ox, s.y + oy, true); break; }
        }
      }
      // Zombies burn in daylight, so they start under a plank roof over their spawn and their spawner
      if (f.startRoof) {
        let x0 = s.x - 4, y0 = s.y - 4, x1 = s.x + 4, y1 = s.y + 4;
        for (const b of this.buildings.values()) if (b.owner === p.id) { const z = BUILDINGS[b.type].size; x0 = Math.min(x0, b.x - 1); y0 = Math.min(y0, b.y - 1); x1 = Math.max(x1, b.x + z); y1 = Math.max(y1, b.y + z); }
        for (let m = 0; m <= 3; m++) {
          const x = x0 + m, y = y0 + m, w = x1 - x0 + 1 - 2 * m, h = y1 - y0 + 1 - 2 * m;
          if (this.canPlace('roof', p.id, x, y, w, h)) { this.placeBuilding('roof', p.id, x, y, true, w, h); break; }
        }
      }
    }

    // objectives
    const F = this.map.features;
    this.objectives = {
      egg: { x: F.egg.x + 0.5, y: F.egg.y + 0.5, holder: 0, stored: -1 },
      disc: { x: F.disc.x + 0.5, y: F.disc.y + 0.5, holder: 0, stored: -1 },
      sheep: { x: F.sheep.x + 0.5, y: F.sheep.y + 0.5, holder: 0, stored: -1, wx: F.sheep.x + 0.5, wy: F.sheep.y + 0.5, wt: 0 },
      star: { x: F.star.x + 0.5, y: F.star.y + 0.5, holder: 0, stored: -1, used: 0 },
      island: { x: F.island.x + 0.5, y: F.island.y + 0.5, owner: -1, prog: 0, capturer: -1, cap: 0, contested: false },
    };
    // world portals: the stronghold's End portal (lit with 12 Eyes of Ender) and the End's exit portal
    this.gates = {
      stronghold: { x: F.stronghold.x, y: F.stronghold.y, active: false, to: 'end' },
      exit: { x: F.endExit.x, y: F.endExit.y, active: true, to: 'over' },
    };
    this.recalcSupply();
  }

  // -------------------------------------------------------------------------
  // Helpers
  // -------------------------------------------------------------------------
  idx(x, y) { return y * this.N + x; }
  inb(x, y) { return x >= 0 && y >= 0 && x < this.N && y < this.N; }
  walkable(x, y) {
    if (!this.inb(x, y)) return false;
    const i = this.idx(x, y), m = this.map;
    const g = m.ground[i];
    if (g === G.LAVA || g === G.VOID) return false;
    if (g === G.WATER && !this._boat) return false;
    if (D.resBlocks(m.res[i]) || m.block[i] || this.occ[i]) return false;
    if (this._avoidUnits && this._standing && this._standing.has(i)) return false;
    if (this._shy && this.villageAt[i]) return false;
    return true;
  }
  dimOf(x, y) { return D.dimAt(Math.floor(x), Math.floor(y)); }
  event(text, pid = -1, priv = false) { this.events.push({ t: text, p: pid, v: priv ? 1 : 0 }); }
  entity(id) { return this.units.get(id) || this.buildings.get(id) || this.golems.get(id); }
  nearestWalkableRaw(x, y, r) { return this.nearestWalkable(x, y, r); }
  isNight() { return (this.time % D.DAY_LENGTH) >= D.NIGHT_START; }
  has(pid, research) { return this.players[pid].research.has(research); }
  fac(pid) { return this.players[pid].faction; }
  canAfford(pid, cost) {
    const r = this.players[pid].res;
    for (const k in cost) if ((r[k] || 0) < cost[k]) return false;
    return true;
  }
  pay(pid, cost, mult = 1) {
    const r = this.players[pid].res;
    for (const k in cost) r[k] -= Math.floor(cost[k] * mult);
  }
  refund(pid, cost, mult = 1) {
    const r = this.players[pid].res;
    for (const k in cost) r[k] += Math.floor(cost[k] * mult);
  }
  unitHpMult(pid) { return 1 + (this.has(pid, 'ironArmor') ? 0.25 : 0) + (this.has(pid, 'diamondArmor') ? 0.25 : 0); }
  // a creeper without Courage won't go into a village (unless it's somehow already in one: then it may walk out)
  catShy(u) { return !!u && u.type === 'creeper' && !this.has(u.owner, 'courage') && !this.villageAt[this.idx(Math.floor(u.x), Math.floor(u.y))]; }
  isHusk(u) { return (u.type === 'zombie' || u.type === 'baby') && this.has(u.owner, 'husks'); }
  // a finished Roof over this spot (anyone's: a roof is a roof)
  underRoof(x, y) {
    const tx = Math.floor(x), ty = Math.floor(y);
    if (!this.inb(tx, ty)) return false;
    const b = this.buildings.get(this.roofAt[this.idx(tx, ty)]);
    return !!(b && b.done);
  }
  // A roof is any rectangle you drag out (2x2 up to 32x32) in the Overworld, not over another roof
  canPlaceRoof(tx, ty, w = 8, h = 8) {
    const def = BUILDINGS.roof;
    if (w < def.minSize || h < def.minSize || w > def.maxSize || h > def.maxSize) return false;
    let land = 0;
    for (let y = ty; y < ty + h; y++) for (let x = tx; x < tx + w; x++) {
      if (!this.inb(x, y) || D.dimAt(x, y) !== 'over') return false;
      const i = this.idx(x, y);
      if (this.roofAt[i]) return false;
      const g = this.map.ground[i];
      if (g !== G.WATER && g !== G.LAVA && g !== G.VOID) land++;
    }
    return land * 2 >= w * h;
  }
  bw(b) { return b.w || BUILDINGS[b.type].size; }
  bh(b) { return b.h || BUILDINGS[b.type].size; }
  bldHpMult(pid) { return this.has(pid, 'obsidian') ? 1.4 : 1; }
  unlocked(pid, def) { return !def.req || this.has(pid, def.req); }
  distToRect(px, py, b) {
    const dx = Math.max(b.x - px, 0, px - (b.x + this.bw(b)));
    const dy = Math.max(b.y - py, 0, py - (b.y + this.bh(b)));
    return Math.hypot(dx, dy);
  }
  distTo(u, e) {
    if (e.kind === 'b') return this.distToRect(u.x, u.y, e);
    return dist(u.x, u.y, e.x, e.y);
  }
  bcenter(b) { return { x: b.x + this.bw(b) / 2, y: b.y + this.bh(b) / 2 }; }

  // -------------------------------------------------------------------------
  // Pathfinding (8-directional A*, falls back to nearest reachable tile)
  // -------------------------------------------------------------------------
  findPath(sx, sy, tx, ty, maxIter = 6000, smooth = true) {
    const N = this.N;
    sx = Math.max(0, Math.min(N - 1, sx)); sy = Math.max(0, Math.min(N - 1, sy));
    tx = Math.max(0, Math.min(N - 1, tx)); ty = Math.max(0, Math.min(N - 1, ty));
    if (sx === tx && sy === ty) return [];
    // reusable buffers: a generation stamp marks which entries belong to this search
    const pf = this._pf ||= { g: new Float32Array(N * N), came: new Int32Array(N * N), seen: new Uint32Array(N * N), closed: new Uint32Array(N * N), gen: 0 };
    const gen = ++pf.gen;
    const { g: gScore, came, seen, closed } = pf;
    const start = this.idx(sx, sy), goal = this.idx(tx, ty);
    const heap = new Heap();
    const h = (i) => { const x = i % N, y = (i / N) | 0; const dx = Math.abs(x - tx), dy = Math.abs(y - ty); return Math.max(dx, dy) + 0.414 * Math.min(dx, dy); };
    gScore[start] = 0; seen[start] = gen; came[start] = -1;
    heap.push(start, h(start));
    let best = start, bestH = h(start);
    let iter = 0;
    while (heap.size && iter++ < maxIter) {
      const cur = heap.pop();
      if (closed[cur] === gen) continue;
      closed[cur] = gen;
      if (cur === goal) { best = cur; break; }
      const hc = h(cur);
      if (hc < bestH) { bestH = hc; best = cur; }
      const cx = cur % N, cy = (cur / N) | 0;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        if (!dx && !dy) continue;
        const nx = cx + dx, ny = cy + dy;
        if (!this.inb(nx, ny)) continue;
        const ni = this.idx(nx, ny);
        if (closed[ni] === gen) continue;
        if (!this.walkable(nx, ny)) continue;
        // no cutting between two blocked corners, except to squeeze out of the tile it stands on (a mob
        // pushed into a gap between trees would otherwise be shut in)
        if (dx && dy && cur !== start && (!this.walkable(cx + dx, cy) || !this.walkable(cx, cy + dy))) continue;
        const ng = gScore[cur] + (dx && dy ? 1.414 : 1) * (this.map.res[ni] === D.R.TREE ? D.TREE_PATH_COST : 1);
        if (seen[ni] !== gen || ng < gScore[ni]) { seen[ni] = gen; gScore[ni] = ng; came[ni] = cur; heap.push(ni, ng + h(ni)); }
      }
    }
    const path = [];
    let c = best;
    while (c !== start && c !== -1) { path.push([c % N + 0.5, ((c / N) | 0) + 0.5]); c = came[c]; }
    path.reverse();
    return smooth ? this.smoothPath(sx + 0.5, sy + 0.5, path) : path;
  }

  // ---- Long trips: route over the walkable areas of 8x8 chunks first, then walk it
  // one short leg at a time. Each chunk is split into its connected walkable areas
  // (a lake can cut a chunk in two); areas touching across a chunk edge are linked.
  // Labels are worked out when first needed and redone when the chunk changes.
  chunkLabels(c) {
    const N = this.N, CN = N / 8;
    const boat = this._boat ? 1 : 0;
    const L = this._lab ||= [{ lab: new Uint8Array(N * N), done: new Uint8Array(CN * CN), n: new Uint8Array(CN * CN) }, { lab: new Uint8Array(N * N), done: new Uint8Array(CN * CN), n: new Uint8Array(CN * CN) }];
    const T = L[boat];
    if (T.done[c]) return T;
    const cx = (c % CN) * 8, cy = ((c / CN) | 0) * 8;
    for (let y = cy; y < cy + 8; y++) for (let x = cx; x < cx + 8; x++) T.lab[y * N + x] = 0;
    let n = 0;
    for (let y = cy; y < cy + 8; y++) for (let x = cx; x < cx + 8; x++) {
      const i = y * N + x;
      if (T.lab[i] || !this.walkable(x, y)) continue;
      n = Math.min(255, n + 1);
      const st = [i]; T.lab[i] = n;
      while (st.length) {
        const k = st.pop(), kx = k % N, ky = (k / N) | 0;
        for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
          const nx = kx + dx, ny = ky + dy;
          if (nx < cx || ny < cy || nx >= cx + 8 || ny >= cy + 8) continue;
          const j = ny * N + nx;
          if (!T.lab[j] && this.walkable(nx, ny)) { T.lab[j] = n; st.push(j); }
        }
      }
    }
    T.done[c] = 1; T.n[c] = n;
    return T;
  }
  areaOf(x, y) {
    const N = this.N, CN = N / 8, c = Math.floor(y / 8) * CN + Math.floor(x / 8);
    const l = this.chunkLabels(c).lab[y * N + x];
    return l ? c * 256 + l : -1;
  }
  // a tile changed (tree cut, building placed or removed): its chunk's areas need redoing
  markDirty(x, y) {
    if (!this._lab) return;
    const CN = this.N / 8, c = Math.floor(y / 8) * CN + Math.floor(x / 8);
    this._lab[0].done[c] = 0; this._lab[1].done[c] = 0;
  }
  // neighbouring areas of area a, each with the crossing tile nearest the middle of the shared edge
  areaLinks(a) {
    const N = this.N, CN = N / 8, c = Math.floor(a / 256), l = a % 256;
    const cx = (c % CN) * 8, cy = ((c / CN) | 0) * 8;
    const T = this.chunkLabels(c);
    const out = new Map();
    const side = (nc, pairs) => {
      if (nc < 0 || nc >= CN * CN) return;
      const NT = this.chunkLabels(nc);
      const lab = this._lab[this._boat ? 1 : 0].lab;
      for (const [x1, y1, x2, y2, k] of pairs) {
        if (lab[y1 * N + x1] !== l) continue;
        const l2 = lab[y2 * N + x2];
        if (!l2) continue;
        const b = nc * 256 + l2, d = Math.abs(k - 3.5);
        const cur = out.get(b);
        if (!cur || d < cur.d) out.set(b, { d, x: x2 + 0.5, y: y2 + 0.5 });
      }
    };
    const pr = f => { const a2 = []; for (let k = 0; k < 8; k++) a2.push(f(k)); return a2; };
    if (cx + 8 < N) side(c + 1, pr(k => [cx + 7, cy + k, cx + 8, cy + k, k]));
    if (cx > 0) side(c - 1, pr(k => [cx, cy + k, cx - 1, cy + k, k]));
    if (cy + 8 < N) side(c + CN, pr(k => [cx + k, cy + 7, cx + k, cy + 8, k]));
    if (cy > 0) side(c - CN, pr(k => [cx + k, cy, cx + k, cy - 1, k]));
    return out;
  }
  // can you walk from one spot to a nearby other one (without a long way round)?
  sameSide(ax, ay, bx, by) {
    const x1 = Math.floor(bx), y1 = Math.floor(by);
    if (!this.walkable(x1, y1)) return false;
    const x0 = Math.floor(ax), y0 = Math.floor(ay);
    if (x0 === x1 && y0 === y1) return true;
    const p = this.findPath(x0, y0, x1, y1, 400, false);
    const last = p[p.length - 1];
    return !!last && Math.floor(last[0]) === x1 && Math.floor(last[1]) === y1 && p.length <= Math.hypot(x1 - x0, y1 - y0) * 2 + 4;
  }
  // How slow a chunk is to cross: its share of trees, weighted like the tile pathfinder weights them
  chunkSlow(c) {
    const CN = this.N / 8, cx = (c % CN) * 8, cy = ((c / CN) | 0) * 8, m = this.map;
    let t = 0;
    for (let y = cy; y < cy + 8; y++) for (let x = cx; x < cx + 8; x++) if (m.res[y * this.N + x] === D.R.TREE) t++;
    return 1 + (t / 64) * (D.TREE_PATH_COST - 1);
  }
  chunkRoute(sx, sy, tx, ty) {
    const CN = this.N / 8;
    const sw = this.walkable(sx, sy) ? { x: sx, y: sy } : this.nearestWalkable(sx, sy, 3);
    const tw = this.walkable(tx, ty) ? { x: tx, y: ty } : this.nearestWalkable(tx, ty, 4);
    if (!sw || !tw) return null;
    const start = this.areaOf(sw.x, sw.y), goal = this.areaOf(tw.x, tw.y);
    if (start < 0 || goal < 0) return null;
    if (start === goal) return [];
    const gc = Math.floor(goal / 256), gx = gc % CN, gy = (gc / CN) | 0;
    const h = a => { const c = Math.floor(a / 256); return (Math.abs(c % CN - gx) + Math.abs(((c / CN) | 0) - gy)) * 8; };
    const g = new Map([[start, 0]]), came = new Map(), closed = new Set();
    const at = new Map([[start, { x: sw.x + 0.5, y: sw.y + 0.5 }]]);
    const heap = new Heap();
    heap.push(start, h(start));
    let found = false, iter = 0;
    while (heap.size && iter++ < 60000) {
      const cur = heap.pop();
      if (closed.has(cur)) continue;
      closed.add(cur);
      if (cur === goal) { found = true; break; }
      const p = at.get(cur);
      for (const [b, e] of this.areaLinks(cur)) {
        if (closed.has(b)) continue;
        const ng = g.get(cur) + (Math.hypot(e.x - p.x, e.y - p.y) + 0.5) * this.chunkSlow(Math.floor(b / 256));   // woods are slow going
        if (!g.has(b) || ng < g.get(b)) { g.set(b, ng); came.set(b, cur); at.set(b, { x: e.x, y: e.y }); heap.push(b, ng + h(b) * 1.1); }
      }
    }
    if (!found) return null;
    const chain = [goal];
    while (chain[chain.length - 1] !== start) chain.push(came.get(chain[chain.length - 1]));
    chain.reverse();
    return chain.slice(1).map(a => [at.get(a).x, at.get(a).y]);
  }
  // Plan the next short leg of a long route: aim for the furthest of the next few
  // crossings that local A* can actually reach. If none is reachable, walk as close
  // as possible and try again from there (giving up on a crossing after 3 tries).
  nextLeg(u) {
    const R = u.route;
    while (R && R.length) {
      this._boat = !!u.boat; this._shy = this.catShy(u);
      let best = null, bestK = -1;
      for (let k = Math.min(R.length - 1, 2); k >= 0; k -= 2) {
        const [wx, wy] = R[k];
        const p = this.findPath(Math.floor(u.x), Math.floor(u.y), Math.floor(wx), Math.floor(wy), 6000, false);
        const last = p[p.length - 1];
        const reached = p.length ? (Math.floor(last[0]) === Math.floor(wx) && Math.floor(last[1]) === Math.floor(wy)) : (Math.floor(u.x) === Math.floor(wx) && Math.floor(u.y) === Math.floor(wy));
        if (reached) { best = p; bestK = k; break; }
        if (k === 0) best = p;
        if (k === 1) k = 2;     // (with only 2 left, try both)
      }
      this._boat = false; this._shy = false;
      if (bestK >= 0) {
        const [wx, wy] = R[bestK];
        R.splice(0, bestK + 1);
        u.legTarget = [wx, wy]; u.legTries = 0;
        best = this.smoothPath(u.x, u.y, best);
        if (!R.length && best.length) best[best.length - 1] = [wx, wy];
        if (best.length) { u.path = best; return; }
        continue;                       // already standing on it
      }
      // nothing reachable yet: get as close as we can to the next crossing, then retry
      u.legTarget = R[0];
      u.legTries = (u.legTries || 0) + 1;
      if (u.legTries > 3 || !best || !best.length) { R.shift(); u.legTries = 0; continue; }
      u.path = this.smoothPath(u.x, u.y, best);
      return;
    }
  }

  // remove intermediate waypoints that have clear line of sight
  smoothPath(sx, sy, path) {
    if (path.length < 3) return path;
    const out = [];
    let ax = sx, ay = sy, i = 0;
    while (i < path.length) {
      // look a bounded way ahead (keeps this linear in path length)
      let j = Math.min(path.length - 1, i + 14);
      for (; j > i; j--) if (this.lineClear(ax, ay, path[j][0], path[j][1])) break;
      out.push(path[j]);
      ax = path[j][0]; ay = path[j][1];
      i = j + 1;
    }
    return out;
  }
  lineClear(ax, ay, bx, by) {
    const d = dist(ax, ay, bx, by);
    const steps = Math.ceil(d * 3);
    for (let s = 1; s < steps; s++) {
      const x = ax + (bx - ax) * s / steps, y = ay + (by - ay) * s / steps;
      // check a small box around the point so units don't clip corners
      for (const [ox, oy] of [[0.3, 0.3], [-0.3, 0.3], [0.3, -0.3], [-0.3, -0.3]]) {
        { const tx = Math.floor(x + ox), ty = Math.floor(y + oy); if (!this.walkable(tx, ty) || this.map.res[this.idx(tx, ty)] === D.R.TREE) return false; }   // (straightening a path never cuts through a wood the path went round)
      }
    }
    return true;
  }
  nearestWalkable(x, y, maxR = 6) {
    const fx = Math.floor(x), fy = Math.floor(y);
    if (this.walkable(fx, fy)) return { x: fx, y: fy };
    for (let r = 1; r <= maxR; r++) {
      let best = null, bd = Infinity;
      for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
        if (this.walkable(fx + dx, fy + dy)) {
          const d = Math.hypot(dx, dy);
          if (d < bd) { bd = d; best = { x: fx + dx, y: fy + dy }; }
        }
      }
      if (best) return best;
    }
    return null;
  }
  // tile next to a building/resource closest to the unit
  approachRect(u, x0, y0, size, sh = size) {
    let best = null, bd = Infinity;
    for (let y = y0 - 1; y <= y0 + sh; y++) for (let x = x0 - 1; x <= x0 + size; x++) {
      if (x >= x0 && x < x0 + size && y >= y0 && y < y0 + sh) continue;
      if (!this.walkable(x, y)) continue;
      const d = dist(u.x, u.y, x + 0.5, y + 0.5);
      if (d < bd) { bd = d; best = { x: x + 0.5, y: y + 0.5 }; }
    }
    return best;
  }
  setDest(u, x, y) {
    u.dest = { x, y };
    if (UNITS[u.type].flying) { u.path = [[x, y]]; return; }
    const tx = Math.floor(x), ty = Math.floor(y);
    const far = Math.max(Math.abs(tx - u.x), Math.abs(ty - u.y)) > 40;
    if (far && !this._avoidUnits) {
      // keep an existing route to (nearly) the same place: only re-plan the current leg
      if (!(u.route && u.routeDest && Math.hypot(u.routeDest.x - x, u.routeDest.y - y) < 3)) {
        this._boat = !!u.boat; this._shy = this.catShy(u);
        // (boxed into a gap between trees: plan from the diagonal tile it'll squeeze out to)
        let ux = Math.floor(u.x), uy = Math.floor(u.y);
        if (![[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dy]) => this.walkable(ux + dx, uy + dy))) {
          const out = [[1, 1], [-1, 1], [1, -1], [-1, -1]].find(([dx, dy]) => this.walkable(ux + dx, uy + dy));
          if (out) { ux += out[0]; uy += out[1]; }
        }
        const r = this.chunkRoute(ux, uy, tx, ty);
        this._boat = false; this._shy = false;
        u.route = r ? [...r, [x, y]] : [[x, y]];
        u.routeDest = { x, y };
      }
      u.path = [];
      this.nextLeg(u);
      u.repath = 1 + Math.random() * 0.4;
      return;
    }
    u.route = null; u.routeDest = null;
    this._boat = !!u.boat; this._shy = this.catShy(u);
    const p = this.findPath(Math.floor(u.x), Math.floor(u.y), tx, ty);
    this._boat = false; this._shy = false;
    if (p.length) {
      const last = p[p.length - 1];
      if (Math.floor(last[0]) === tx && Math.floor(last[1]) === ty) p[p.length - 1] = [x, y];
    } else if (Math.floor(u.x) === tx && Math.floor(u.y) === ty) {
      p.push([x, y]);
    }
    u.path = p;
    u.repath = 1 + Math.random() * 0.4;
  }

  // -------------------------------------------------------------------------
  // Entities
  // -------------------------------------------------------------------------
  spawnUnit(type, owner, x, y) {
    const def = UNITS[type];
    const husk = (type === 'zombie' || type === 'baby') && this.has(owner, 'husks');
    // a Zombie Leader rolls 2-5x a zombie's health
    const hp = Math.round((def.hp + (husk ? 4 : 0)) * this.unitHpMult(owner) * (def.leader ? 2 + Math.random() * 3 : 1));
    const u = {
      kind: 'u', id: this.nextId++, type, owner, x, y, hp, maxHp: hp,
      order: { k: 'idle' }, path: [], dest: null, cd: 0, repath: 0, scan: Math.random() * 0.5,
      carry: { items: {}, n: 0 }, gt: 0, fuse: -1, blinkCd: 0, slowT: 0, revealT: 0,
      stealT: 0, face: 0, moving: false, attacking: 0, stuck: 0, spawnerId: 0, lastGather: null,
      totem: def.explode && this.has(owner, 'totem') ? 1 : 0,
    };
    this.units.set(u.id, u);
    this.fx.push(['spawn', +x.toFixed(2), +y.toFixed(2)]);
    return u;
  }

  // footprint is clear, buildable ground, all in one dimension
  canPlaceRaw(type, tx, ty) {
    const def = BUILDINGS[type];
    const s = def.size;
    const dim = D.dimAt(tx, ty);
    if (!dim) return false;
    for (let y = ty; y < ty + s; y++) for (let x = tx; x < tx + s; x++) {
      if (!this.inb(x, y) || D.dimAt(x, y) !== dim) return false;
      const i = this.idx(x, y), m = this.map;
      const g = m.ground[i];
      if (g === G.WATER || g === G.LAVA || g === G.VOID || g === G.MYCELIUM || g === G.OBSIDIAN || g === G.STONE_BRICK) return false;
      if (m.res[i] || m.block[i] || this.occ[i]) return false;
    }
    return true;
  }
  canPlace(type, pid, tx, ty, w, h) {
    const def = BUILDINGS[type];
    const s = def.size;
    if (def.roof) return this.canPlaceRoof(tx, ty, w, h);
    if (!this.canPlaceRaw(type, tx, ty)) return false;
    const dim = D.dimAt(tx, ty);
    if (def.over && dim !== 'over') return false;
    if (def.warped && !this.onWarped(tx, ty, def.size)) return false;
    if (def.swamp && !this.onGround(tx, ty, def.size, G.SWAMP)) return false;
    if (def.village && !this.inVillage(tx, ty, def.size)) return false;
    if (def.portal && dim === 'end') return false;
    if (def.needsStar && this.objectives.star.stored !== pid) return false;
    // keep a clear ring around objectives and world portals
    for (const k of ['egg', 'island', 'disc', 'star']) {
      const o = this.objectives?.[k];
      if (o && !o.holder && o.stored < 0 && dist(tx + s / 2, ty + s / 2, o.x, o.y) < 4 + s / 2) return false;
    }
    for (const g of Object.values(this.gates || {})) if (dist(tx + s / 2, ty + s / 2, g.x + 0.5, g.y + 0.5) < 3 + s / 2) return false;
    if (this.fac(pid) === 'ender') {
      // Void buildings warp in near an existing Void building or one of your Endermen
      let ok = false;
      for (const b of this.buildings.values()) {
        if (b.owner !== pid || !b.done) continue;
        const c = this.bcenter(b);
        if (dist(c.x, c.y, tx + s / 2, ty + s / 2) <= 12) { ok = true; break; }
      }
      if (!ok) for (const u of this.units.values()) if (u.owner === pid && dist(u.x, u.y, tx + s / 2, ty + s / 2) <= 8) { ok = true; break; }
      if (!ok) return false;
    }
    return true;
  }

  // what a building costs: a Roof is priced (and timed) per tile it covers
  costOf(type, w, h, mat) { return D.buildCost(type, mat, w, h); }
  placeBuilding(type, owner, tx, ty, complete = false, w = 0, h = 0, mat = null) {
    const def = BUILDINGS[type];
    w = def.rect && w ? w : def.size; h = def.rect && h ? h : def.size;
    mat = def.generic ? (D.MATERIALS[mat] ? mat : def.base) : null;
    const maxHp = Math.round(def.hp * this.bldHpMult(owner) * (mat ? D.MATERIALS[mat].hp : 1));
    const b = {
      kind: 'b', id: this.nextId++, type, owner, x: tx, y: ty,
      hp: complete ? maxHp : Math.max(1, Math.round(maxHp * 0.1)), maxHp,
      done: complete, prog: complete ? 1 : 0, queue: [], cd: 0, spawnT: 0, rally: null,
      w, h, mat, cost: this.costOf(type, w, h, mat), time: def.perTile ? def.time * w * h : def.time,
      blocks: def.rect ? D.roofBlocks(w, h) : D.BUILD_BLOCKS[type] || def.size * def.size * 6, placed: 0, decon: false,
      recipe: 'auto', craftT: 0, smeltT: 0, status: '',
    };
    if (complete) b.placed = b.blocks;
    this.buildings.set(b.id, b);
    if (def.roof) { for (let y = ty; y < ty + h; y++) for (let x = tx; x < tx + w; x++) this.roofAt[this.idx(x, y)] = b.id; return b; }
    for (let y = ty; y < ty + def.size; y++) for (let x = tx; x < tx + def.size; x++) { this.occ[this.idx(x, y)] = b.id; this.markDirty(x, y); }
    // push units out of the footprint
    for (const u of this.units.values()) {
      if (UNITS[u.type].flying) continue;
      if (this.occ[this.idx(Math.floor(u.x), Math.floor(u.y))] === b.id) {
        const w = this.nearestWalkable(u.x, u.y, 8);
        if (w) { u.x = w.x + 0.5; u.y = w.y + 0.5; u.path = []; }
      }
    }
    return b;
  }

  removeBuilding(b) {
    const def = BUILDINGS[b.type];
    for (let y = b.y; y < b.y + this.bh(b); y++) for (let x = b.x; x < b.x + this.bw(b); x++) {
      if (this.occ[this.idx(x, y)] === b.id) { this.occ[this.idx(x, y)] = 0; this.markDirty(x, y); }
    }
    this.buildings.delete(b.id);
    if (def.roof) for (let y = b.y; y < b.y + b.h; y++) for (let x = b.x; x < b.x + b.w; x++) { const i = this.idx(x, y); if (this.roofAt[i] === b.id) this.roofAt[i] = 0; }
    // refund queued items
    for (const q of b.queue) {
      const cost = (q.r ? RESEARCH[q.type] : UNITS[q.type]).cost;
      this.refund(b.owner, cost, 0.5);
    }
    // portals break in pairs
    if (b.link) { const o = this.buildings.get(b.link); b.link = 0; if (o) { o.link = 0; this.removeBuilding(o); } }
    // a broken beacon drops the Nether Star
    const st = this.objectives.star;
    if (st.used === b.id && !b.keepStar) {
      st.used = 0; st.stored = -1;
      const c = this.bcenter(b);
      const w = this.nearestWalkable(c.x, c.y, 6) || { x: Math.floor(c.x), y: Math.floor(c.y) };
      st.x = w.x + 0.5; st.y = w.y + 0.5;
      this.event('The Beacon fell and the Nether Star dropped!');
    }
    // drop stored objectives if this was the home Storage Pile, and move home to another pile
    const P = this.players[b.owner];
    if (P && P.hqId === b.id) {
      const next = [...this.buildings.values()].find(x => x.owner === b.owner && x.done && BUILDINGS[x.type].dropoff);
      P.hqId = next ? next.id : 0;
      if (next) this.event(`Your home moved to another Storage Pile.`, b.owner);
      for (const k of D.CARRY_KEYS) {
        const o = this.objectives[k];
        if (o.stored === b.owner) {
          o.stored = -1; const c = this.bcenter(b);
          const w = this.nearestWalkable(c.x, c.y + def.size / 2 + 0.6, 6) || { x: c.x, y: c.y };
          o.x = w.x + 0.5; o.y = w.y + 0.5;
          this.event(`${OBJECTIVES[k].name} spilled from the ruins of ${this.players[b.owner].name}'s home!`);
        }
      }
    }
    const c = this.bcenter(b);
    this.fx.push(['boom', +c.x.toFixed(2), +c.y.toFixed(2), def.size]);
    this.recalcSupply();
  }

  damage(target, amount, attacker) {
    if (!target || target.hp <= 0) return;
    if (target.kind === 'u') {
      // a Shield Zombie takes nothing from the front (the half it faces)
      if (attacker && UNITS[target.type].shield) {
        const ax = attacker.kind !== 'b' ? attacker.x : this.bcenter(attacker).x, ay = attacker.kind !== 'b' ? attacker.y : this.bcenter(attacker).y;
        const a = Math.atan2(ay - target.y, ax - target.x);
        let d = Math.abs(a - target.face) % (Math.PI * 2); if (d > Math.PI) d = Math.PI * 2 - d;
        if (d < Math.PI / 2) { this.fx.push(['block', +target.x.toFixed(2), +target.y.toFixed(2)]); return; }
      }
      if (this.has(target.owner, 'protection')) amount *= 0.8;
      if (attacker && attacker.kind === 'u' && this.isHusk(attacker)) target.slowT = Math.max(target.slowT, 3);   // Hunger
    }
    if (target.kind === 'g') { this.hurtGolem(target, amount, attacker); return; }
    target.hp -= amount;
    if (target.kind === 'u') {
      target.stealT = 0;
      target.lastHitBy = attacker ? attacker.owner : -1;
      if (target.hp <= 0) this.killUnit(target, attacker);
      else {
        if (UNITS[target.type].leader && attacker && attacker.owner !== target.owner && Math.random() < D.LEADER_SUMMON) this.summonZombie(target, attacker);   // (only enemies: not the sun or fire)
        if (target.order.k === 'idle' && attacker && (attacker.kind === 'u' || attacker.kind === 'g')) target.order = { k: 'attack', target: attacker.id, auto: true, hx: target.x, hy: target.y };
      }
    } else {
      if (target.hp <= 0) {
        const def = BUILDINGS[target.type];
        this.event(`${this.players[target.owner].name}'s ${def.name} was destroyed!`, target.owner);
        this.removeBuilding(target);
      }
    }
  }

  // a Zombie Leader calls one more zombie to its side (if its horde has supply for it)
  summonZombie(l, attacker) {
    const P = this.players[l.owner];
    if (P.supply + 1 > P.cap) return;
    const w = this.nearestWalkable(l.x + (Math.random() - 0.5) * 2, l.y + (Math.random() - 0.5) * 2, 3);
    if (!w) return;
    const z = this.spawnUnit('zombie', l.owner, w.x + 0.5, w.y + 0.5);
    P.supply += 1;
    if (attacker && attacker.kind === 'u' && this.units.has(attacker.id)) z.order = { k: 'attack', target: attacker.id, auto: true, hx: z.x, hy: z.y };
  }

  inVillage(tx, ty, s) { for (let y = ty; y < ty + s; y++) for (let x = tx; x < tx + s; x++) if (!this.inb(x, y) || !this.villageAt[this.idx(x, y)]) return false; return true; }
  // a Warped Enderman Farm needs most of its footprint on warped nylium
  // most of a footprint on one kind of ground (the swamp, for a Redstone Farm)
  onGround(tx, ty, s, g) {
    let k = 0;
    for (let y = ty; y < ty + s; y++) for (let x = tx; x < tx + s; x++) if (this.inb(x, y) && this.map.ground[this.idx(x, y)] === g) k++;
    return k * 2 > s * s;
  }
  onWarped(tx, ty, s) {
    let k = 0;
    for (let y = ty; y < ty + s; y++) for (let x = tx; x < tx + s; x++) if (this.inb(x, y) && this.map.ground[this.idx(x, y)] === G.WARPED_NYLIUM) k++;
    return k * 2 > s * s;
  }

  killUnit(u, attacker) {
    if (!this.units.has(u.id)) return;
    this.units.delete(u.id);
    const def = UNITS[u.type];
    this.fx.push(['death', +u.x.toFixed(2), +u.y.toFixed(2), u.type]);
    // drop objectives
    for (const k of D.CARRY_KEYS) {
      const o = this.objectives[k];
      if (o.holder === u.id) {
        o.holder = 0; o.x = u.x; o.y = u.y;
        this.event(`${OBJECTIVES[k].name} was dropped!`);
      }
    }
    // loot: the killer's side gets the mob's Minecraft drops
    if (attacker && attacker.owner !== undefined && attacker.owner !== u.owner && this.players[attacker.owner]) {
      const mob = u.type === 'baby' ? 'zombie' : u.type;
      if (D.MOB_DROPS[mob]) this.giveDrops(attacker.owner, mob, true);
    }
  }

  recalcSupply() {
    for (const p of this.players) { p.supply = 0; p.cap = 0; }
    for (const u of this.units.values()) this.players[u.owner].supply += UNITS[u.type].supply;
    for (const u of this.under.values()) this.players[u.owner].supply += UNITS[u.type].supply;
    for (const p of this.players) p.cap = Infinity;      // no mob cap
  }

  // Is unit u hidden from player pid (creeper stealth)?
  stealthRange(owner) { return this.has(owner, 'camo') ? 3 : 6; }
  hiddenFrom(u, observer) {
    if (this.fac(u.owner) !== 'creeper' || u.revealT > 0) return false;
    return dist(u.x, u.y, observer.x, observer.y) > this.stealthRange(u.owner);
  }

  // -------------------------------------------------------------------------
  // Commands (from local player, network clients and AI)
  // -------------------------------------------------------------------------
  command(pid, cmd) {
    if (this.winner !== null) return;
    this.runCommand(pid, cmd);
    // orders aimed into another dimension: the mobs head for a portal first, then carry on over there
    if (ORDER_CMDS.has(cmd.c) && cmd.c !== 'travel' && cmd.c !== 'stop') {
      let failed = null;
      for (const id of cmd.ids || []) { const u = this.units.get(id); if (u && u.owner === pid) { const r = this.routeOrder(u); if (r) failed = r; } }
      if (failed) this.event(failed, pid, true);
    }
  }
  runCommand(pid, cmd) {
    const P = this.players[pid];
    if (!P || !P.alive) return;
    // A new blueprint while mobs are busy building: they queue it behind the current site (no Shift needed)
    if (cmd.c === 'build' && !cmd.queue && !cmd.fromQueue) {
      const now = [], busy = [];
      for (const id of cmd.ids || []) {
        const u = this.units.get(id);
        if (!u || u.owner !== pid) continue;
        const site = u.order.k === 'build' && this.buildings.get(u.order.target);
        ((site && (!site.done || site.decon)) || u.q?.some(t => t.c === 'build' || t.c === 'assist') ? busy : now).push(id);
      }
      if (busy.length) cmd = { ...cmd, ids: now, busyIds: busy };
    }
    // Shift: busy mobs add the task to their queue instead (and do it when their current job is done)
    if (cmd.queue && ORDER_CMDS.has(cmd.c) && cmd.c !== 'stop') {
      const now = [];
      for (const id of cmd.ids || []) {
        const u = this.units.get(id) || this.under.get(id);
        if (!u || u.owner !== pid) continue;
        const busy = this.under.has(id) || u.order.k !== 'idle' || (u.q && u.q.length);
        if (!busy) { now.push(id); continue; }
        if (cmd.c === 'build') continue;            // handled below: the site is placed once, busy mobs queue to help
        (u.q ||= []).push({ ...cmd, ids: [id], queue: false });
      }
      if (cmd.c === 'build') cmd = { ...cmd, busyIds: (cmd.ids || []).filter(id => !now.includes(id)), ids: now };
      else { if (!now.length) return; cmd = { ...cmd, ids: now }; }
    } else if (ORDER_CMDS.has(cmd.c) && !cmd.fromQueue) for (const id of cmd.ids || []) { const u = this.units.get(id) || this.under.get(id); if (u && u.owner === pid) u.q = []; }
    // a new order interrupts whatever a mob is doing, even digging underground: miners climb straight out
    if (ORDER_CMDS.has(cmd.c)) for (const id of cmd.ids || []) {
      const u = this.under.get(id);
      if (!u || u.owner !== pid) continue;
      const b = this.buildings.get(u.ug.bid);
      if (b?.mine?.blaster === u.id) b.mine.blaster = 0;
      this.surface(u, b);
    }
    const myUnits = (cmd.ids || []).map(id => this.units.get(id)).filter(u => u && u.owner === pid);
    if (ORDER_CMDS.has(cmd.c)) for (const u of myUnits) { u.route = null; u.routeDest = null; u.gt = 0; u.placeT = 0; u.stuck = 0; u.after = null; if (u.fuse > 0 && cmd.c !== 'move') u.fuse = -1; }
    switch (cmd.c) {
      case 'move': {
        const { offs, order } = this.ranks(myUnits, cmd.x, cmd.y);
        order.forEach((u, k) => {
          const tx = cmd.x + offs[k][0], ty = cmd.y + offs[k][1];
          let fx = tx, fy = ty;
          // a spot in the spread that's blocked, or open but cut off from where you clicked (across a
          // river, say), sends that mob to the clicked spot instead of leaving it stuck on the wrong bank
          if (!UNITS[u.type].flying && !this.sameSide(cmd.x, cmd.y, tx, ty)) { fx = cmd.x; fy = cmd.y; }
          u.order = { k: 'move', x: fx, y: fy, am: !!cmd.attack };
          u.fuse = u.fuse > 0 ? u.fuse : -1;
          this.setDest(u, fx, fy);
        });
        break;
      }
      case 'tame': {
        const c = this.cats.find(c => c.id === cmd.cat);
        if (!c) break;
        if (c.owner === pid) { this.event('That cat is already yours.', pid, true); break; }
        let n = 0;
        for (const u of myUnits) {
          if (u.type === 'creeper' && !this.has(pid, 'courage')) continue;
          u.order = { k: 'tame', cat: c.id }; u.path = []; u.repath = 0; u.stuck = 0; n++;
        }
        if (!n) this.event('Creepers won\'t go near a cat without Courage.', pid, true);
        break;
      }
      case 'attack': {
        const t = this.entity(cmd.target);
        if (!t || t.owner === pid) break;
        for (const u of myUnits) { u.order = { k: 'attack', target: t.id }; u.path = []; u.repath = 0; }
        break;
      }
      case 'pour': {
        if (!P.research.has('buckets')) { this.event('Research Buckets first (Tools & Armor path).', pid, true); break; }
        const what = ['lava', 'water'].includes(cmd.what) ? cmd.what : 'obsidian';
        const want = what === 'water' ? G.WATER : G.LAVA;
        if (!this.inb(cmd.x, cmd.y) || this.map.ground[this.idx(cmd.x, cmd.y)] !== want) break;
        for (const u of myUnits) {
          if (!UNITS[u.type].worker) continue;
          u.order = { k: 'pour', what, tx: cmd.x, ty: cmd.y, gt: 0 }; u.path = []; u.repath = 0; u.stuck = 0;
        }
        break;
      }
      case 'gather': {
        const i = this.idx(cmd.x, cmd.y);
        const rt = this.map.res[i];
        if (!rt || !D.NODES[rt]) {
          // the tree's already been blown up: collect what it dropped
          // (and once it's carried off, creepers blow up the next one of the same kind)
          const pile = this.pileNear(cmd.x + 0.5, cmd.y + 0.5, 3);
          if (pile) {
            const top = this.topItem(pile.items);
            const was = +(Object.keys(D.NODES).find(k => D.NODES[k].item === top) || 0);
            for (const u of myUnits) if (UNITS[u.type].worker) { u.order = { k: 'haul', x: cmd.x, y: cmd.y, rt: this.blastsFor(u, was) ? was : 0 }; u.path = []; u.repath = 0; }
          }
          break;
        }
        for (const u of myUnits) {
          if (!UNITS[u.type].worker) continue;
          // creepers can't dig or chop: they blow it up and carry home what drops
          u.order = this.blastsFor(u, rt) ? { k: 'haul', x: cmd.x, y: cmd.y, rt } : { k: 'gather', x: cmd.x, y: cmd.y, rt };
          u.path = []; u.repath = 0; u.stuck = 0;
        }
        break;
      }
      case 'haul': {
        // pick up what's lying on the ground here (anyone can)
        for (const u of myUnits) if (UNITS[u.type].worker) { u.order = { k: 'haul', x: cmd.x, y: cmd.y, rt: 0 }; u.path = []; u.repath = 0; }
        break;
      }
      case 'plant': {
        const kind = D.PLANTS[cmd.kind] ? cmd.kind : 'sapling';
        const w = Math.max(1, Math.min(24, cmd.w | 0)), h = Math.max(1, Math.min(24, cmd.h | 0));
        const tiles = new Set();
        for (let y = cmd.y; y < cmd.y + h; y++) for (let x = cmd.x; x < cmd.x + w; x++) if (this.canPlant(x, y)) tiles.add(this.idx(x, y));
        const workers = myUnits.filter(u => UNITS[u.type].worker);
        if (!tiles.size) { this.event('Nowhere to plant there: it needs free grass or dirt in the Overworld.', pid, true); break; }
        if (!workers.length) break;
        const plot = { id: this.nextId++, kind, owner: pid, tiles, claim: new Map() };
        this.plots.set(plot.id, plot);
        for (const u of workers) { u.order = { k: 'plant', plot: plot.id, gt: 0 }; u.path = []; u.repath = 0; }
        break;
      }
      case 'work': {
        // send workers to a Mine or a Cobblestone Generator
        const b = this.buildings.get(cmd.bid);
        if (!b || b.owner !== pid) break;
        const bd = BUILDINGS[b.type];
        const k = bd.mine ? 'mine' : bd.cobblegen ? 'cobble' : null;
        if (!k) break;
        for (const u of myUnits) {
          if (!UNITS[u.type].worker) continue;
          u.order = { k, bid: b.id }; u.lastGather = { k, bid: b.id }; u.path = []; u.repath = 0; u.stuck = 0;
        }
        break;
      }
      case 'build': {
        const def = BUILDINGS[cmd.type];
        if (!def || (def.faction !== P.faction && def.faction !== 'all' && !def.also?.includes(P.faction)) || def.hq) break;
        if (!this.unlocked(pid, def)) break;
        if (def.limit && [...this.buildings.values()].filter(x => x.owner === pid && x.type === cmd.type).length >= def.limit) { this.event(`You can only have ${def.limit} ${def.name}.`, pid, true); break; }
        cmd = { ...cmd, x: Math.floor(cmd.x), y: Math.floor(cmd.y) };
        const bw = def.rect ? Math.round(cmd.w) || def.size : def.size, bh = def.rect ? Math.round(cmd.h) || def.size : def.size;
        const mat = def.generic && D.MATERIALS[cmd.mat] ? cmd.mat : def.base;
        const cost = this.costOf(cmd.type, bw, bh, mat);
        if (!this.canAfford(pid, cost)) { this.event('Not enough resources.', pid, true); break; }
        if (!this.canPlace(cmd.type, pid, cmd.x, cmd.y, bw, bh)) { this.event(def.roof ? `A Roof must be ${def.minSize}-${def.maxSize} tiles a side, in the Overworld, mostly over land and not over another roof.` : 'Cannot build there.', pid, true); break; }
        // a blueprint: it waits until mobs are sent to place its blocks (right-click it)
        const workers = myUnits.filter(u => UNITS[u.type].worker);
        this.pay(pid, cost);
        const b = this.placeBuilding(cmd.type, pid, cmd.x, cmd.y, false, bw, bh, mat);
        if (def.needsStar) { const st = this.objectives.star; st.stored = -1; st.used = b.id; this.event(`${P.name} set the Nether Star into a Beacon!`, pid); }
        for (const u of workers) {
          u.order = { k: 'build', target: b.id }; u.path = []; u.repath = 0;
        }
        // shift-placed: mobs already busy help once they're done with what they're doing
        for (const id of cmd.busyIds || []) {
          const u = this.units.get(id) || this.under.get(id);
          if (u && u.owner === pid && UNITS[u.type].worker) (u.q ||= []).push({ c: 'assist', ids: [id], target: b.id });
        }
        this.fx.push(['build', cmd.x + bw / 2, cmd.y + bh / 2]);
        break;
      }
      case 'assist': {
        const b = this.buildings.get(cmd.target);
        if (!b || b.owner !== pid || b.done) break;
        for (const u of myUnits) if (UNITS[u.type].worker) { u.order = { k: 'build', target: b.id }; u.path = []; u.repath = 0; u.placeT = 0; }
        break;
      }
      case 'train': {
        const b = this.buildings.get(cmd.bid);
        const def = UNITS[cmd.type];
        if (!b || b.owner !== pid || !b.done || !def) break;
        if (!(BUILDINGS[b.type].trains || []).includes(cmd.type)) break;
        if (!this.unlocked(pid, def)) break;
        if (b.queue.length >= 5) break;
        if (!this.canAfford(pid, def.cost)) { this.event('Not enough resources.', pid, true); break; }
        this.pay(pid, def.cost);
        b.queue.push({ type: cmd.type, t: 0, r: false });
        break;
      }
      case 'research': {
        const b = this.buildings.get(cmd.bid);
        const def = RESEARCH[cmd.type];
        if (!b || b.owner !== pid || !b.done || !def || !BUILDINGS[b.type].lab) break;
        if ((def.faction !== P.faction && def.faction !== 'all') || P.research.has(cmd.type) || def.root) break;
        // not already queued anywhere
        for (const bb of this.buildings.values()) if (bb.owner === pid && bb.queue.some(q => q.r && q.type === cmd.type)) return;
        let lab = b;
        if (def.req && !P.research.has(def.req)) {
          // the next step of a path can wait behind its prerequisite, in the same Workshop
          lab = [...this.buildings.values()].find(bb => bb.owner === pid && bb.queue.some(q => q.r && q.type === def.req));
          if (!lab) break;
        }
        if (lab.queue.length >= 3) break;
        if (!this.canAfford(pid, def.cost)) { this.event('Not enough resources.', pid, true); break; }
        this.pay(pid, def.cost);
        lab.queue.push({ type: cmd.type, t: 0, r: true });
        break;
      }
      case 'deconstruct': {
        // workers take the building apart block by block; every block comes back
        const b = this.buildings.get(cmd.bid);
        if (!b || b.owner !== pid) break;
        const def = BUILDINGS[b.type];
        if (def.noBuild) { this.event(`The ${def.name} can't be taken apart: a spawner breaks into nothing without Silk Touch.`, pid, true); break; }
        if (!b.decon) {
          b.decon = true;
          if (b.done) { b.done = false; this.recalcSupply(); }
          // refund anything queued inside
          for (const q of b.queue) this.refund(pid, (q.r ? RESEARCH[q.type] : UNITS[q.type]).cost, 1);
          b.queue = [];
        }
        let crew = myUnits.filter(u => UNITS[u.type].worker);
        if (!crew.length) {
          // nobody selected: call the nearest idle (or, failing that, any) workers in the same dimension
          const c = this.bcenter(b), dm = this.dimOf(b.x, b.y);
          const all = [...this.units.values()].filter(u => u.owner === pid && UNITS[u.type].worker && this.dimOf(u.x, u.y) === dm && !this.carrying(u));
          all.sort((a, z) => ((a.order.k !== 'idle') - (z.order.k !== 'idle')) || dist(a.x, a.y, c.x, c.y) - dist(z.x, z.y, c.x, c.y));
          crew = all.slice(0, Math.min(3, all.length));
        }
        for (const u of crew) { u.order = { k: 'build', target: b.id }; u.path = []; u.repath = 0; u.placeT = 0; }
        if (!crew.length) this.event('No mobs nearby to take it apart.', pid, true);
        break;
      }
      case 'undecon': {
        const b = this.buildings.get(cmd.bid);
        if (!b || b.owner !== pid || !b.decon) break;
        b.decon = false;
        if (b.placed >= b.blocks) this.finishBuilding(b);
        break;
      }
      case 'cancel': {
        const b = this.buildings.get(cmd.bid);
        if (!b || b.owner !== pid) break;
        if (!b.done) {
          this.refund(pid, b.cost || BUILDINGS[b.type].cost, 0.75);
          const st = this.objectives.star;
          if (st.used === b.id) { st.used = 0; st.stored = pid; b.keepStar = true; }
          this.removeBuilding(b);
          break;
        }
        const q = b.queue.pop();
        if (q) this.refund(pid, (q.r ? RESEARCH[q.type] : UNITS[q.type]).cost, 1);
        break;
      }
      case 'farmunit': {
        const b = this.buildings.get(cmd.bid);
        if (!b || b.owner !== pid || !BUILDINGS[b.type].farm || !(D.FARM_UNITS[P.faction] || []).includes(cmd.unit)) break;
        b.produce = cmd.unit;
        break;
      }
      case 'farmmode': {
        const b = this.buildings.get(cmd.bid);
        if (b && b.owner === pid && BUILDINGS[b.type].farm && (cmd.m === 'recruit' || cmd.m === 'kill')) {
          b.farm ||= { mode: 'recruit', t: 0, next: 0, spawned: 0, recruited: 0, stalled: false };
          b.farm.mode = cmd.m;
        }
        break;
      }
      case 'recipe': {
        const b = this.buildings.get(cmd.bid);
        if (b && b.owner === pid && BUILDINGS[b.type].smelts && (cmd.r === 'auto' || cmd.r === 'off' || D.SMELT[cmd.r])) b.recipe = cmd.r;
        break;
      }
      case 'rally': {
        const b = this.buildings.get(cmd.bid);
        if (!b || b.owner !== pid) break;
        b.rally = { x: cmd.x, y: cmd.y };
        const t = this.rallyTask(b, pid);
        if (t.k === 'gather') b.rally.rt = t.rt;   // remembered, so a felled tree's neighbours get used next
        const what = { gather: `gather ${D.ITEMS[D.NODES[t.rt]?.item]?.name || 'there'}`, work: `work the ${BUILDINGS[this.buildings.get(t.bid)?.type]?.name}`, build: `help build the ${BUILDINGS[this.buildings.get(t.target)?.type]?.name}`, attack: 'attack there', move: 'gather there' }[t.k];
        this.event(`New mobs from this ${BUILDINGS[b.type].name} will ${what}.`, pid, true);
        break;
      }
      case 'pickup': {
        const o = this.objectives[cmd.obj];
        if (!o || OBJECTIVES[cmd.obj].kind !== 'carry' || o.used) break;
        // pick the closest selected unit that isn't already carrying; others escort
        let best = null, bd = Infinity;
        for (const u of myUnits) {
          if (this.carrying(u)) continue;
          const d = dist(u.x, u.y, o.x, o.y);
          if (d < bd) { bd = d; best = u; }
        }
        for (const u of myUnits) {
          if (u === best) { u.order = { k: 'pickup', obj: cmd.obj }; u.path = []; u.repath = 0; u.stealT = 0; }
          else if (!this.carrying(u)) { u.order = { k: 'move', x: o.x + (Math.random() - 0.5) * 3, y: o.y + (Math.random() - 0.5) * 3, am: true }; this.setDest(u, u.order.x, u.order.y); }
        }
        break;
      }
      case 'stop': {
        for (const u of myUnits) { u.order = { k: 'idle' }; u.path = []; }
        break;
      }
      case 'detonate': {
        for (const u of myUnits) if (UNITS[u.type].explode && u.fuse < 0) { u.fuse = 0.25; u.revealT = 3; }
        break;
      }
      case 'beacon': {
        const b = this.buildings.get(cmd.bid);
        if (!b || b.owner !== pid || !b.done || !BUILDINGS[b.type].beacon) break;
        b.tier ||= 0;
        if (b.tier >= 4) break;
        const cost = D.BEACON_TIERS[b.tier];
        if (!this.canAfford(pid, cost)) { this.event('Not enough resources.', pid, true); break; }
        this.pay(pid, cost);
        b.tier++;
        this.event(`${P.name} raised their beacon to level ${b.tier}${b.tier === 4 ? ': it is now a FULL BEACON!' : '.'}`, pid);
        break;
      }
      case 'boat': {
        let n = 0;
        for (const u of myUnits) {
          if (u.boat) continue;
          if (!this.canAfford(pid, D.BOAT_COST)) { this.event('Not enough planks for more boats (5 each).', pid, true); break; }
          this.pay(pid, D.BOAT_COST); u.boat = true; n++;
        }
        if (n) this.event(`Crafted ${n} boat${n > 1 ? 's' : ''}.`, pid, true);
        break;
      }
      case 'travel': {
        for (const u of myUnits) {
          if (cmd.bid) u.order = { k: 'travel', bid: cmd.bid };
          else if (this.gates[cmd.gate]) u.order = { k: 'travel', gate: cmd.gate };
          u.path = []; u.repath = 0;
        }
        break;
      }
      case 'ability': {
        const ab = D.HQ_ABILITIES[cmd.key];
        if (!ab || !P.research.has(ab.req)) break;
        if ((P.abilityCd[cmd.key] || 0) > 0) break;
        P.abilityCd[cmd.key] = ab.cd;
        if (cmd.key === 'horde') { P.rush = 10; this.event(`${P.name} unleashed the Horde Rush!`, pid); }
        if (cmd.key === 'recall') {
          const hq = this.buildings.get(P.hqId);
          if (!hq) break;
          for (const k of D.CARRY_KEYS) {
            const o = this.objectives[k];
            const u = o.holder && this.units.get(o.holder);
            if (u && u.owner === pid) {
              const c = this.bcenter(hq);
              const w = this.nearestWalkable(c.x, c.y + 2.2, 5);
              if (w) { this.fx.push(['blink', +u.x.toFixed(2), +u.y.toFixed(2), w.x + 0.5, w.y + 0.5]); u.x = w.x + 0.5; u.y = w.y + 0.5; u.path = []; u.order = { k: 'idle' }; }
            }
          }
          this.event(`${P.name} recalled their carriers!`, pid);
        }
        break;
      }
    }
  }

  // Ranks: rows across the direction of travel, front row first. Units are
  // assigned to slots so the ones in front take the front row and nobody has
  // to cross the group to reach their place.
  ranks(units, tx, ty) {
    const n = units.length;
    if (!n) return { offs: [], order: [] };
    let cx = 0, cy = 0;
    for (const u of units) { cx += u.x; cy += u.y; }
    cx /= n; cy /= n;
    let fx = tx - cx, fy = ty - cy;
    const fl = Math.hypot(fx, fy) || 1; fx /= fl; fy /= fl;
    const lx = -fy, ly = fx;                       // lateral axis
    const width = Math.max(1, Math.min(n, Math.ceil(Math.sqrt(n * 2))));
    const gap = 0.9;
    const offs = [];
    for (let k = 0; k < n; k++) {
      const row = Math.floor(k / width), col = k % width;
      const inRow = Math.min(width, n - row * width);
      const lat = (col - (inRow - 1) / 2) * gap, back = -row * gap;
      offs.push([lx * lat + fx * back, ly * lat + fy * back]);
    }
    // front-most units fill the front row, sorted left to right within each row
    const sorted = [...units].sort((a, b) => ((b.x - cx) * fx + (b.y - cy) * fy) - ((a.x - cx) * fx + (a.y - cy) * fy));
    const order = [];
    for (let r = 0; r * width < n; r++) {
      const row = sorted.slice(r * width, r * width + width);
      row.sort((a, b) => ((a.x - cx) * lx + (a.y - cy) * ly) - ((b.x - cx) * lx + (b.y - cy) * ly));
      order.push(...row);
    }
    return { offs, order };
  }
  formation(n) {
    const out = [[0, 0]];
    let r = 1;
    while (out.length < n) {
      const count = Math.max(6, Math.round(r * 6.3));
      for (let k = 0; k < count && out.length < n; k++) {
        const a = k / count * Math.PI * 2;
        out.push([Math.cos(a) * r * 0.85, Math.sin(a) * r * 0.85]);
      }
      r++;
    }
    return out;
  }

  carrying(u) {
    for (const k of D.CARRY_KEYS) if (this.objectives[k].holder === u.id) return k;
    return null;
  }

  // -------------------------------------------------------------------------
  // Main step
  // -------------------------------------------------------------------------
  step() {
    if (this.winner !== null) return;
    const dt = D.DT;
    this.tick++;
    this.time += dt;
    this.pathBudget = 40;

    // saplings and crops grow
    if (this.tick % 20 === 0 && this.growing.size) for (const [i, t] of this.growing) {
      if (this.time < t) continue;
      this.growing.delete(i);
      const m = this.map, x = i % this.N, y = (i / this.N) | 0;
      if (m.res[i] === D.R.SAPLING) {
        m.res[i] = D.R.TREE; m.amt[i] = D.treeLogs(x, y, m.tree ? m.tree[i] : 0);
        // nobody gets stuck inside the new trunk
        for (const u of this.units.values()) if (Math.floor(u.x) === x && Math.floor(u.y) === y && !UNITS[u.type].flying) { const w = this.nearestWalkable(u.x, u.y, 4); if (w) { u.x = w.x + 0.5; u.y = w.y + 0.5; u.path = []; } }
      } else if (m.res[i] === D.R.CROP) { m.res[i] = D.R.WHEAT; m.amt[i] = 1; }
      else continue;
      this.mapChanges.push(i); this.markDirty(x, y);
    }
    // weather
    this.rainTimer -= dt;
    if (this.rainTimer <= 0) {
      this.rain = !this.rain;
      this.rainTimer = this.rain ? 35 + Math.random() * 15 : 110 + Math.random() * 70;
    }

    for (const p of this.players) {
      for (const k in p.abilityCd) p.abilityCd[k] = Math.max(0, p.abilityCd[k] - dt);
      p.rush = Math.max(0, p.rush - dt);
    }

    for (const b of [...this.buildings.values()]) if (this.buildings.has(b.id)) this.updateBuilding(b, dt);
    this.updateCats(dt);
    for (const g of [...this.golems.values()]) this.updateGolem(g, dt);
    // every morning each tamed cat brings its owner a String
    const day = Math.floor(this.time / D.DAY_LENGTH);
    if (day !== this.day) {
      this.day = day;
      const gifts = new Map();
      for (const c of this.cats) if (c.owner >= 0 && this.players[c.owner]) gifts.set(c.owner, (gifts.get(c.owner) || 0) + 1);
      for (const [pid, n] of gifts) {
        this.players[pid].res.string = (this.players[pid].res.string || 0) + n;
        this.event(`Morning: your cat${n > 1 ? 's' : ''} brought you ${n} String.`, pid);
      }
    }
    for (let i = this.shells.length - 1; i >= 0; i--) {
      const sh = this.shells[i];
      sh.t -= dt;
      if (sh.t <= 0) { this.shells.splice(i, 1); this.blast(sh.x, sh.y, sh.power, sh.owner, sh.src); }
    }
    for (const u of [...this.units.values()]) if (this.units.has(u.id)) this.updateUnit(u, dt);
    for (const u of [...this.under.values()]) if (this.under.has(u.id)) this.updateUnderground(u, dt);
    this.separate(dt);
    this.updateObjectives(dt);
    if (this.tick % 10 === 0) this.recalcSupply();
    if (this.tick % 20 === 0) this.checkElimination();
  }

  speedOf(u) {
    const def = UNITS[u.type];
    let s = def.speed;
    const k = this.carrying(u);
    if (k && k !== 'sheep') s *= D.CARRIER_SPEED_MULT;
    if (u.slowT > 0) s *= 0.6;
    if (u.type === 'baby' && this.has(u.owner, 'jockeys')) s *= 1.4;   // riding a chicken
    const P = this.players[u.owner];
    if (P.rush > 0) s *= 1.5;
    const here = this.idx(Math.floor(u.x), Math.floor(u.y));
    if (u.boat && this.map.ground[here] === G.WATER) s *= 1.5;  // rowing beats walking
    if (this.map.res[here] === D.R.TREE && !UNITS[u.type].flying) s *= D.TREE_SLOW;   // pushing through a wood
    return s;
  }

  updateUnit(u, dt) {
    const def = UNITS[u.type];
    const P = this.players[u.owner];
    u.cd = Math.max(0, u.cd - dt);
    u.blinkCd = Math.max(0, u.blinkCd - dt);
    u.slowT = Math.max(0, u.slowT - dt);
    u.revealT = Math.max(0, u.revealT - dt);
    u.attacking = Math.max(0, u.attacking - dt);
    u.repath -= dt;
    u.moving = false;

    // --- environment: zombies burn in daylight, endermen are hurt by rain (1 HP/s, as in Minecraft).
    // Like real mobs they look for cover: underground in a mine, or next to their own buildings.
    const outside = this.dimOf(u.x, u.y) === 'over';   // no sun or rain in the Nether or the End
    // zombies burn only in direct sun: not at night, not in rain (as in Minecraft), never as husks
    const burn = outside && P.faction === 'zombie' && !this.isNight() && !this.rain && !this.has(u.owner, 'helmets') && !this.isHusk(u);
    const soak = outside && P.faction === 'ender' && this.rain && !this.has(u.owner, 'hoods');
    // Zombies: only real shade (a Roof overhead, or underground) stops the sun. Like in
    // Minecraft they stay on fire a few seconds after reaching shade. Endermen: rain.
    if (burn && !this.underRoof(u.x, u.y)) u.fireT = D.AFTERBURN;
    if (this.rain && outside && !this.underRoof(u.x, u.y)) u.fireT = 0;   // rain puts the fire out
    if (soak && !this.underRoof(u.x, u.y)) u.wetT = 0.6; else u.wetT = 0;   // (only a Roof keeps the rain off, as only a Roof shades from the sun)
    u.fireT = Math.max(0, (u.fireT || 0) - dt);
    u.wetT = Math.max(0, (u.wetT || 0) - dt);
    u.burning = u.fireT > 0 ? 1 : 0;
    u.wet = u.wetT > 0 ? 1 : 0;
    if ((u.burning || u.wet) && this.tick % 10 === 0) {
      this.damage(u, u.burning ? D.BURN_DPS / 2 : 0.5, null);
      if (!this.units.has(u.id)) return;
      // A player's orders are never overridden: only idle mobs go looking for cover.
      // (Computer players also pull hurt gatherers in.)
      const mayHide = u.order.k === 'idle' || (P.isAI && u.order.k === 'gather');
      if ((burn || soak) && mayHide && !(u.q && u.q.length)) this.seekShelter(u);
    }
    // --- creepers run from cats (unless brave)
    if (P.faction === 'creeper' && this.cats.length && u.order.k !== 'flee' && u.fuse < 0 && (this.tick + u.id) % 10 === 0 && !this.has(u.owner, 'courage')) {
      for (const c of this.cats) {
        const d = dist(u.x, u.y, c.x, c.y);
        if (d < D.CAT_SCARE) {
          const k = (D.CAT_SCARE + 3) / Math.max(0.5, d);
          const w = this.nearestWalkable(u.x + (u.x - c.x) * k, u.y + (u.y - c.y) * k, 4);
          const resume = u.order;
          u.order = { k: 'flee', t: 2.5, resume: resume.k === 'idle' ? null : resume };
          u.path = [];
          if (w) this.setDest(u, w.x + 0.5, w.y + 0.5);
          break;
        }
      }
    }
    // --- creeper fuse
    if (u.fuse >= 0) {
      u.fuse -= dt;
      u.revealT = 2;
      if (u.fuse <= 0) { this.explode(u); return; }
      return; // fusing creepers stand still
    }

    if (u.order.k === 'idle' && u.q && u.q.length && this.nextTask(u)) return;
    const o = u.order;
    if (o.k !== 'cobble') u.atGen = false;
    switch (o.k) {
      case 'idle': {
        u.scan -= dt;
        if (u.scan <= 0) {
          u.scan = 0.5;
          const t = this.acquire(u, D.AGGRO_RANGE);
          if (t) u.order = { k: 'attack', target: t.id, auto: true, hx: u.x, hy: u.y };
        }
        if (u.path.length) this.moveAlong(u, dt);
        break;
      }
      case 'move': {
        if (o.am) {
          u.scan -= dt;
          if (u.scan <= 0) {
            u.scan = 0.4;
            const t = this.acquire(u, D.AGGRO_RANGE);
            if (t) { u.order = { k: 'attack', target: t.id, resume: o }; u.path = []; break; }
          }
        }
        const arrived = this.moveAlong(u, dt);
        if (arrived) u.order = { k: 'idle' };
        break;
      }
      case 'attack': this.doAttack(u, def, dt); break;
      case 'tame': this.doTame(u, dt); break;
      case 'gather': this.doGather(u, dt); break;
      case 'return': this.doReturn(u, dt); break;
      case 'build': this.doBuild(u, dt); break;
      case 'pickup': this.doPickup(u, dt); break;
      case 'mine': this.doMine(u, dt); break;
      case 'cobble': this.doCobble(u, dt); break;
      case 'travel': this.doTravel(u, dt); break;
      case 'pour': this.doPour(u, dt); break;
      case 'plant': this.doPlant(u, dt); break;
      case 'haul': this.doHaul(u, dt); break;
      case 'blast': this.doBlast(u, dt); break;
      case 'flee': {
        o.t -= dt;
        this.moveAlong(u, dt);
        if (o.t <= 0) {
          u.order = o.resume || { k: 'idle' };
          u.path = []; u.repath = 0;
          if (u.order.k === 'move') this.setDest(u, u.order.x, u.order.y);
        }
        break;
      }
    }
  }

  // ---- planting
  canPlant(x, y) {
    if (!this.inb(x, y) || D.dimAt(x, y) !== 'over') return false;
    const i = this.idx(x, y), m = this.map, g = m.ground[i];
    if (g !== G.GRASS && g !== G.DIRT && g !== G.PODZOL && g !== G.FARMLAND) return false;
    return !m.res[i] && !m.block[i] && !this.occ[i];
  }
  doPlant(u, dt) {
    const o = u.order, plot = this.plots.get(o.plot);
    if (!plot || !plot.tiles.size) { if (plot) this.plots.delete(plot.id); u.order = { k: 'idle' }; u.path = []; return; }
    // the tile we're on is gone (planted by someone else, built over): pick the nearest free one
    if (o.ti === undefined || !plot.tiles.has(o.ti) || plot.claim.get(o.ti) !== u.id) {
      let best = -1, bd = Infinity;
      for (const i of plot.tiles) {
        const c = plot.claim.get(i);
        if (c && c !== u.id && this.units.get(c)?.order.plot === plot.id) continue;
        const d = dist(u.x, u.y, i % this.N + 0.5, ((i / this.N) | 0) + 0.5);
        if (d < bd) { bd = d; best = i; }
      }
      if (best < 0) { u.order = { k: 'idle' }; u.path = []; return; }   // the rest are taken by the others
      o.ti = best; o.gt = 0; plot.claim.set(best, u.id); u.path = []; u.repath = 0;
    }
    const x = o.ti % this.N, y = (o.ti / this.N) | 0;
    if (!this.canPlant(x, y)) { plot.tiles.delete(o.ti); plot.claim.delete(o.ti); o.ti = undefined; return; }
    if (dist(u.x, u.y, x + 0.5, y + 0.5) <= 1.1) {
      u.path = []; u.attacking = 0.2;
      u.face = Math.atan2(y + 0.5 - u.y, x + 0.5 - u.x);
      o.gt += dt;
      if (o.gt >= 0.8) {
        const m = this.map, i = o.ti;
        if (plot.kind === 'wheat') { m.res[i] = D.R.CROP; m.ground[i] = G.FARMLAND; }
        else m.res[i] = D.R.SAPLING;
        this.growing.set(i, this.time + D.PLANTS[plot.kind].grow * (0.85 + Math.random() * 0.3));
        this.mapChanges.push(i); this.markDirty(x, y);
        plot.tiles.delete(i); plot.claim.delete(i); o.ti = undefined;
      }
      return;
    }
    if (!u.path.length || u.repath <= 0) { this.setDest(u, x + 0.5, y + 0.5); u.repath = 2; }
    this.moveAlong(u, dt);
  }

  // ---- creepers: no picks, no axes. A blast breaks the node; whatever drops is carried home.
  blastsFor(u, rt) { return this.fac(u.owner) === 'creeper' && rt !== D.R.CHEST && rt !== D.R.BLAZE; }
  topItem(items) { let best = 0, bn = 0; for (const k in items) if (items[k] > bn) { bn = items[k]; best = k; } return best; }
  pileNear(x, y, r) {
    let best = null, bd = r;
    for (const p of this.piles.values()) { const d = dist(x, y, p.x, p.y); if (p.n > 0 && d <= bd) { bd = d; best = p; } }
    return best;
  }
  doHaul(u, dt) {
    const o = u.order;
    if (u.carry.n >= D.MINE_CARRY) { u.lastGather = { ...o }; u.order = { k: 'return' }; u.path = []; return; }
    // drops near the job (blasts land up to 10 tiles out, so look that far, and follow the work there)
    const p = this.pileNear(o.x + 0.5, o.y + 0.5, 6) || this.pileNear(o.x + 0.5, o.y + 0.5, 14);
    if (p && dist(p.x, p.y, o.x + 0.5, o.y + 0.5) > 6) { o.x = Math.floor(p.x); o.y = Math.floor(p.y); }
    if (p) {
      if (dist(u.x, u.y, p.x, p.y) <= 1.0) {
        u.path = []; u.attacking = 0.2;
        u.gt += dt;
        if (u.gt >= D.CREEPER_BLAST.pickup) {
          u.gt = 0;
          const k = this.topItem(p.items);
          p.items[k]--; p.n--; if (!p.items[k]) delete p.items[k];
          this.addCarry(u, k, 1);
          if (p.n <= 0) this.piles.delete(p.id);
        }
        return;
      }
      if (!u.path.length || u.repath <= 0) { this.setDest(u, p.x, p.y); u.repath = 2; }
      this.moveAlong(u, dt);
      return;
    }
    if (u.carry.n > 0) { u.lastGather = { ...o }; u.order = { k: 'return' }; u.path = []; return; }
    if (u.q && u.q.length) { u.order = { k: 'idle' }; this.nextTask(u); return; }
    if (!o.rt) { u.order = { k: 'idle' }; u.path = []; return; }
    // A crew works like a team: once the drops are all carried, it fires a volley, one blaster for
    // every four creepers, each at its own spot (so a big crew clears a wood several trees at a time),
    // and the other three of every four carry.
    let crew = 1, blasts = 0, waiting = 0;
    for (const v of this.units.values()) {
      if (v.owner !== u.owner || v === u) continue;
      const vo = v.order.k === 'return' && v.lastGather?.k === 'haul' ? v.lastGather : v.order;
      if (vo.k !== 'haul' && vo.k !== 'blast') continue;
      if (dist(vo.x, vo.y, o.x, o.y) > 12) continue;
      crew++;
      if (v.order.k === 'blast') blasts++;
      else if (v.order.k === 'haul' && !v.carry.n) waiting++;
    }
    // (in a crew of 4+, a new volley waits until 3 empty-handed carriers are back on site:
    // blowing up more than can be carried just loses creepers; once a volley starts, it fills up)
    const volley = Math.max(1, Math.floor(crew / 4));
    if (blasts >= volley || (crew >= 4 && blasts === 0 && waiting < 3)) {
      if (dist(u.x, u.y, o.x + 0.5, o.y + 0.5) > 3 && (!u.path.length || u.repath <= 0)) { const a = this.approachRect(u, o.x, o.y, 1); if (a) this.setDest(u, a.x, a.y); u.repath = 2; }
      if (u.path.length) this.moveAlong(u, dt);
      return;
    }
    // nothing left to carry and nobody lighting up: this one goes (even alone: the drops wait in a pile)
    // (computer players work in pairs and keep the carrier alive: it waits for its partner)
    if (this.players[u.owner].isAI && ![...this.units.values()].some(v => v !== u && v.owner === u.owner &&
      ((v.order.k === 'haul' && dist(v.order.x, v.order.y, o.x, o.y) <= 8) || (v.order.k === 'return' && v.lastGather?.k === 'haul' && dist(v.lastGather.x, v.lastGather.y, o.x, o.y) <= 8)))) { u.order = { k: 'idle' }; u.path = []; return; }
    // stand where the blast breaks the most (away from other blasts on their way)
    const n = this.bestBlastSpot(u, o.x, o.y, o.rt);
    if (!n) { u.order = { k: 'idle' }; u.path = []; return; }
    // the rest of a volley only goes where it breaks a good few trees; otherwise it stays to carry
    if (blasts > 0 && n.k < 4) {
      if (dist(u.x, u.y, o.x + 0.5, o.y + 0.5) > 3 && (!u.path.length || u.repath <= 0)) { const a = this.approachRect(u, o.x, o.y, 1); if (a) this.setDest(u, a.x, a.y); u.repath = 2; }
      if (u.path.length) this.moveAlong(u, dt);
      return;
    }
    u.order = { k: 'blast', x: n.x, y: n.y, rt: o.rt, spot: true, back: { k: 'haul', x: n.x, y: n.y, rt: o.rt } }; u.path = []; u.repath = 0;
  }
  blastRadius(u) { return UNITS[u.type].explode.power * (this.has(u.owner, 'charged') ? 2 : 1) * 2 * D.BLOCK; }
  nodesInBlast(x, y, rt, r) {
    let n = 0;
    for (let ty = Math.floor(y - r); ty <= Math.ceil(y + r); ty++) for (let tx = Math.floor(x - r); tx <= Math.ceil(x + r); tx++)
      if (this.inb(tx, ty) && this.map.res[this.idx(tx, ty)] === rt && dist(x, y, tx + 0.5, ty + 0.5) <= r) n++;
    return n;
  }
  // The standing spot within 10 tiles of (x, y) whose blast breaks the most nodes of this kind
  bestBlastSpot(u, x, y, rt) {
    const R = this.blastRadius(u), r = R - 0.75;   // count only trees it still breaks if it stops a little off the spot
    const pending = [];
    for (const v of this.units.values()) if (v.owner === u.owner && v !== u && v.order.k === 'blast') pending.push(v.order);
    let best = null, bs = -Infinity;
    // within 10 of the crew's target (its carriers look for drops within 14 tiles of it)
    for (let ty = y - 10; ty <= y + 10; ty++) for (let tx = x - 10; tx <= x + 10; tx++) {
      if (Math.hypot(tx - x, ty - y) > 10 || !this.walkable(tx, ty)) continue;
      if (pending.some(p => Math.hypot(p.x - tx, p.y - ty) < R * 1.6)) continue;
      const k = this.nodesInBlast(tx + 0.5, ty + 0.5, rt, r);
      if (!k) continue;
      const sc = k * 4 - Math.hypot(tx - x, ty - y) * 0.8;
      if (sc > bs) { bs = sc; best = { x: tx, y: ty, k }; }
    }
    return best;
  }
  doBlast(u, dt) {
    const o = u.order;
    if (o.spot ? !this.nodesInBlast(o.x + 0.5, o.y + 0.5, o.rt, this.blastRadius(u)) : this.map.res[this.idx(o.x, o.y)] !== o.rt) { u.order = { ...o.back }; return; }
    // a spot it can't get to in 10 s: blow up here if that still breaks something, else go back to carrying
    // (in a crowd it may not get onto the exact tile: after 8 s, 2 tiles off is close enough; after
    // 20 s it blows up where it is if that still breaks 3+ trees, else it goes back to carrying)
    if (o.spot && u.fuse < 0 && (o.age = (o.age || 0) + dt) > 8 && dist(u.x, u.y, o.x + 0.5, o.y + 0.5) > 0.7) {
      const k = this.nodesInBlast(u.x, u.y, o.rt, this.blastRadius(u));
      const here = (dist(u.x, u.y, o.x + 0.5, o.y + 0.5) <= 2 && k >= 1) || (o.age > 20 && k >= 3);
      if (here) { u.path = []; u.fuse = this.has(u.owner, 'shortFuse') ? 0.75 : UNITS[u.type].explode.fuse; u.revealT = 2; return; }
      if (o.age > 20) { u.order = { ...o.back }; return; }
    }
    if (o.spot ? dist(u.x, u.y, o.x + 0.5, o.y + 0.5) <= 0.7 : dist(u.x, u.y, o.x + 0.5, o.y + 0.5) <= 1.5) {
      u.path = [];
      // (off by a hair and nothing left in reach: don't waste the creeper)
      if (u.fuse < 0 && o.spot && !this.nodesInBlast(u.x, u.y, o.rt, this.blastRadius(u))) { u.order = { ...o.back }; return; }
      if (u.fuse < 0) { u.fuse = this.has(u.owner, 'shortFuse') ? 0.75 : UNITS[u.type].explode.fuse; u.revealT = 2; }
      return;
    }
    if (!u.path.length || u.repath <= 0) {
      const a = o.spot ? { x: o.x + 0.5, y: o.y + 0.5 } : this.approachRect(u, o.x, o.y, 1);
      if (!a) { u.order = { k: 'idle' }; return; }
      this.setDest(u, a.x, a.y); u.repath = 2;
    }
    this.moveAlong(u, dt);
  }
  // A creeper's blast breaks the resource nodes around it; a third of what breaks drops in a pile.
  blastNodes(x, y, power, owner) {
    const R0 = power * 2 * D.BLOCK, m = this.map, drops = {};
    let n = 0;
    for (let ty = Math.floor(y - R0); ty <= Math.ceil(y + R0); ty++) for (let tx = Math.floor(x - R0); tx <= Math.ceil(x + R0); tx++) {
      if (!this.inb(tx, ty) || dist(x, y, tx + 0.5, ty + 0.5) > R0) continue;
      const i = this.idx(tx, ty), rt = m.res[i], node = D.NODES[rt];
      if (!node || rt === D.R.CHEST || rt === D.R.BLAZE) continue;
      const take = rt === D.R.TREE ? m.amt[i] : Math.min(m.amt[i], D.CREEPER_BLAST.surfaceTake);
      m.amt[i] -= take;
      if (m.amt[i] <= 0) { m.res[i] = 0; this.growing.delete(i); this.mapChanges.push(i); this.markDirty(tx, ty); }
      // a felled tree (or crop) drops all of itself; broken stone and ore only a third, like a mine blast
      const chance = rt === D.R.TREE || rt === D.R.WHEAT ? 1 : D.CREEPER_BLAST.dropChance;
      for (let k = 0; k < take; k++) if (Math.random() < chance) { drops[node.item] = (drops[node.item] || 0) + 1; n++; }
    }
    // saplings and young crops just get blown away
    for (let ty = Math.floor(y - R0); ty <= Math.ceil(y + R0); ty++) for (let tx = Math.floor(x - R0); tx <= Math.ceil(x + R0); tx++) {
      if (!this.inb(tx, ty) || dist(x, y, tx + 0.5, ty + 0.5) > R0) continue;
      const i = this.idx(tx, ty);
      if (m.res[i] === D.R.SAPLING || m.res[i] === D.R.CROP) { m.res[i] = 0; this.growing.delete(i); this.mapChanges.push(i); this.markDirty(tx, ty); }
    }
    if (!n) return;
    let p = this.pileNear(x, y, 1.5);
    if (!p) {
      const w = this.walkable(Math.floor(x), Math.floor(y)) ? { x: Math.floor(x), y: Math.floor(y) } : this.nearestWalkable(x, y, 4);
      if (!w) return;
      p = { id: this.nextId++, x: w.x + 0.5, y: w.y + 0.5, items: {}, n: 0 };
      this.piles.set(p.id, p);
    }
    for (const k in drops) { p.items[k] = (p.items[k] || 0) + drops[k]; p.n += drops[k]; }
  }

  // Start the next queued task, if any. Returns true when one started.
  nextTask(u) {
    while (u.q && u.q.length) {
      const c = u.q.shift();
      const before = u.order;
      this.command(u.owner, { ...c, fromQueue: true });
      if (u.order !== before || !this.units.has(u.id)) return true;
    }
    return false;
  }

  // Buckets: walk next to a lava tile and pour water on it. It casts into obsidian
  // (banked like any haul once carried home) and the tile cools to stone.
  // With what 'lava' / 'water' it fills buckets instead (the pool stays as it is).
  doPour(u, dt) {
    const o = u.order;
    const what = o.what || 'obsidian';
    const want = what === 'water' ? G.WATER : G.LAVA;
    const i = this.idx(o.tx, o.ty);
    if (this.map.ground[i] !== want) {
      // this tile is done: the next lava tile nearby
      const n = this.findLava(Math.floor(u.x), Math.floor(u.y), 8, want);
      if (!n) { if (u.carry.n > 0) { u.order = { k: 'return' }; u.lastGather = null; u.path = []; } else u.order = { k: 'idle' }; return; }
      o.tx = n.x; o.ty = n.y; o.gt = 0; u.path = [];
      return;
    }
    if (dist(u.x, u.y, o.tx + 0.5, o.ty + 0.5) <= 1.6) {
      u.path = [];
      u.face = Math.atan2(o.ty + 0.5 - u.y, o.tx + 0.5 - u.x);
      o.gt = (o.gt || 0) + dt;
      if (o.gt >= (what === 'obsidian' ? 2.5 : 1.5) / this.gatherMult(u)) {
        o.gt = 0;
        if (what === 'obsidian') {
          this.map.ground[i] = G.STONE;
          this.mapChanges.push(i); this.markDirty(o.tx, o.ty);
          this.addCarry(u, 'obsidian', 1);
          this.fx.push(['steam', o.tx + 0.5, o.ty + 0.5]);
        } else this.addCarry(u, what + '_bucket', 1);
        const cap = what === 'obsidian' ? D.MINE_CARRY : D.BUCKET_CARRY;
        if (u.carry.n >= cap) { u.lastGather = { k: 'pour', what, tx: o.tx, ty: o.ty }; u.order = { k: 'return' }; u.path = []; }
      }
      return;
    }
    if (!u.path.length || u.repath <= 0) {
      // stand on a tile touching the lava (the one nearest to us)
      let w = null, wd = Infinity;
      for (const [ax, ay] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, 1], [1, -1], [-1, -1]]) {
        const x = o.tx + ax, y = o.ty + ay;
        if (!this.inb(x, y) || !this.walkable(x, y)) continue;
        const d = dist(u.x, u.y, x + 0.5, y + 0.5);
        if (d < wd) { wd = d; w = { x, y }; }
      }
      if (!w) {
        // out in open water (the ocean): fill up at the nearest shore we can walk to instead
        const n = this.findShore(u, o.tx, o.ty, want);
        if (n) { o.tx = n.x; o.ty = n.y; } else u.order = { k: 'idle' };
        return;
      }
      this.setDest(u, w.x + 0.5, w.y + 0.5); u.repath = 2;
    }
    this.moveAlong(u, dt);
  }
  // the water (or lava) tile nearest (tx,ty) that has dry land beside it which u can reach
  findShore(u, tx, ty, g, r = 24) {
    let best = null, bd = Infinity;
    for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) {
      const x = tx + dx, y = ty + dy;
      if (!this.inb(x, y) || this.map.ground[this.idx(x, y)] !== g) continue;
      const d = Math.hypot(dx, dy) + 0.3 * Math.hypot(x - u.x, y - u.y);
      if (d >= bd) continue;
      for (const [ax, ay] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const lx = x + ax, ly = y + ay;
        if (this.inb(lx, ly) && this.walkable(lx, ly) && this.sameSide(u.x, u.y, lx + 0.5, ly + 0.5)) { best = { x, y }; bd = d; break; }
      }
    }
    return best;
  }
  findLava(x, y, r, g = G.LAVA) {
    let best = null, bd = Infinity;
    for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) {
      const tx = x + dx, ty = y + dy;
      if (!this.inb(tx, ty) || this.map.ground[this.idx(tx, ty)] !== g) continue;
      // must touch walkable ground to be reachable
      let edge = false;
      for (const [ax, ay] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) if (this.inb(tx + ax, ty + ay) && this.walkable(tx + ax, ty + ay)) { edge = true; break; }
      if (!edge) continue;
      const d = dx * dx + dy * dy;
      if (d < bd) { bd = d; best = { x: tx, y: ty }; }
    }
    return best;
  }

  acquire(u, range) {
    const def = UNITS[u.type];
    let best = null, bd = Infinity;
    for (const t of this.units.values()) {
      if (t.owner === u.owner) continue;
      if (UNITS[t.type].flying && !def.ranged && !def.explode) continue; // melee can't hit fliers
      const d = dist(u.x, u.y, t.x, t.y);
      if (d > range || d >= bd) continue;
      if (this.hiddenFrom(t, u)) continue;
      bd = d; best = t;
    }
    if (def.prefersBuildings || !best) {
      for (const b of this.buildings.values()) {
        if (b.owner === u.owner) continue;
        const d = this.distToRect(u.x, u.y, b);
        if (d <= range && (def.prefersBuildings ? d < bd + 3 : d < bd)) { bd = d; best = b; }
      }
    }
    return best;
  }

  doAttack(u, def, dt) {
    const o = u.order;
    const t = this.entity(o.target);
    if (!t || t.hp <= 0 || t.owner === u.owner) {
      u.order = o.resume || { k: 'idle' };
      if (o.resume && o.resume.k === 'move') this.setDest(u, o.resume.x, o.resume.y);
      else u.path = [];
      return;
    }
    if (t.kind === 'u' && UNITS[t.type].flying && !def.ranged && !def.explode && !def.flying) {
      u.order = { k: 'idle' }; u.path = []; return;
    }
    // give up chasing hidden creepers / auto-targets that run away
    if (t.kind === 'u' && this.hiddenFrom(t, u) && o.auto) { u.order = { k: 'idle' }; u.path = []; return; }
    if (o.auto && dist(u.x, u.y, o.hx, o.hy) > 10) { u.order = { k: 'idle' }; this.setDest(u, o.hx, o.hy); return; }
    const d = this.distTo(u, t);
    const reach = def.range + (t.kind === 'u' ? (UNITS[t.type].big ? 0.5 : 0.15) : 0.35) + (def.big ? 0.4 : 0);
    if (d <= reach) {
      u.path = [];
      const c = t.kind === 'b' ? this.bcenter(t) : t;
      u.face = Math.atan2(c.y - u.y, c.x - u.x);
      if (def.explode) {
        u.fuse = this.has(u.owner, 'shortFuse') ? 0.75 : def.explode.fuse;
        u.revealT = 2;
        return;
      }
      if (u.cd <= 0) {
        u.cd = def.cd;
        u.attacking = 0.35;
        u.revealT = 2;
        let dmg = def.dmg;
        if (t.kind === 'b' && def.bldMult) dmg *= def.bldMult;
        if (def.ranged) this.fx.push(['shot', def.ranged, +u.x.toFixed(2), +u.y.toFixed(2), +c.x.toFixed(2), +c.y.toFixed(2)]);
        if (def.splash) {
          for (const v of [...this.units.values()]) {
            if (v.owner === u.owner) continue;
            if (dist(v.x, v.y, c.x, c.y) <= def.splash) this.damage(v, dmg, u);
          }
          if (t.kind === 'b') this.damage(t, dmg, u);
        } else {
          this.damage(t, dmg, u);
        }
        if (def.slowOnHit && t.kind === 'u' && t.hp > 0) t.slowT = 2;
      }
      return;
    }
    // chase
    if (u.repath <= 0 || !u.path.length) {
      if (t.kind === 'b') {
        const a = def.flying ? this.bcenter(t) : (this.approachRect(u, t.x, t.y, this.bw(t), this.bh(t)) || this.bcenter(t));
        this.setDest(u, a.x, a.y);
      } else this.setDest(u, t.x, t.y);
      u.repath = 0.8 + Math.random() * 0.4;
    }
    this.moveAlong(u, dt);
  }

  // Minecraft explosion: radius 2 x power blocks (= power tiles); damage
  // ((i^2 + i) / 2) x 7 x 2 x power + 1, where i falls from 1 at the centre to 0 at the edge.
  explode(u) {
    const ex = UNITS[u.type].explode;
    const power = ex.power * (this.has(u.owner, 'charged') ? 2 : 1);   // charged creepers: power 6
    const mining = u.order.k === 'blast';
    if (mining) this.blastNodes(u.x, u.y, power, u.owner);
    if (u.totem) {
      // Totem of Undying: the blast goes off, the creeper lives to do it again
      u.totem = 0; u.fuse = -1; u.hp = u.maxHp;
      if (mining) u.order = { ...u.order.back };
      this.blast(u.x, u.y, power, u.owner, u);
      this.fx.push(['totem', +u.x.toFixed(2), +u.y.toFixed(2)]);
      return;
    }
    this.units.delete(u.id); // remove first so it isn't hit by its own blast (and drops nothing)
    for (const k of D.CARRY_KEYS) {
      const o = this.objectives[k];
      if (o.holder === u.id) { o.holder = 0; o.x = u.x; o.y = u.y; }
    }
    this.blast(u.x, u.y, power, u.owner, u);
    this.recalcSupply();
  }
  // Minecraft explosion damage: (i^2 + i)/2 * 7 * 2 * power + 1, i = closeness (1 at the centre)
  blast(x, y, power, owner, attacker) {
    const radius = power * 2 * D.BLOCK;
    const hurt = d => { const i = Math.max(0, 1 - d / radius); return i > 0 ? ((i * i + i) / 2) * 7 * 2 * power + 1 : 0; };
    this.fx.push(['boom', +x.toFixed(2), +y.toFixed(2), radius]);
    for (const v of [...this.units.values()]) {
      if (v.owner === owner) continue;
      const dmg = hurt(dist(x, y, v.x, v.y));
      if (dmg > 0) this.damage(v, dmg, attacker);
    }
    for (const g of [...this.golems.values()]) {
      const dmg = hurt(dist(x, y, g.x, g.y));
      if (dmg > 0) this.damage(g, dmg, attacker);
    }
    for (const b of [...this.buildings.values()]) {
      if (b.owner === owner) continue;
      const dmg = hurt(this.distToRect(x, y, b)) * (b.mat ? D.MATERIALS[b.mat].blast : 1);   // stone and iron shrug off half a blast
      if (dmg > 0) this.damage(b, dmg * 1.5, attacker);
    }
  }

  // Move along the current path; returns true when arrived.
  moveAlong(u, dt) {
    const def = UNITS[u.type];
    // enderman blink
    if (def.blink && u.blinkCd <= 0 && u.dest) {
      const d = dist(u.x, u.y, u.dest.x, u.dest.y);
      if (d > 3.5) {
        const range = 8;
        const k = Math.min(range, d - 1) / d;
        const px = u.x + (u.dest.x - u.x) * k, py = u.y + (u.dest.y - u.y) * k;
        const w = this.nearestWalkable(px, py, 2);
        if (w) {
          this.fx.push(['blink', +u.x.toFixed(2), +u.y.toFixed(2), w.x + 0.5, w.y + 0.5]);
          u.x = w.x + 0.5; u.y = w.y + 0.5;
          u.blinkCd = 8;
          const dd = u.dest;
          this.setDest(u, dd.x, dd.y);
        }
      }
    }
    if (u.route && !(u.dest && u.routeDest && u.dest.x === u.routeDest.x && u.dest.y === u.routeDest.y)) { u.route = null; u.routeDest = null; }
    if (!u.path.length && u.route?.length) this.nextLeg(u);
    if (!u.path.length) {
      // ran out of route short of the goal (a leg that couldn't be planned): plan the whole trip again
      // rather than stopping in the middle of nowhere
      if (u.dest && !def.flying && Math.hypot(u.dest.x - u.x, u.dest.y - u.y) > 2.5 && (u.replans || 0) < 3) {
        u.replans = (u.replans || 0) + 1;
        u.route = null; u.routeDest = null;
        this.setDest(u, u.dest.x, u.dest.y);
        if (u.path.length) return false;
      }
      u.replans = 0;
      return true;
    }
    const sx = u.x, sy = u.y;
    const full = this.speedOf(u) * dt;
    let step = full;
    // look ahead for another mob in the way: idle friends step aside, anyone else gets walked around
    if (!def.flying) {
      const [wx, wy] = u.path[0];
      let dx = wx - u.x, dy = wy - u.y;
      const d = Math.hypot(dx, dy);
      if (d > 0.05) {
        dx /= d; dy /= d;
        const blk = this.blocker(u, dx, dy);
        if (blk) {
          const cross = dx * (blk.y - u.y) - dy * (blk.x - u.x);   // >0: blocker is on our left
          const side = Math.abs(cross) < 0.05 ? ((u.id & 1) ? 1 : -1) : (cross > 0 ? -1 : 1);
          if (blk.owner === u.owner && !blk.moving && !blk.path.length) {
            // ask the idle one to shuffle out of the lane
            this.nudge(blk, -dy * side * -1 * full * 0.9, dx * side * -1 * full * 0.9);
          }
          // sidestep: veer 55 degrees toward the free side
          const a = 0.96 * side;
          const vx = dx * Math.cos(a) - dy * Math.sin(a), vy = dx * Math.sin(a) + dy * Math.cos(a);
          const nx = u.x + vx * full * 0.8, ny = u.y + vy * full * 0.8;
          this._boat = !!u.boat; this._shy = this.catShy(u);
          const ok = this.walkable(Math.floor(nx), Math.floor(ny));
          this._boat = false; this._shy = false;
          if (ok) { u.x = nx; u.y = ny; u.face = Math.atan2(vy, vx); u.moving = true; step = 0; }
          else step = full * 0.3;
        }
      }
    }
    while (step > 0 && u.path.length) {
      const [wx, wy] = u.path[0];
      const dx = wx - u.x, dy = wy - u.y;
      const d = Math.hypot(dx, dy);
      // in-between waypoints only need to be passed near: in a crowd nobody hits the exact spot
      // (that goes for the end of each leg of a long route too)
      if ((u.path.length > 1 || u.route?.length) && d < 0.7) { u.path.shift(); if (!u.path.length && u.route?.length) this.nextLeg(u); continue; }
      const k = Math.min(1, step / d), nx = u.x + dx * k, ny = u.y + dy * k;
      if (d <= step) {
        u.x = wx; u.y = wy; u.path.shift(); step -= d; u.replans = 0;
        if (!u.path.length && u.route?.length) this.nextLeg(u);
      } else {
        u.x = nx; u.y = ny; step = 0;
        u.face = Math.atan2(dy, dx);
      }
      u.moving = true;
    }
    // stuck: not getting any closer to the next waypoint for a while -> find a new way around
    const wp = u.path[0];
    if (wp) {
      const dw = Math.hypot(wp[0] - u.x, wp[1] - u.y);
      if (u.wpRef !== wp) { u.wpRef = wp; u.wpBest = dw; u.blockT = 0; }
      else if (dw < u.wpBest - 0.05) { u.wpBest = dw; u.blockT = Math.max(0, (u.blockT || 0) - dt * 2); }
      else u.blockT = (u.blockT || 0) + dt;
    }
    // nearly there but boxed in by others who got there first: that's close enough
    if (!u.route?.length && u.dest && u.blockT > 1.5 && Math.hypot(u.dest.x - u.x, u.dest.y - u.y) < 3) { u.path = []; u.blockT = 0; u.wpRef = null; u.nearT = this.time; return true; }
    if (u.path.length === 1 && u.blockT > 1.0) {
      const [wx, wy] = u.path[0];
      if (!u.route?.length && Math.hypot(wx - u.x, wy - u.y) < 2.5) { u.path = []; u.blockT = 0; u.wpRef = null; u.nearT = this.time; return true; }
      // a waypoint partway along a long route, jammed by someone on the same road: take the next leg
      if (u.route?.length && Math.hypot(wx - u.x, wy - u.y) < 2) { u.path = []; u.blockT = 0; u.wpRef = null; this.nextLeg(u); }
    }
    if (u.blockT > 1.5 && u.dest) {
      u.blockT = 0; u.wpRef = null;
      this._avoidUnits = u;
      this._standing = new Set();
      for (const o of this.units.values()) if (o !== u && !o.moving && Math.hypot(o.x - u.x, o.y - u.y) < 6) {
        const ti = this.idx(Math.floor(o.x), Math.floor(o.y));
        if (Math.floor(o.x) !== Math.floor(u.dest.x) || Math.floor(o.y) !== Math.floor(u.dest.y)) this._standing.add(ti);
      }
      this._standing.delete(this.idx(Math.floor(u.x), Math.floor(u.y)));
      // re-plan just the current leg (the long route stays)
      const tgt = u.route?.length ? u.legTarget : u.dest;
      if (tgt) {
        this._boat = !!u.boat; this._shy = this.catShy(u);
        const p = this.findPath(Math.floor(u.x), Math.floor(u.y), Math.floor(tgt.x ?? tgt[0]), Math.floor(tgt.y ?? tgt[1]));
        this._boat = false; this._shy = false;
        if (p.length) { if (!u.route?.length) p[p.length - 1] = [u.dest.x, u.dest.y]; u.path = p; }
      }
      this._standing = null;
      this._avoidUnits = null;
    }
    return u.path.length === 0 && !u.route?.length;
  }

  // the nearest ground mob standing in u's way along direction (dx, dy)
  blocker(u, dx, dy) {
    const ru = UNITS[u.type].big ? 0.55 : 0.3;
    let best = null, bd = Infinity;
    for (const o of this.units.values()) {
      if (o === u || UNITS[o.type].flying) continue;
      const ox = o.x - u.x, oy = o.y - u.y;
      if (Math.abs(ox) > 1.3 || Math.abs(oy) > 1.3) continue;
      const along = ox * dx + oy * dy;
      if (along <= 0.05) continue;
      const lat = Math.abs(ox * -dy + oy * dx);
      const r = ru + (UNITS[o.type].big ? 0.55 : 0.3);
      if (lat > r * 0.9 || along > r + 0.35) continue;
      // two mobs walking the same way at the same pace aren't blocking each other
      if (o.moving && o.path.length) { const [pwx, pwy] = o.path[0]; const ol = Math.hypot(pwx - o.x, pwy - o.y) || 1; if (((pwx - o.x) * dx + (pwy - o.y) * dy) / ol > 0.7) continue; }
      if (along < bd) { bd = along; best = o; }
    }
    return best;
  }
  separate(dt) {
    const arr = [...this.units.values()];
    const n = arr.length;
    for (let i = 0; i < n; i++) {
      const a = arr[i];
      const da = UNITS[a.type];
      if (da.flying) continue;
      const ra = da.big ? 0.55 : 0.3;
      for (let j = i + 1; j < n; j++) {
        const b = arr[j];
        const db = UNITS[b.type];
        if (db.flying) continue;
        const dx = b.x - a.x, dy = b.y - a.y;
        if (Math.abs(dx) > 1.2 || Math.abs(dy) > 1.2) continue;
        const rb = db.big ? 0.55 : 0.3;
        const d = Math.hypot(dx, dy) || 0.01;
        const min = ra + rb;
        if (d < min) {
          const push = (min - d) * 0.35;
          const nx = dx / d, ny = dy / d;
          // moving units push idle ones more than each other
          const wa = a.moving && !b.moving ? 0.2 : b.moving && !a.moving ? 0.8 : 0.5;
          this.nudge(a, -nx * push * (1 - wa) * 2, -ny * push * (1 - wa) * 2);
          this.nudge(b, nx * push * wa * 2, ny * push * wa * 2);
        }
      }
    }
  }
  nudge(u, dx, dy) {
    const nx = u.x + dx, ny = u.y + dy;
    // pushed against a wall: slide along it rather than not moving at all
    if (this.freeAt(nx, ny, u)) { u.x = nx; u.y = ny; }
    else if (this.freeAt(nx, u.y, u)) u.x = nx;
    else if (this.freeAt(u.x, ny, u)) u.y = ny;
  }
  // is there room for u's body here? (a small box, a bit narrower than the mob, so doorways still fit)
  freeAt(x, y, u) {
    this._boat = !!u?.boat;
    const r = 0.18;
    const ok = this.walkable(Math.floor(x - r), Math.floor(y - r)) && this.walkable(Math.floor(x + r), Math.floor(y - r)) &&
      this.walkable(Math.floor(x - r), Math.floor(y + r)) && this.walkable(Math.floor(x + r), Math.floor(y + r));
    this._boat = false; this._shy = false;
    return ok;
  }

  // -------------------------------------------------------------------------
  // Workers
  // -------------------------------------------------------------------------
  findNode(x, y, rt, maxR = 10, u = null) {
    let best = null, bd = Infinity;
    const N = this.N, m = this.map;
    // nodes another mob is already working count as further away, so gatherers spread out
    const taken = new Set();
    if (u) for (const o of this.units.values()) if (o !== u && o.owner === u.owner && o.order.k === 'gather') taken.add(o.order.y * N + o.order.x);
    for (let yy = Math.max(0, y - maxR); yy <= Math.min(N - 1, y + maxR); yy++)
      for (let xx = Math.max(0, x - maxR); xx <= Math.min(N - 1, x + maxR); xx++) {
        if (m.res[this.idx(xx, yy)] !== rt) continue;
        // must have at least one walkable neighbour
        let open = false;
        for (let dy = -1; dy <= 1 && !open; dy++) for (let dx = -1; dx <= 1; dx++) if ((dx || dy) && this.walkable(xx + dx, yy + dy)) { open = true; break; }
        if (!open) continue;
        const d = Math.hypot(xx - x, yy - y) + (taken.has(yy * N + xx) ? 3 : 0);
        if (d < bd) { bd = d; best = { x: xx, y: yy }; }
      }
    return best;
  }

  doGather(u, dt) {
    const o = u.order;
    if (this.blastsFor(u, o.rt)) { u.order = { k: 'haul', x: o.x, y: o.y, rt: o.rt }; return; }
    const node = D.NODES[o.rt];
    // Endermen mine everything with Silk Touch: ore comes out as ore blocks that need smelting
    const key = this.players[u.owner].faction === 'ender' && node.silk ? node.silk : node.item;
    // loot chests hand out mixed items; everything else is one item at a time
    if (u.carry.n >= node.cap || (!node.loot && u.carry.n > 0 && !u.carry.items[key])) {
      u.lastGather = { ...o }; u.order = { k: 'return' }; u.path = []; u.repath = 0; return;
    }
    const i = this.idx(o.x, o.y);
    if (this.map.res[i] !== o.rt) {
      // that one's used up: with tasks queued, bank what we have and move on to them
      if (u.q && u.q.length) {
        if (u.carry.n > 0) { u.lastGather = null; u.order = { k: 'return' }; u.path = []; }
        else { u.order = { k: 'idle' }; this.nextTask(u); }
        return;
      }
      // otherwise pick the closest one of the same kind
      const n = this.findNode(Math.floor(u.x), Math.floor(u.y), o.rt, 16, u);
      if (!n) {
        if (u.carry.n > 0) { u.lastGather = null; u.order = { k: 'return' }; } else u.order = { k: 'idle' };
        u.path = []; return;
      }
      o.x = n.x; o.y = n.y; u.path = []; u.repath = 0;
      return;
    }
    const d = dist(u.x, u.y, o.x + 0.5, o.y + 0.5);
    if (d <= 1.25 || (d <= 2.3 && this.time - (u.nearT ?? -9) < 3)) {
      u.path = []; u.stuck = 0;
      u.face = Math.atan2(o.y + 0.5 - u.y, o.x + 0.5 - u.x);
      u.gt += dt;
      u.attacking = 0.2;
      if (u.gt >= node.time / this.gatherMult(u)) {
        u.gt = 0;
        this.addCarry(u, node.loot ? this.rollLoot(node.loot) : key, 1);
        this.map.amt[i]--;
        if (this.map.amt[i] <= 0) {
          this.map.res[i] = 0;
          this.mapChanges.push(i); this.markDirty(i % this.N, (i / this.N) | 0);
        }
      }
      return;
    }
    if (!u.path.length || u.repath <= 0) {
      if (u.stuck > 3) {
        // can't get there: work the nearest one on the way (the trees in front of it), else another close by
        const n = this.nodeOnTheWay(u, o.x, o.y, o.rt) || this.findNodeExcluding(o.x, o.y, o.rt, u);
        if (n) { o.x = n.x; o.y = n.y; u.stuck = 0; } else { u.lastGather = null; u.order = u.carry.n > 0 ? { k: 'return' } : { k: 'idle' }; u.path = []; return; }
      }
      const a = this.approachRect(u, o.x, o.y, 1);
      if (!a) { u.stuck++; u.repath = 0.5; return; }
      this.setDest(u, a.x, a.y);
      u.repath = 2;
      u.stuck++;
    }
    if (this.moveAlong(u, dt) && dist(u.x, u.y, o.x + 0.5, o.y + 0.5) > 1.25) u.repath = Math.min(u.repath, 0.1);
  }
  rollLoot(table) {
    let tot = 0; for (const [, w] of table) tot += w;
    let r = Math.random() * tot;
    for (const [item, w] of table) { r -= w; if (r <= 0) return item; }
    return table[0][0];
  }
  // Where u can actually get on the way to (x, y), and the closest node of that kind from there
  nodeOnTheWay(u, x, y, rt) {
    this._boat = !!u.boat; this._shy = this.catShy(u);
    const p = this.findPath(Math.floor(u.x), Math.floor(u.y), x, y, 8000, false);
    this._boat = false; this._shy = false;
    const end = p.length ? p[p.length - 1] : [u.x, u.y];
    if (Math.hypot(end[0] - x - 0.5, end[1] - y - 0.5) < 1.6) return null;   // it's reachable: just crowded
    let best = null, bd = Infinity;
    const ex = Math.floor(end[0]), ey = Math.floor(end[1]);
    for (let yy = ey - 6; yy <= ey + 6; yy++) for (let xx = ex - 6; xx <= ex + 6; xx++) {
      if (!this.inb(xx, yy) || (xx === x && yy === y) || this.map.res[this.idx(xx, yy)] !== rt) continue;
      if (!this.approachRect(u, xx, yy, 1)) continue;
      const d = Math.hypot(xx - end[0], yy - end[1]) + Math.hypot(xx - x, yy - y) * 0.3;
      if (d < bd) { bd = d; best = { x: xx, y: yy }; }
    }
    return best;
  }
  findNodeExcluding(x, y, rt, u) {
    let best = null, bd = Infinity;
    for (let yy = Math.max(0, y - 8); yy <= Math.min(this.N - 1, y + 8); yy++)
      for (let xx = Math.max(0, x - 8); xx <= Math.min(this.N - 1, x + 8); xx++) {
        if ((xx === x && yy === y) || this.map.res[this.idx(xx, yy)] !== rt) continue;
        const d = Math.hypot(xx - u.x, yy - u.y) + Math.random() * 2;
        if (d < bd) { bd = d; best = { x: xx, y: yy }; }
      }
    return best;
  }

  // -------------------------------------------------------------------------
  // Carrying, mining
  // -------------------------------------------------------------------------
  addCarry(u, item, n) { u.carry.items[item] = (u.carry.items[item] || 0) + n; u.carry.n += n; }
  carryTop(u) {
    let best = 0, bn = 0;
    for (const k in u.carry.items) if (u.carry.items[k] > bn) { bn = u.carry.items[k]; best = k; }
    return best;
  }
  gatherMult(u) { return (this.players[u.owner].faction === 'ender' ? D.ENDER_GATHER_MULT : 1) * (this.has(u.owner, 'efficiency') ? 4 / 3 : 1); }
  chunkOf(x, y) { return Math.floor(y / D.CHUNK) * this.map.cn + Math.floor(x / D.CHUNK); }
  chunkLeft(ci) { const c = this.map.chunks[ci]; return c.total - c.mined; }
  // The chunk a mine is currently working: its own chunk until that is 100%
  // mined, then the nearest unfinished chunk reachable through mined-out ones.
  mineFace(b) {
    const cn = this.map.cn;
    const c0 = this.chunkOf(b.x + BUILDINGS[b.type].size / 2, b.y + BUILDINGS[b.type].size / 2);
    if (this.chunkLeft(c0) > 0) return { ci: c0, d: 0 };
    const dist = new Map([[c0, 0]]);
    const q = [c0];
    let best = null;
    while (q.length) {
      const ci = q.shift();
      const d = dist.get(ci);
      if (best && d >= best.d) break;
      const cx = ci % cn, cy = (ci / cn) | 0;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const nx = cx + dx, ny = cy + dy;
        if (nx < 0 || ny < 0 || nx >= cn || ny >= cn) continue;
        const ni = ny * cn + nx;
        if (dist.has(ni) || this.map.chunks[ni].void) continue;
        dist.set(ni, d + 1);
        if (this.chunkLeft(ni) > 0) { if (!best || this.chunkLeft(ni) > this.chunkLeft(best.ci)) best = { ci: ni, d: d + 1 }; }
        else q.push(ni);
      }
    }
    return best;
  }
  // tiles walked underground from the shaft to the working face
  tunnelTiles(d) { return d * D.CHUNK + 3; }
  // dig one block out of a chunk: upper layer first, then the deep layer
  digBlock(ci) {
    const c = this.map.chunks[ci];
    if (c.mined >= c.total) return null;
    let L = c.upper, n = 0;
    for (const k in L) n += L[k];
    if (n === 0) { L = c.deep; n = 0; for (const k in L) n += L[k]; }
    if (n === 0) return null;
    let r = Math.random() * n, pick = 'stone';
    for (const k in L) { r -= L[k]; if (r < 0) { pick = k; break; } }
    L[pick]--;
    c.mined++;
    this.chunkChanges.add(ci);
    this.chunksDirty = true;
    if (c.mined >= c.total) {
      const cn = this.map.cn;
      for (const b of this.buildings.values()) if (BUILDINGS[b.type].mine && b.mineFace === ci)
        this.event(`Chunk ${ci % cn},${(ci / cn) | 0} is 100% mined. Your miners must tunnel to the next chunk.`, b.owner, true);
    }
    return pick;
  }
  blockDrops(type, silk, pid) {
    const out = [];
    const T = D.BLOCK_DROPS[type];
    if (T.pick && !this.has(pid, T.pick)) return out;   // e.g. obsidian without a diamond pickaxe
    for (const [item, lo, hi] of D.BLOCK_DROPS[type][silk ? 'silk' : 'normal']) out.push([item, lo + Math.floor(Math.random() * (hi - lo + 1))]);
    return out;
  }

  // On the surface: walk to the mine, then climb down.
  doMine(u, dt) {
    const b = this.buildings.get(u.order.bid);
    if (!b || !b.done || b.owner !== u.owner) { u.order = { k: 'idle' }; u.lastGather = null; return; }
    if (u.carry.n > 0) { u.order = { k: 'return' }; u.lastGather = { k: 'mine', bid: b.id }; u.path = []; return; }
    if (this.distToRect(u.x, u.y, b) <= 1.0) {
      const f = this.mineFace(b);
      if (!f) { this.event(`Your ${BUILDINGS[b.type].name} is completely mined out.`, u.owner, true); u.order = { k: 'idle' }; u.lastGather = null; return; }
      b.mineFace = f.ci;
      this.units.delete(u.id);
      this.under.set(u.id, u);
      u.path = []; u.moving = false;
      u.ug = { bid: b.id, ph: 'down', t: D.MINE_ENTER_TIME + this.tunnelTiles(f.d) / this.speedOf(u), d: f.d, blocks: 0, gt: 0 };
      return;
    }
    if (!u.path.length || u.repath <= 0) {
      const a = this.approachRect(u, b.x, b.y, BUILDINGS[b.type].size) || this.bcenter(b);
      this.setDest(u, a.x, a.y); u.repath = 2;
    }
    this.moveAlong(u, dt);
  }

  surface(u, b) {
    this.under.delete(u.id);
    u.ug = null;
    const c = b ? this.bcenter(b) : { x: u.x, y: u.y };
    const p = this.nearestWalkable(Math.floor(c.x), Math.floor(c.y + (b ? BUILDINGS[b.type].size / 2 + 0.5 : 0)), 8) || { x: Math.floor(c.x), y: Math.floor(c.y) };
    u.x = p.x + 0.5; u.y = p.y + 0.5;
    this.units.set(u.id, u);
    if (b) { u.lastGather = { k: 'mine', bid: b.id }; u.order = u.carry.n > 0 ? { k: 'return' } : { k: 'mine', bid: b.id }; }
    else { u.order = u.carry.n > 0 ? { k: 'return' } : { k: 'idle' }; }
    u.path = []; u.repath = 0;
  }

  updateUnderground(u, dt) {
    const g = u.ug;
    const b = this.buildings.get(g.bid);
    if (!b) { this.surface(u, null); return; } // mine destroyed: scramble out
    const fac = this.players[u.owner].faction;
    const speed = this.speedOf(u);
    if (g.ph === 'down') { g.t -= dt; if (g.t <= 0) g.ph = 'dig'; return; }
    if (g.ph === 'up') { g.t -= dt; if (g.t <= 0) this.surface(u, b); return; }
    const goUp = () => { g.ph = 'up'; g.t = D.MINE_ENTER_TIME + this.tunnelTiles(g.d) / speed; };
    // keep the face current; if it moved further away, walk on to it
    const f = this.mineFace(b);
    if (!f) { goUp(); return; }
    if (f.d > g.d) { g.ph = 'down'; g.t = this.tunnelTiles(f.d - g.d) / speed; g.d = f.d; b.mineFace = f.ci; return; }
    b.mineFace = f.ci;
    b.mine ||= { loose: {}, looseN: 0, blaster: 0 };
    const M = b.mine;
    if (fac === 'creeper') {
      // haul loose drops left by the last blast
      if (M.looseN > 0) {
        g.gt += dt;
        if (g.gt >= D.CREEPER_BLAST.pickup) {
          g.gt = 0;
          const k = Object.keys(M.loose).find(x => M.loose[x] > 0);
          M.loose[k]--; M.looseN--;
          this.addCarry(u, k, 1);
          if (u.carry.n >= D.MINE_CARRY) goUp();
        }
        return;
      }
      if (u.carry.n > 0) { goUp(); return; }
      // nothing to haul: if nobody is already blasting, this one lights its fuse
      if (!M.blaster || !this.under.has(M.blaster)) { M.blaster = u.id; g.fuse = 1.5; }
      if (M.blaster === u.id) {
        g.fuse -= dt;
        if (g.fuse <= 0) {
          let got = 0;
          for (let k = 0; k < D.CREEPER_BLAST.blocks; k++) {
            const face = this.mineFace(b);
            if (!face) break;
            const t = this.digBlock(face.ci);
            if (!t) continue;
            // obsidian shrugs off the blast; with diamond pickaxes the haulers dig it out whole
            if (t === 'obsidian') { if (this.has(u.owner, 'diamondPick')) { M.loose.obsidian = (M.loose.obsidian || 0) + 1; M.looseN++; } continue; }
            if (Math.random() >= D.CREEPER_BLAST.dropChance) continue;
            for (const [item, n] of this.blockDrops(t, false, u.owner)) { M.loose[item] = (M.loose[item] || 0) + n; M.looseN += n; got += n; }
          }
          M.blaster = 0;
          if (u.totem) { u.totem = 0; u.hp = u.maxHp; this.fx.push(['totem', +this.bcenter(b).x.toFixed(2), +this.bcenter(b).y.toFixed(2)]); }
          else this.under.delete(u.id);
          const c = this.bcenter(b);
          this.fx.push(['boom', +c.x.toFixed(2), +c.y.toFixed(2), 0.8]);
          this.recalcSupply();
        }
      }
      return;
    }
    // Zombies dig normally; Endermen dig twice as fast but with silk touch
    const silk = fac === 'ender';
    if (!g.cur) { g.cur = this.digBlock(f.ci); g.gt = 0; if (!g.cur) return; }
    g.gt += dt;
    if (g.gt >= D.BLOCK_DROPS[g.cur].time / (this.gatherMult(u) * (this.has(u.owner, 'diamondPick') ? 1.5 : 1))) {
      for (const [item, n] of this.blockDrops(g.cur, silk, u.owner)) this.addCarry(u, item, n);
      g.cur = null; g.blocks++;
      if (g.blocks >= D.MINE_CARRY) goUp();
    }
  }

  seekShelter(u) {
    {
      // buildings don't keep off sun or rain: head for a Roof or down a mine (if one is near)
      if (u.order.k === 'gather' && u.hp > u.maxHp * 0.5) return;   // (AI) keep working until it hurts
      const P = this.players[u.owner];
      let roof = null, rd = 40;
      for (const b of this.buildings.values()) {
        if (!b.done || !BUILDINGS[b.type].roof || b.owner !== u.owner) continue;   // (your own roofs: not into the enemy's base)
        const d = this.distToRect(u.x, u.y, b);
        if (d < rd) { rd = d; roof = b; }
      }
      let mine = null, md = 40;
      // only computer players send mobs down a mine for cover (it changes their job)
      if (UNITS[u.type].worker && P.isAI) for (const b of this.buildings.values()) {
        if (b.owner !== u.owner || !b.done || !BUILDINGS[b.type].mine || !this.mineFace(b)) continue;
        const d = this.distToRect(u.x, u.y, b);
        if (d < md) { md = d; mine = b; }
      }
      if (mine && md <= rd) { u.order = { k: 'mine', bid: mine.id }; u.lastGather = { k: 'mine', bid: mine.id }; u.path = []; u.repath = 0; return; }
      if (roof) { const c = this.bcenter(roof); u.order = { k: 'move', x: c.x, y: c.y }; this.setDest(u, c.x, c.y); }
      return;
    }
  }

  // Endermen mine cobblestone at a generator (2 at a time)
  doCobble(u, dt) {
    const b = this.buildings.get(u.order.bid);
    if (!b || !b.done || b.owner !== u.owner) { u.order = { k: 'idle' }; u.lastGather = null; return; }
    if (u.carry.n >= D.MINE_CARRY) { u.order = { k: 'return' }; u.lastGather = { k: 'cobble', bid: b.id }; u.path = []; u.atGen = false; return; }
    if (this.distToRect(u.x, u.y, b) <= 1.0) {
      u.path = [];
      if (!u.atGen) {
        let busy = 0;
        for (const v of this.units.values()) if (v.atGen && v.order.bid === b.id) busy++;
        if (busy >= 2) return; // wait for a free side
        u.atGen = true;
      }
      const c = this.bcenter(b);
      u.face = Math.atan2(c.y - u.y, c.x - u.x);
      u.attacking = 0.2;
      u.gt += dt;
      if (u.gt >= D.COBBLEGEN_TIME / this.gatherMult(u)) { u.gt = 0; this.addCarry(u, 'cobblestone', 1); }
      return;
    }
    u.atGen = false;
    if (!u.path.length || u.repath <= 0) {
      const a = this.approachRect(u, b.x, b.y, BUILDINGS[b.type].size) || this.bcenter(b);
      this.setDest(u, a.x, a.y); u.repath = 2;
    }
    this.moveAlong(u, dt);
  }

  // Where an order is aimed (null: nowhere in particular)
  orderPoint(o) {
    if (o.x !== undefined) return { x: o.x, y: o.y };
    if (o.tx !== undefined) return { x: o.tx, y: o.ty };
    const id = o.target ?? o.plot ?? (o.k === 'mine' ? o.bid : undefined);
    if (id !== undefined) {
      const b = this.buildings.get(id); if (b) return this.bcenter(b);
      const e = this.units.get(id) || this.golems.get(id); return e ? { x: e.x, y: e.y } : null;
    }
    if (o.obj) { const ob = this.objectives[o.obj], h = ob?.holder && this.units.get(ob.holder); return h ? { x: h.x, y: h.y } : ob ? { x: ob.x, y: ob.y } : null; }
    return null;
  }
  // The portal to take from one dimension toward another: { bid } (a Nether portal) or { gate } (the End's)
  portalRoute(pid, from, to) {
    if (from === to) return null;
    if (to === 'end' || from === 'end') {
      if (from === 'nether') return this.portalRoute(pid, 'nether', 'over');   // (the End is reached from the Overworld)
      if (from === 'end') return { gate: 'exit' };
      const g = this.gates.stronghold;
      return g.active || this.canAfford(pid, D.EYES_COST) ? { gate: 'stronghold' } : null;
    }
    let best = null, bd = Infinity;
    for (const b of this.buildings.values()) {
      if (!BUILDINGS[b.type].portal || !b.done || !b.link || this.dimOf(b.x, b.y) !== from) continue;
      const d = b.owner === pid ? 0 : 1;   // (your own portals first; anyone's will do)
      if (d < bd) { bd = d; best = b; }
    }
    return best ? { bid: best.id } : null;
  }
  // If u's order is aimed into another dimension, send it to a portal first (the order resumes on the
  // far side). Returns a message when there's no way there.
  routeOrder(u) {
    const o = u.order;
    if (!o || o.k === 'idle' || o.k === 'travel' || o.k === 'flee') return null;
    const p = this.orderPoint(o);
    if (!p) return null;
    const from = this.dimOf(u.x, u.y), to = this.dimOf(p.x, p.y);
    if (!from || !to || from === to) return null;
    const r = this.portalRoute(u.owner, from, to);
    if (!r) {
      u.order = { k: 'idle' }; u.path = [];
      return to === 'end' ? 'No way to the End yet: its portal (at the stronghold) needs 12 Eyes of Ender, made from 12 Ender Pearls and 6 Blaze Rods.'
        : to === 'nether' ? 'No way to the Nether yet: build a Nether Portal first (10 lava buckets and 1 water bucket, after Buckets research).'
        : 'No portal back to the Overworld from here.';
    }
    u.order = { k: 'travel', ...r, then: o }; u.path = []; u.repath = 0;
    return null;
  }

  // Walk into a portal and come out of its partner
  doTravel(u, dt) {
    const o = u.order;
    let rx, ry, size, dest = null;
    if (o.bid) {
      const b = this.buildings.get(o.bid);
      if (!b || !b.done) { u.order = { k: 'idle' }; return; }
      rx = b.x; ry = b.y; size = BUILDINGS[b.type].size;
    } else {
      const g = this.gates[o.gate];
      rx = g.x - 1; ry = g.y - 1; size = 3;
    }
    const d = Math.hypot(Math.max(rx - u.x, 0, u.x - (rx + size)), Math.max(ry - u.y, 0, u.y - (ry + size)));
    if (d > 1.1) {
      if (!u.path.length || u.repath <= 0) { const a = this.approachRect(u, rx, ry, size) || { x: rx + size / 2, y: ry + size / 2 }; this.setDest(u, a.x, a.y); u.repath = 2; }
      this.moveAlong(u, dt);
      return;
    }
    if (o.bid) {
      const b = this.buildings.get(o.bid), p = b.link && this.buildings.get(b.link);
      if (!p) { u.order = { k: 'idle' }; return; }
      dest = this.approachRect(u, p.x, p.y, 2) || this.nearestWalkable(p.x + 1, p.y + 2.5, 5);
      if (dest && dest.x % 1 === 0) dest = { x: dest.x + 0.5, y: dest.y + 0.5 };
    } else {
      const g = this.gates[o.gate];
      if (!g.active) {
        if (!this.canAfford(u.owner, D.EYES_COST)) { this.event('The End portal needs 12 Eyes of Ender: 12 Ender Pearls and 6 Blaze Rods.', u.owner, true); u.order = { k: 'idle' }; return; }
        this.pay(u.owner, D.EYES_COST);
        g.active = true;
        this.event(`${this.players[u.owner].name} filled the End portal with Eyes of Ender. The way to the End is open!`);
      }
      const F = this.map.features;
      const tgt = o.gate === 'stronghold' ? F.endArrive : { x: F.stronghold.x, y: F.stronghold.y + 2 };
      const w = this.nearestWalkable(tgt.x, tgt.y, 4);
      dest = w && { x: w.x + 0.5 + (Math.random() - 0.5) * 0.4, y: w.y + 0.5 + (Math.random() - 0.5) * 0.4 };
    }
    if (!dest) { u.order = { k: 'idle' }; return; }
    this.fx.push(['blink', +u.x.toFixed(2), +u.y.toFixed(2), +dest.x.toFixed(2), +dest.y.toFixed(2)]);
    u.x = dest.x; u.y = dest.y; u.path = []; u.order = { k: 'idle' };
    if (o.then) {
      // carry on with what it was sent to do (another portal first, if that's still another dimension)
      u.order = o.then; u.repath = 0;
      if (o.then.k === 'move') this.setDest(u, o.then.x, o.then.y);
      if (this.routeOrder(u)) u.order = { k: 'idle' };
    }
    // a led sheep follows through
    const sh = this.objectives.sheep;
    if (sh.holder === u.id) { sh.x = u.x; sh.y = u.y; }
  }

  nearestDropoff(u) {
    let best = null, bd = Infinity;
    for (const b of this.buildings.values()) {
      if (b.owner !== u.owner || !b.done || !BUILDINGS[b.type].dropoff) continue;
      if (this.dimOf(b.x, b.y) !== this.dimOf(u.x, u.y)) continue;
      const d = this.distToRect(u.x, u.y, b);
      if (d < bd) { bd = d; best = b; }
    }
    return best;
  }

  doReturn(u, dt) {
    const b = this.nearestDropoff(u);
    if (!b && u.carry.n > 0) {
      // nowhere to put it: hold on to it and say so (now and then)
      const P = this.players[u.owner];
      if (!(P.noDropWarn > this.time)) { P.noDropWarn = this.time + 30; this.event('Your mobs have full hands and nowhere to drop it: build a Storage Pile.', u.owner, true); }
      u.order = { k: 'idle' }; u.path = []; return;
    }
    if (!b || u.carry.n === 0) { u.order = u.lastGather ? { ...u.lastGather } : { k: 'idle' }; u.path = []; return; }
    if (this.distToRect(u.x, u.y, b) <= 1.0) {
      const res = this.players[u.owner].res;
      for (const k in u.carry.items) res[k] = (res[k] || 0) + u.carry.items[k];
      u.carry = { items: {}, n: 0 };
      // mining, the cobblestone generator and pouring never run out: one haul, then the queue
      const endless = u.lastGather && ['mine', 'cobble', 'pour'].includes(u.lastGather.k);
      if (u.q && u.q.length && (endless || !u.lastGather)) { u.lastGather = null; u.order = { k: 'idle' }; u.path = []; this.nextTask(u); return; }
      u.order = u.lastGather ? { ...u.lastGather } : { k: 'idle' };
      u.path = []; u.repath = 0; u.stuck = 0;
      return;
    }
    if (!u.path.length || u.repath <= 0) {
      const a = this.approachRect(u, b.x, b.y, BUILDINGS[b.type].size) || this.bcenter(b);
      this.setDest(u, a.x, a.y); u.repath = 2;
    }
    this.moveAlong(u, dt);
  }

  doBuild(u, dt) {
    const b = this.buildings.get(u.order.target);
    if (!b || b.done) {
      const after = u.order.after;
      u.order = after ? { ...after } : { k: 'idle' }; u.path = []; return;
    }
    // (a builder crowded out of the front row works from the second one)
    const db = this.distToRect(u.x, u.y, b);
    if (db <= 1.0 || (db <= 2.5 && this.time - (u.nearT ?? -9) < 3)) {
      u.path = [];
      const c = this.bcenter(b);
      u.face = Math.atan2(c.y - u.y, c.x - u.x);
      u.attacking = 0.2;
      this.placeBlocks(u, b, dt);
      return;
    }
    if (!u.path.length || u.repath <= 0) {
      const a = this.approachRect(u, b.x, b.y, this.bw(b), this.bh(b));
      if (a) this.setDest(u, a.x, a.y);
      u.repath = 2;
    }
    this.moveAlong(u, dt);
  }

  // A builder next to the site places (or, when deconstructing, removes) one
  // block every time / blocks seconds. Progress only moves when blocks do.
  placeBlocks(u, b, dt) {
    const def = BUILDINGS[b.type];
    const per = (b.time || def.time) / b.blocks;
    u.placeT = (u.placeT || 0) + dt * (D.PLACE_SPEED[this.players[u.owner].faction] || 1);
    while (u.placeT >= per) {
      u.placeT -= per;
      if (b.decon) {
        b.placed--;
        b.hp = Math.max(1, Math.min(b.hp, b.maxHp * Math.max(0.1, b.placed / b.blocks)));
        if (b.placed <= 0) {
          this.refund(b.owner, b.cost || def.cost, 1);
          const st = this.objectives.star;
          if (st.used === b.id) { st.used = 0; st.stored = b.owner; b.keepStar = true; }
          this.event(`${def.name} taken apart. Its blocks are back in storage.`, b.owner, true);
          this.removeBuilding(b);
          this.recalcSupply();
          return;
        }
      } else {
        b.placed++;
        b.hp = Math.min(b.maxHp, b.hp + b.maxHp * 0.9 / b.blocks);
        if (b.placed >= b.blocks) { this.finishBuilding(b); break; }
      }
    }
    b.prog = b.placed / b.blocks;
  }

  finishBuilding(b) {
    const def = BUILDINGS[b.type];
    b.placed = b.blocks; b.prog = 1;
    b.done = true;
    this.recalcSupply();
    this.event(`${def.name} complete.`, b.owner, true);
    this.onComplete(b);
  }

  onComplete(b) {
    const def = BUILDINGS[b.type];
    const P = this.players[b.owner];
    if (def.dropoff && !this.buildings.get(P.hqId)) { P.hqId = b.id; this.event('Your first Storage Pile is now your home. Store victory items next to it.', b.owner, true); }
    if (def.portal && !b.link) this.linkPortal(b);
  }

  // Open the matching portal on the other side (Overworld <-> Nether), at the
  // proportional spot (Minecraft scales coordinates 8:1; here the Nether is smaller too).
  linkPortal(b) {
    const from = D.dimAt(b.x, b.y), to = from === 'over' ? 'nether' : 'over';
    const A = D.DIMS[from], B = D.DIMS[to];
    const fx = (b.x + 1 - A.x0) / A.w, fy = (b.y + 1 - A.y0) / A.h;
    const tx = Math.round(B.x0 + 2 + fx * (B.w - 5)), ty = Math.round(B.y0 + 2 + fy * (B.h - 5));
    const ok = (x, y) => {
      if (!this.canPlaceRaw(b.type, x, y)) return false;
      for (let yy = y; yy < y + 2; yy++) for (let xx = x; xx < x + 2; xx++) if (!this.map.reach[this.idx(xx, yy)]) return false;
      return this.approachRect({ x: x + 1, y: y + 1 }, x, y, 2) !== null;
    };
    for (let r = 0; r <= 14; r++) for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) {
      if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
      if (!ok(tx + dx, ty + dy)) continue;
      const o = this.placeBuilding(b.type, b.owner, tx + dx, ty + dy, true);
      o.link = b.id; b.link = o.id;
      this.event(`The portal opened into ${B.name}.`, b.owner, true);
      return;
    }
    this.event('The portal fizzled: no room on the other side.', b.owner, true);
  }

  // -------------------------------------------------------------------------
  // Objectives
  // -------------------------------------------------------------------------
  doPickup(u, dt) {
    const key = u.order.obj;
    const o = this.objectives[key];
    if (this.carrying(u)) { u.order = { k: 'idle' }; return; }
    if (o.holder) {
      const h = this.units.get(o.holder);
      if (h && h.owner !== u.owner) { u.order = { k: 'attack', target: h.id, resume: { k: 'pickup', obj: key } }; u.path = []; }
      else u.order = { k: 'idle' };
      return;
    }
    if (o.stored >= 0) {
      if (o.stored === u.owner) { u.order = { k: 'idle' }; return; }
      const hq = this.buildings.get(this.players[o.stored].hqId);
      if (!hq) { o.stored = -1; return; }
      if (this.distToRect(u.x, u.y, hq) <= 1.2) {
        u.path = [];
        u.stealT += dt;
        u.revealT = 2;
        let need = D.BASE_STEAL_TIME;
        if (this.fac(u.owner) === 'ender') need = this.has(u.owner, 'thieves') ? 1 : D.BASE_STEAL_TIME / 2;
        if (u.stealT >= need) {
          const victim = o.stored;
          o.stored = -1; o.holder = u.id; u.stealT = 0;
          this.event(`${this.players[u.owner].name} STOLE the ${OBJECTIVES[key].name} from ${this.players[victim].name}!`, u.owner);
          u.order = { k: 'idle' };
        }
        return;
      }
      if (!u.path.length || u.repath <= 0) {
        const a = this.approachRect(u, hq.x, hq.y, BUILDINGS[hq.type].size) || this.bcenter(hq);
        this.setDest(u, a.x, a.y); u.repath = 1.5;
      }
      this.moveAlong(u, dt);
      return;
    }
    if (o.used) { u.order = { k: 'idle' }; return; }
    // on the ground (things on a blocked pedestal, like the egg, can be reached from beside it)
    const reach = this.map.block[this.idx(Math.floor(o.x), Math.floor(o.y))] ? 2.4 : 1.3;
    if (dist(u.x, u.y, o.x, o.y) <= reach) {
      o.holder = u.id;
      u.path = [];
      u.order = { k: 'idle' };
      this.event(`${this.players[u.owner].name} ${key === 'sheep' ? 'is leading' : 'picked up'} the ${OBJECTIVES[key].name}!`, u.owner);
      return;
    }
    if (!u.path.length || u.repath <= 0) { this.setDest(u, o.x, o.y); u.repath = 1; }
    this.moveAlong(u, dt);
  }

  updateObjectives(dt) {
    const O = this.objectives;
    for (const key of D.CARRY_KEYS) {
      const o = O[key];
      if (o.used) continue;
      if (o.holder) {
        const u = this.units.get(o.holder);
        if (!u) { o.holder = 0; continue; }
        if (key === 'sheep') {
          // sheep trails behind its leader
          const d = dist(o.x, o.y, u.x, u.y);
          if (d > 0.9) { const k = (d - 0.9) / d; o.x += (u.x - o.x) * k; o.y += (u.y - o.y) * k; }
          if (d > 4) { o.x = u.x; o.y = u.y; }
        } else { o.x = u.x; o.y = u.y; }
        // deposit at own HQ
        const hq = this.buildings.get(this.players[u.owner].hqId);
        if (hq && this.distToRect(u.x, u.y, hq) <= 1.6) {
          o.holder = 0; o.stored = u.owner;
          this.event(`${this.players[u.owner].name} secured the ${OBJECTIVES[key].name} at home!`, u.owner);
        }
      } else if (o.stored >= 0) {
        const hq = this.buildings.get(this.players[o.stored].hqId);
        if (!hq) { o.stored = -1; continue; }
        const c = this.bcenter(hq);
        const off = { egg: [-0.7, 0], disc: [0.7, 0], sheep: [0, 2.1], star: [0, -0.7] }[key];
        o.x = c.x + off[0]; o.y = c.y + off[1];
      } else if (key === 'sheep') {
        // wander
        o.wt -= dt;
        if (o.wt <= 0) {
          o.wt = 3 + Math.random() * 4;
          const tx = o.x + (Math.random() - 0.5) * 5, ty = o.y + (Math.random() - 0.5) * 5;
          if (this.walkable(Math.floor(tx), Math.floor(ty)) && dist(tx, ty, D.OVER_C.x, D.OVER_C.y) < 22) { o.wx = tx; o.wy = ty; }
        }
        const d = dist(o.x, o.y, o.wx, o.wy);
        if (d > 0.05) {
          const s = Math.min(d, 0.7 * dt);
          const nx = o.x + (o.wx - o.x) / d * s, ny = o.y + (o.wy - o.y) / d * s;
          if (this.walkable(Math.floor(nx), Math.floor(ny))) { o.x = nx; o.y = ny; } else { o.wx = o.x; o.wy = o.y; }
        }
      }
    }
    // capture points
    for (const key of D.POINT_KEYS) {
      const o = O[key];
      const r = OBJECTIVES[key].radius;
      const counts = new Map();
      for (const u of this.units.values()) {
        if (dist(u.x, u.y, o.x, o.y) <= r) counts.set(u.owner, (counts.get(u.owner) || 0) + 1);
      }
      o.contested = counts.size > 1;
      if (counts.size !== 1) continue;
      const [[p, n]] = [...counts.entries()];
      const rate = Math.min(25, 8 + n * 3) * dt;
      if (o.owner === p) { o.prog = Math.min(100, o.prog + rate); o.cap = 0; o.capturer = -1; continue; }
      if (o.owner >= 0) {
        o.prog -= rate;
        if (o.prog <= 0) {
          this.event(`${this.players[o.owner].name} lost control of the ${OBJECTIVES[key].name}!`, o.owner);
          o.owner = -1; o.prog = 0;
        }
        continue;
      }
      if (o.capturer !== p) { o.capturer = p; o.cap = 0; }
      o.cap += rate;
      if (o.cap >= 100) {
        o.owner = p; o.prog = 100; o.cap = 0; o.capturer = -1;
        this.event(`${this.players[p].name} captured the ${OBJECTIVES[key].name}!`, p);
      }
    }
    // victory points
    for (const p of this.players) {
      const vp = this.vpOf(p.id);
      p.vp = vp;
      if (vp >= D.VP_TO_WIN && p.alive) {
        if (p.vpTimer === 0) this.event(`${p.name} has the Dragon Egg! ${D.VICTORY_HOLD_SECONDS}s until they win!`, p.id);
        p.vpTimer += dt;
        if (p.vpTimer >= D.VICTORY_HOLD_SECONDS) this.declareWinner(p.id, 'egg');
      } else p.vpTimer = 0;
    }
  }

  holderOf(key) {
    if (key === 'beacon') { const b = this.fullBeacon(); return b ? b.owner : -1; }
    const o = this.objectives[key];
    if (OBJECTIVES[key].kind === 'carry') {
      if (o.holder) { const u = this.units.get(o.holder); return u ? u.owner : -1; }
      return o.stored;
    }

    return o.owner;
  }
  fullBeacon() { for (const b of this.buildings.values()) if (BUILDINGS[b.type].beacon && b.done && (b.tier || 0) >= 4) return b; return null; }
  vpOf(pid) {
    let n = 0;
    for (const k of D.OBJ_ORDER) if (this.holderOf(k) === pid) n++;
    return n;
  }

  declareWinner(pid, why = 'egg') {
    if (this.winner !== null) return;
    this.winner = pid; this.winReason = why;
    this.event(`${this.players[pid].name} (${FACTIONS[this.players[pid].faction].name}) WINS${why === 'annihilation' ? ' by Total Annihilation' : ' with the Dragon Egg'}!`, pid);
  }

  checkElimination() {
    for (const p of this.players) {
      if (!p.alive) continue;
      let any = false;
      for (const b of this.buildings.values()) if (b.owner === p.id) { any = true; break; }
      if (!any) for (const u of this.units.values()) if (u.owner === p.id) { any = true; break; }
      if (!any) for (const u of this.under.values()) if (u.owner === p.id) { any = true; break; }
      if (!any) { p.alive = false; this.event(`${p.name} has been annihilated: no mobs or buildings left!`, p.id); }
    }
    const alive = this.players.filter(p => p.alive);
    if (alive.length === 1 && this.players.length > 1) this.declareWinner(alive[0].id, 'annihilation');
  }

  // -------------------------------------------------------------------------
  // Buildings
  // -------------------------------------------------------------------------
  // walk to a cat and tame it: it becomes yours (stealing it if it was someone else's)
  doTame(u, dt) {
    const c = this.cats.find(c => c.id === u.order.cat);
    if (!c || c.owner === u.owner) { u.order = { k: 'idle' }; u.path = []; return; }
    if (dist(u.x, u.y, c.x, c.y) <= 1.3) {
      const was = c.owner;
      c.owner = u.owner; c.wait = 1; c.tx = c.x; c.ty = c.y; c.homeT = 0; c.path = null;   // (it heads off to its new owner's base)
      this.event(was >= 0 ? `You took ${this.players[was].name}'s cat: it brings you a String every morning.` : 'You tamed a cat: it brings you a String every morning.', u.owner);
      if (was >= 0) this.event('One of your cats was tamed away from you!', was, true);
      u.order = { k: 'idle' }; u.path = [];
      return;
    }
    u.repath -= dt;
    if (!u.path.length || u.repath <= 0) {
      const w = this.nearestWalkable(c.x, c.y, 2);
      if (!w) { u.order = { k: 'idle' }; return; }
      this.setDest(u, w.x + 0.5, w.y + 0.5); u.repath = 1;
      if (++u.stuck > 30) { u.order = { k: 'idle' }; u.path = []; return; }
    }
    this.moveAlong(u, dt);
  }

  // the village's Iron Golem: wanders near the well, and attacks any mob that comes into its village
  updateGolem(g, dt) {
    const G0 = D.GOLEM;
    g.cd = Math.max(0, g.cd - dt); g.attacking = Math.max(0, g.attacking - dt);
    let t = g.target && this.units.get(g.target);
    if (t && (t.hp <= 0 || dist(t.x, t.y, g.hx, g.hy) > G0.leash || UNITS[t.type].flying)) t = null;
    if (!t && (this.tick + g.id) % 5 === 0) {
      let bd = G0.sight;
      for (const u of this.units.values()) {
        if (UNITS[u.type].flying || u.boat) continue;
        const d = dist(u.x, u.y, g.x, g.y);
        if (d < bd && (this.villageAt[this.idx(Math.floor(u.x), Math.floor(u.y))] || dist(u.x, u.y, g.hx, g.hy) < 8)) { bd = d; t = u; }
      }
    }
    g.target = t ? t.id : 0;
    const step = (tx, ty, sp) => {
      const d = dist(g.x, g.y, tx, ty);
      if (d < 0.05) return true;
      const st = Math.min(d, sp * dt);
      const nx = g.x + (tx - g.x) / d * st, ny = g.y + (ty - g.y) / d * st;
      g.face = Math.atan2(ty - g.y, tx - g.x);
      if (this.walkable(Math.floor(nx), Math.floor(ny))) { g.x = nx; g.y = ny; return false; }
      // blocked: slide along one axis
      if (this.walkable(Math.floor(nx), Math.floor(g.y))) g.x = nx; else if (this.walkable(Math.floor(g.x), Math.floor(ny))) g.y = ny; else return true;
      return false;
    };
    if (t) {
      const d = dist(g.x, g.y, t.x, t.y);
      if (d <= G0.range + (UNITS[t.type].big ? 0.5 : 0)) {
        g.face = Math.atan2(t.y - g.y, t.x - g.x);
        if (g.cd <= 0) {
          g.cd = G0.cd; g.attacking = 0.4;
          this.damage(t, G0.dmg[0] + Math.random() * (G0.dmg[1] - G0.dmg[0]), g);
        }
      } else step(t.x, t.y, G0.speed);
      g.moving = 1;
      return;
    }
    // stroll around the village
    if (g.wait > 0) { g.wait -= dt; g.moving = 0; return; }
    g.moving = 1;
    if (step(g.tx, g.ty, G0.speed * 0.5)) {
      g.wait = 3 + Math.random() * 6;
      const a = Math.random() * Math.PI * 2, rr = Math.random() * 6;
      const w = this.nearestWalkable(g.hx + Math.cos(a) * rr, g.hy + Math.sin(a) * rr, 2);
      if (w) { g.tx = w.x + 0.5; g.ty = w.y + 0.5; }
    }
  }
  hurtGolem(g, amount, attacker) {
    if (!this.golems.has(g.id)) return;
    g.hp -= amount;
    if (attacker && attacker.kind === 'u') g.target = attacker.id;
    if (g.hp > 0) return;
    this.golems.delete(g.id);
    this.fx.push(['death', +g.x.toFixed(2), +g.y.toFixed(2), 'iron_golem']);
    const pid = attacker && attacker.owner >= 0 && this.players[attacker.owner] ? attacker.owner : -1;
    if (pid >= 0) {
      const n = 3 + Math.floor(Math.random() * 3);
      this.players[pid].res.iron_ingot = (this.players[pid].res.iron_ingot || 0) + n;
      this.event(`You killed a village's Iron Golem: +${n} Iron Ingots.`, pid);
    }
  }

  // where a tamed cat lives: its owner's Overworld building nearest the middle of their base
  // (or their starting spot, before they have any buildings)
  catHome(pid) {
    const bs = [...this.buildings.values()].filter(b => b.owner === pid && D.dimAt(b.x, b.y) === 'over' && !BUILDINGS[b.type].roof && !BUILDINGS[b.type].wall);
    if (!bs.length) { const st = this.map.starts[this.players[pid].slot]; return { x: st.x + 0.5, y: st.y + 0.5 }; }
    let mx = 0, my = 0; for (const b of bs) { const c = this.bcenter(b); mx += c.x; my += c.y; }
    mx /= bs.length; my /= bs.length;
    let best = null, bd = Infinity;
    for (const b of bs) { const c = this.bcenter(b), d = Math.hypot(c.x - mx, c.y - my); if (d < bd) { bd = d; best = c; } }
    return best;
  }
  updateCats(dt) {
    for (const c of this.cats) {
      // a tamed cat lives at its owner's base: walk there along a path, then wander about it
      if (c.owner >= 0) {
        if ((c.homeT = (c.homeT || 0) - dt) <= 0) {
          c.homeT = 10;
          if (this.players[c.owner].alive === false) { c.owner = -1; c.hx = c.x; c.hy = c.y; c.path = null; }
          else { const h = this.catHome(c.owner); if (Math.hypot(h.x - c.hx, h.y - c.hy) > 2) { c.hx = h.x; c.hy = h.y; c.path = null; } }
        }
        if (c.owner >= 0 && (c.path || Math.hypot(c.x - c.hx, c.y - c.hy) > 9)) {
          if (!c.path) {
            const w = this.nearestWalkable(c.hx, c.hy, 4);
            c.path = w ? this.findPath(Math.floor(c.x), Math.floor(c.y), w.x, w.y, 12000) : [];
            if (!c.path.length) { c.path = null; c.hx = c.x; c.hy = c.y; continue; }   // no way there: settle where it is
          }
          const [px, py] = c.path[0];
          const d = dist(c.x, c.y, px, py), st = Math.min(d, 2.2 * dt);
          if (d > 0.01) { c.x += (px - c.x) / d * st; c.y += (py - c.y) / d * st; c.face = Math.atan2(py - c.y, px - c.x); }
          if (d - st < 0.1) { c.path.shift(); if (!c.path.length) { c.path = null; c.tx = c.x; c.ty = c.y; c.wait = 1; } }
          c.wait = c.path ? 0 : c.wait;
          continue;
        }
      }
      if (c.wait > 0) { c.wait -= dt; continue; }
      const d = dist(c.x, c.y, c.tx, c.ty);
      if (d < 0.2) {
        c.wait = 2 + Math.random() * 6;
        const a = Math.random() * Math.PI * 2, r = Math.random() * 11;
        const w = this.nearestWalkable(c.hx + Math.cos(a) * r, c.hy + Math.sin(a) * r, 2);
        if (w) { c.tx = w.x + 0.5; c.ty = w.y + 0.5; }
        continue;
      }
      const st = Math.min(d, 1.4 * dt);
      const nx = c.x + (c.tx - c.x) / d * st, ny = c.y + (c.ty - c.y) / d * st;
      if (this.walkable(Math.floor(nx), Math.floor(ny))) { c.x = nx; c.y = ny; c.face = Math.atan2(c.ty - c.y, c.tx - c.x); }
      else { c.tx = c.x; c.ty = c.y; }
    }
  }

  // TNT Cannon: lob TNT at the nearest enemy in range, paid for from your stores
  updateCannon(b, def, P, dt) {
    const C = def.cannon;
    b.cd = Math.max(0, b.cd - dt);
    if (b.cd > 0) return;
    const c = this.bcenter(b);
    let best = null, bd = C.range;
    for (const t of this.buildings.values()) {
      if (t.owner === b.owner) continue;
      const d = this.distToRect(c.x, c.y, t);
      if (d < bd) { bd = d; const tc = this.bcenter(t); best = { x: tc.x, y: tc.y }; }
    }
    for (const t of this.units.values()) {
      if (t.owner === b.owner || UNITS[t.type].flying || this.hiddenFrom(t, b.owner)) continue;
      const d = dist(c.x, c.y, t.x, t.y);
      if (d < bd) { bd = d; best = { x: t.x, y: t.y }; }
    }
    if (!best) { b.status = ''; return; }
    if (!this.canAfford(b.owner, C.shot)) { b.status = 'Out of TNT: needs 5 Gunpowder + 4 Sand'; b.cd = 1; return; }
    this.pay(b.owner, C.shot);
    b.status = '';
    b.cd = C.cd;
    const d = dist(c.x, c.y, best.x, best.y);
    this.fx.push(['shot', 'tnt', +c.x.toFixed(2), +c.y.toFixed(2), +best.x.toFixed(2), +best.y.toFixed(2)]);
    this.shells.push({ x: best.x, y: best.y, t: Math.max(0.12, d / 6), power: C.power, owner: b.owner, src: b });
  }

  updateBuilding(b, dt) {
    const def = BUILDINGS[b.type];
    const P = this.players[b.owner];
    if (!b.done) return;
    if (def.cannon) { this.updateCannon(b, def, P, dt); return; }
    if (def.crafts || def.smelts) this.process(b, def, P, dt);

    // production
    const q = b.queue[0];
    if (q) {
      const qdef = q.r ? RESEARCH[q.type] : UNITS[q.type];
      if (q.r) {
        q.t += dt;
        if (q.t >= qdef.time) { b.queue.shift(); this.completeResearch(b.owner, q.type); }
      } else {
        if (q.t < qdef.time) q.t += dt;
        if (q.t >= qdef.time) {
          if (P.supply + qdef.supply <= P.cap) {
            b.queue.shift();
            const u = this.spawnNear(q.type, b);
            P.supply += qdef.supply;
            if (u) this.applyRally(u, b);
          } else q.blocked = true;
        }
      }
    }

    if (def.tower || def.hqArrows) {
      // Dispenser towers always shoot (arrows from stock = +60%); HQs shoot only while you have arrows
      const P = this.players[b.owner];
      const tw = def.tower || { range: 6, dmg: 8, cd: 1.0 };
      b.cd = Math.max(0, b.cd - dt);
      if (b.cd <= 0 && (def.tower || P.res.arrow >= 1)) {
        const c = this.bcenter(b);
        let best = null, bd = Infinity;
        for (const u of this.units.values()) {
          if (u.owner === b.owner) continue;
          const d = dist(c.x, c.y, u.x, u.y);
          if (d <= tw.range && d < bd && !this.hiddenFrom(u, c)) { bd = d; best = u; }
        }
        if (best) {
          b.cd = tw.cd;
          let dmg = tw.dmg;
          if (P.res.arrow >= 1) { P.res.arrow--; if (def.tower) dmg *= 1.6; }
          this.fx.push(['shot', 'arrow', +c.x.toFixed(2), +c.y.toFixed(2), +best.x.toFixed(2), +best.y.toFixed(2)]);
          this.damage(best, dmg, b);
        }
      }
    }
    if (def.farm) this.runFarm(b, def, dt);
    if (def.ironfarm) {
      // an iron golem about every 45 s; it drops 3-5 iron ingots (Java golem drops) into the chests
      b.golemT = (b.golemT || 0) + dt;
      if (b.golemT >= 45) { b.golemT -= 45; P.res.iron_ingot = (P.res.iron_ingot || 0) + 3 + Math.floor(Math.random() * 3); }
    }
    if (def.witchfarm) {
      // a witch about every 45 s drops 4-6 redstone dust into the hopper
      b.witchT = (b.witchT || 0) + dt;
      if (b.witchT >= 45) { b.witchT -= 45; P.res.redstone = (P.res.redstone || 0) + 4 + Math.floor(Math.random() * 3); }
    }
    if (def.heal && this.tick % 10 === 0) {
      const c = this.bcenter(b);
      for (const u of this.units.values()) {
        if (u.owner !== b.owner || u.hp >= u.maxHp) continue;
        if (dist(c.x, c.y, u.x, u.y) <= def.heal.radius) { u.hp = Math.min(u.maxHp, u.hp + def.heal.hps * 0.5); if (this.tick % 40 === 0) this.fx.push(['heal', +u.x.toFixed(2), +u.y.toFixed(2)]); }
      }
    }
  }

  // -------------------------------------------------------------------------
  // Mob farms
  // -------------------------------------------------------------------------
  runFarm(b, def, dt) {
    const F = D.FARMS[def.farm];
    const P = this.players[b.owner];
    b.farm ||= { mode: 'recruit', t: 0, next: 0, spawned: 0, recruited: 0, stalled: false };
    const st = b.farm;
    if (def.farm === 'spawner') {
      if (!st.next) st.next = F.minDelay + Math.random() * (F.maxDelay - F.minDelay);
      st.t += dt;
      if (st.t < st.next) return;
      // a spawner won't fire while 6+ of its mob type are within its 9x9 area
      const c = this.bcenter(b);
      let near = 0;
      for (const u of this.units.values()) if (u.type === F.mob && dist(c.x, c.y, u.x, u.y) <= 2.6) near++;
      st.stalled = near >= F.nearbyCap;
      if (st.stalled) { st.t = st.next - 1; return; }
      st.t = 0;
      st.next = F.minDelay + Math.random() * (F.maxDelay - F.minDelay);
      for (let k = 0; k < F.attempts; k++) if (Math.random() < F.success) this.farmMob(b, F.mob, P);
      return;
    }
    // Poisson arrivals at perHour
    const lambda = F.perHour / 3600 * dt;
    let n = 0, p = Math.random(), L = Math.exp(-lambda);
    while (p > L && n < 6) { n++; p *= Math.random(); }
    for (let k = 0; k < n; k++) this.farmMob(b, pickWeighted(F.weights), P);
  }

  // What a farm's rally point asks new mobs to do, read from what's there
  rallyTask(b, pid) {
    const r = b.rally;
    const tx = Math.floor(r.x), ty = Math.floor(r.y);
    if (!this.inb(tx, ty)) return { k: 'move' };
    const i = this.idx(tx, ty);
    if (this.map.res[i]) return { k: 'gather', x: tx, y: ty, rt: this.map.res[i] };
    // the tree (or ore) it was set on is gone: the nearest one of the same kind near there
    if (r.rt) { const n = this.findNode(tx, ty, r.rt, 16); if (n) return { k: 'gather', x: n.x, y: n.y, rt: r.rt }; }
    const ob = this.buildings.get(this.occ[i]);
    if (ob) {
      if (ob.owner !== pid) return { k: 'attack', target: ob.id };
      const bd = BUILDINGS[ob.type];
      if (!ob.done) return { k: 'build', target: ob.id };
      if (bd.mine) return { k: 'work', mk: 'mine', bid: ob.id };
      if (bd.cobblegen) return { k: 'work', mk: 'cobble', bid: ob.id };
    }
    for (const o of this.units.values()) if (o.owner !== pid && dist(o.x, o.y, r.x, r.y) < 1.5) return { k: 'attack', target: o.id, am: true };
    return { k: 'move' };
  }
  applyRally(u, b) {
    if (!b.rally) return;
    const t = this.rallyTask(b, u.owner);
    const worker = UNITS[u.type].worker;
    u.path = []; u.repath = 0;
    if (worker && t.k === 'gather') u.order = { k: 'gather', x: t.x, y: t.y, rt: t.rt };
    else if (worker && t.k === 'work') { u.order = { k: t.mk, bid: t.bid }; u.lastGather = { k: t.mk, bid: t.bid }; }
    else if (worker && t.k === 'build') u.order = { k: 'build', target: t.target };
    else if (t.k === 'attack' && !t.am) u.order = { k: 'attack', target: t.target };
    else { u.order = { k: 'move', x: b.rally.x, y: b.rally.y, am: true }; this.setDest(u, b.rally.x, b.rally.y); }
  }

  farmMob(b, mob, P) {
    const st = b.farm;
    st.spawned++;
    let recruit = D.FARM_RECRUITS[P.faction][mob];
    st.stalled = false;
    if (recruit && st.mode === 'recruit' && P.supply + UNITS[recruit].supply > P.cap) st.stalled = true;
    if (recruit && st.mode === 'recruit' && !st.stalled) {
      recruit = this.babyRoll(recruit, b.owner);
      // the farm's chosen unit, if it's unlocked and you can pay for it (else the base unit)
      const want = b.produce && UNITS[b.produce];
      if (recruit === 'zombie' && want && want.farmCost && (!want.req || this.has(b.owner, want.req)) && this.canAfford(b.owner, want.farmCost)) { this.pay(b.owner, want.farmCost); recruit = b.produce; }
      const u = this.spawnNear(recruit, b);
      if (u) {
        u.spawnerId = b.id;
        P.supply += UNITS[recruit].supply;
        st.recruited++;
        this.applyRally(u, b);
        return;
      }
    }
    // killed in the farm: drops go down the hoppers into your chests
    this.giveDrops(b.owner, mob, false);
  }

  // 5% of zombies spawn as babies (Java Edition)
  babyRoll(type, pid, leaders = true) {
    if (leaders && type === 'zombie' && Math.random() < D.LEADER_CHANCE) return 'leader';
    return type === 'zombie' && Math.random() < (pid !== undefined && this.has(pid, 'jockeys') ? 0.2 : D.BABY_CHANCE) ? 'baby' : type;
  }

  // Roll a mob's Java drop table into a player's chests. byPlayer: killed by a
  // unit (counts as a player kill). Looting III adds player drops and +0–3.
  giveDrops(pid, mob, byPlayer) {
    const P = this.players[pid];
    const looting = this.has(pid, 'looting') ? 3 : 0;
    const playerKill = byPlayer || looting > 0;
    const T = D.MOB_DROPS[mob];
    const give = (item, n) => { if (n > 0) P.res[item] = (P.res[item] || 0) + n; };
    const roll = (lo, hi) => lo + Math.floor(Math.random() * (hi - lo + 1));
    const loot = () => (looting ? roll(0, looting) : 0);
    if (T.pool) {
      const rolls = roll(T.rolls[0], T.rolls[1]);
      for (let r = 0; r < rolls; r++) give(pickWeighted(Object.fromEntries(T.pool)), roll(T.count[0], T.count[1]) + loot());
      return;
    }
    for (const [item, lo, hi] of T.drops) give(item, roll(lo, hi) + loot());
    if (playerKill) {
      for (const [item, lo, hi] of T.player || []) give(item, roll(lo, hi) + loot());
      for (const [item, ch] of T.rare || []) if (Math.random() < ch + 0.01 * looting) give(item, 1);
    }
  }

  // Crafting table / furnace behaviour (also built into every HQ)
  process(b, def, P, dt) {
    const r = P.res;
    if (def.crafts) {
      b.craftT += dt;
      if (b.craftT >= def.crafts) {
        b.craftT = def.crafts;
        if (r[D.CRAFT.input] >= 1) { r[D.CRAFT.input]--; r[D.CRAFT.output] += D.CRAFT.ratio; b.craftT = 0; }
      }
    }
    if (def.smelts) {
      const st = def.smelts;
      b.smeltT += dt;
      if (b.smeltT < st) return;
      b.smeltT = st;
      let key = null;
      if (b.recipe === 'auto') {
        // ores first (whatever output you have least of); cobblestone → stone only
        // when there's plenty of cobblestone and little stone
        let best = Infinity;
        for (const k of D.SMELT_ORDER) {
          if (k === 'stone') continue;
          const sm = D.SMELT[k];
          if (r[sm.input] < 1) continue;
          if (r[sm.output] < best) { best = r[sm.output]; key = k; }
        }
        if (!key && r.cobblestone >= 80 && r.stone < 60) key = 'stone';
      }
      else if (b.recipe !== 'off' && r[D.SMELT[b.recipe].input] >= 1) key = b.recipe;
      if (!key) { b.status = b.recipe === 'off' ? 'off' : 'idle'; return; }
      if (P.fuel < 1) {
        if (r.coal >= 1) { r.coal--; P.fuel += D.FUEL.coal; }
        else if (r.oak_planks >= 20) { r.oak_planks--; P.fuel += D.FUEL.oak_planks; }
        else { b.status = 'nofuel'; return; }
      }
      P.fuel -= 1;
      r[D.SMELT[key].input]--;
      r[D.SMELT[key].output]++;
      b.smeltT = 0;
      b.status = key;
    }
  }

  spawnNear(type, b) {
    const def = BUILDINGS[b.type];
    const s = def.size;
    // prefer a tile on the side facing the rally point / map center
    const target = b.rally || { x: D.OVER_C.x, y: D.OVER_C.y };
    let best = null, bd = Infinity;
    for (let r = 0; r < 4 && !best; r++) {
      for (let y = b.y - 1 - r; y <= b.y + s + r; y++) for (let x = b.x - 1 - r; x <= b.x + s + r; x++) {
        if (!this.walkable(x, y)) continue;
        const d = dist(x + 0.5, y + 0.5, target.x, target.y);
        if (d < bd) { bd = d; best = { x: x + 0.5, y: y + 0.5 }; }
      }
    }
    if (!best) return null;
    return this.spawnUnit(type, b.owner, best.x, best.y);
  }

  completeResearch(pid, key) {
    const P = this.players[pid];
    P.research.add(key);
    this.event(`Research complete: ${RESEARCH[key].name}`, pid, true);
    const rescale = (u, k) => { u.maxHp = Math.round(u.maxHp * k); u.hp = Math.round(u.hp * k); };
    const all = [...this.units.values(), ...this.under.values()].filter(u => u.owner === pid);
    if (key === 'ironArmor' || key === 'diamondArmor') {
      const now = this.unitHpMult(pid), before = now - 0.25;
      for (const u of all) rescale(u, now / before);
    }
    if (key === 'husks') for (const u of all) if (u.type === 'zombie' || u.type === 'baby') { const k = this.unitHpMult(pid); u.maxHp += Math.round(4 * k); u.hp += Math.round(4 * k); }
    if (key === 'totem') for (const u of all) if (UNITS[u.type].explode) u.totem = 1;
    if (key === 'obsidian') {
      for (const b of this.buildings.values()) if (b.owner === pid) { b.maxHp = Math.round(b.maxHp * 1.4); b.hp = Math.round(b.hp * 1.4); }
    }
  }

  // -------------------------------------------------------------------------
  // Network snapshot
  // -------------------------------------------------------------------------
  initData() {
    const m = this.map;
    return {
      seed: this.seed,
      players: this.players.map(p => ({ id: p.id, name: p.name, faction: p.faction, color: p.color, isAI: p.isAI, slot: p.slot })),
    };
  }

  snapshot() {
    const r2 = v => Math.round(v * 100) / 100;
    const units = [];
    for (const u of this.units.values()) {
      let flags = 0;
      if (u.moving) flags |= 1;
      if (u.attacking > 0) flags |= 2;
      if (u.fuse >= 0) flags |= 4;
      if (u.revealT > 0) flags |= 8;
      if (u.stealT > 0) flags |= 16;
      if (u.slowT > 0) flags |= 32;
      if (u.burning) flags |= 64;
      if (u.wet) flags |= 128;
      if (u.boat) flags |= 512;
      if (u.type === 'baby' && this.has(u.owner, 'jockeys')) flags |= 1024;
      if (this.isHusk(u)) flags |= 2048;
      if (UNITS[u.type].explode && this.has(u.owner, 'charged')) flags |= 4096;
      if (u.totem) flags |= 8192;
      units.push([u.id, u.type, u.owner, r2(u.x), r2(u.y), Math.ceil(u.hp), u.maxHp, flags, this.carryTop(u), r2(u.face), r2(u.stealT), this.jobOf(u)]);
    }
    // miners underground: sent so their owner can count them, but flagged hidden
    for (const u of this.under.values()) units.push([u.id, u.type, u.owner, r2(u.x), r2(u.y), Math.ceil(u.hp), u.maxHp, 256, this.carryTop(u), 0, 0, 'm']);
    // miners per mine (above and below ground)
    const miners = new Map();
    for (const u of this.under.values()) miners.set(u.ug.bid, (miners.get(u.ug.bid) || 0) + 1);
    for (const u of this.units.values()) if ((u.order.k === 'mine' || (u.order.k === 'return' && u.lastGather?.k === 'mine'))) miners.set(u.lastGather?.bid ?? u.order.bid, (miners.get(u.lastGather?.bid ?? u.order.bid) || 0) + 1);
    const builders = new Map();
    for (const u of this.units.values()) if (u.order.k === 'build') builders.set(u.order.target, (builders.get(u.order.target) || 0) + 1);
    const buildings = [];
    for (const b of this.buildings.values()) {
      const q = b.queue[0];
      const qtime = q ? (q.r ? RESEARCH[q.type] : UNITS[q.type]).time : 1;
      buildings.push([b.id, b.type, b.owner, b.x, b.y, Math.ceil(b.hp), b.maxHp, r2(b.prog), b.queue.map(q => q.type), q ? r2(Math.min(1, q.t / qtime)) : 0, b.rally ? [r2(b.rally.x), r2(b.rally.y)] : 0, q && q.blocked ? 1 : 0, b.recipe, b.status || '', b.farm ? [b.farm.mode, b.farm.spawned, b.farm.recruited, b.farm.stalled ? 1 : 0, b.produce || ''] : 0,
        BUILDINGS[b.type].mine ? (() => { const f = b.done ? this.mineFace(b) : null; return [f ? f.ci : -1, f ? f.d : 0, b.mine ? b.mine.looseN : 0, miners.get(b.id) || 0]; })() : 0, BUILDINGS[b.type].beacon ? (b.tier || 0) : 0, b.decon ? 1 : 0, b.blocks, builders.get(b.id) || 0, b.w, b.h, b.mat || 0]);
    }
    const players = this.players.map(p => ({
      res: Object.fromEntries(Object.entries(p.res).map(([k, v]) => [k, Math.floor(v)])), fuel: r2(p.fuel),
      sup: p.supply, cap: 0, hq: p.hqId, rd: [...p.research], vp: p.vp || 0, vt: r2(p.vpTimer), cd: { ...p.abilityCd }, rush: r2(p.rush), alive: p.alive,
    }));
    const O = this.objectives;
    const objs = {};
    for (const k of D.CARRY_KEYS) objs[k] = { x: r2(O[k].x), y: r2(O[k].y), h: O[k].holder, s: O[k].stored, u: O[k].used ? 1 : 0 };
    const bc = [...this.buildings.values()].find(b => BUILDINGS[b.type].beacon);
    objs.beacon = bc ? { b: bc.id, o: bc.owner, t: bc.tier || 0, done: bc.done ? 1 : 0, x: bc.x + 1.5, y: bc.y + 1.5 } : { b: 0, o: -1, t: 0 };
    for (const k of ['island']) objs[k] = { x: O[k].x, y: O[k].y, o: O[k].owner, p: r2(O[k].prog), c: O[k].capturer, cp: r2(O[k].cap), t: O[k].tier || 0, ct: O[k].contested ? 1 : 0 };
    const snap = {
      k: 'snap', tick: this.tick, time: r2(this.time), rain: this.rain ? 1 : 0,
      u: units, b: buildings, p: players, o: objs,
      fx: this.fx, ev: this.events,
      mc: this.mapChanges.map(i => [i, this.map.res[i], this.map.ground[i]]),
      piles: [...this.piles.values()].map(p => [p.id, r2(p.x), r2(p.y), this.topItem(p.items), p.n]),
      cats: this.cats.map(c => [r2(c.x), r2(c.y), r2(c.face), c.wait > 0 ? 0 : 1, c.owner, c.id]),
      golems: [...this.golems.values()].map(g => [g.id, r2(g.x), r2(g.y), r2(g.face), Math.ceil(g.hp), g.maxHp, g.attacking > 0 ? 1 : 0, g.moving ? 1 : 0]),
      // mined % per chunk: only the chunks that changed, plus the full list every 10 s for anyone joining late
      chd: [...this.chunkChanges].map(ci => { const c = this.map.chunks[ci]; return [ci, Math.floor(c.mined / c.total * 100)]; }),
      ch: this.tick % 200 === 1 ? this.map.chunks.map(c => c.total ? Math.floor(c.mined / c.total * 100) : 0) : undefined,
      gates: { stronghold: this.gates.stronghold.active ? 1 : 0 },
      win: this.winner, wr: this.winReason || null,
    };
    return snap;
  }
  // What a unit is busy with, for the troop panel:
  // i idle, m mining, g gathering, b building, d deconstructing, f fighting, w walking, c carrying a victory item, t travelling
  jobOf(u) {
    for (const k of D.CARRY_KEYS) if (this.objectives[k].holder === u.id) return 'c';
    const o = u.order;
    switch (o.k) {
      case 'idle': return 'i';
      case 'mine': case 'cobble': case 'pour': return 'm';
      case 'flee': return 'r';
      case 'gather': case 'haul': case 'blast': return 'g';
      case 'plant': return 'p';
      case 'return': return u.lastGather?.k === 'mine' || u.lastGather?.k === 'cobble' || u.lastGather?.k === 'pour' ? 'm' : 'g';
      case 'build': { const b = this.buildings.get(o.target); return b?.decon ? 'd' : 'b'; }
      case 'attack': return 'f';
      case 'pickup': return 'c';
      case 'travel': return 't';
      case 'move': return o.am ? 'f' : 'w';
    }
    return 'i';
  }
  // Called after a snapshot was delivered to everyone.
  clearTransient() { this.fx = []; this.events = []; this.mapChanges = []; this.chunkChanges.clear(); }
}
