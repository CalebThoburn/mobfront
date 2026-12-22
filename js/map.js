// ============================================================================
// Deterministic, seeded map generation, in the spirit of Minecraft's
// (1.18+) world generator: several layers of Perlin noise give
// continentalness (ocean vs land), peaks (mountains), temperature and
// humidity, and rivers. Biomes are picked from those, then decorated.
// Underground, every 8x8-tile chunk gets its own ore layers.
// ============================================================================
import { G, R, NODES, treeLogs, MAP_SIZE, BIOME, CHUNK, CHUNK_LAYERS, ORE_TYPES, DIMS, BASE_DISTANCE } from './data.js';

export function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Classic 2D Perlin gradient noise with a seeded permutation table.
function perlin(rng) {
  const p = new Uint8Array(512);
  const perm = [...Array(256).keys()];
  for (let i = 255; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [perm[i], perm[j]] = [perm[j], perm[i]]; }
  for (let i = 0; i < 512; i++) p[i] = perm[i & 255];
  const grad = (h, x, y) => { switch (h & 7) { case 0: return x + y; case 1: return -x + y; case 2: return x - y; case 3: return -x - y; case 4: return x; case 5: return -x; case 6: return y; default: return -y; } };
  const fade = t => t * t * t * (t * (t * 6 - 15) + 10);
  return (x, y) => {
    const X = Math.floor(x) & 255, Y = Math.floor(y) & 255;
    x -= Math.floor(x); y -= Math.floor(y);
    const u = fade(x), v = fade(y);
    const a = p[X] + Y, b = p[X + 1] + Y;
    const l1 = grad(p[a], x, y) + u * (grad(p[b], x - 1, y) - grad(p[a], x, y));
    const l2 = grad(p[a + 1], x, y - 1) + u * (grad(p[b + 1], x - 1, y - 1) - grad(p[a + 1], x, y - 1));
    return l1 + v * (l2 - l1); // roughly -1..1
  };
}
// fractal Brownian motion, result roughly 0..1
function fbm(noise, octaves, scale) {
  return (x, y) => {
    let v = 0, amp = 1, f = 1 / scale, tot = 0;
    for (let o = 0; o < octaves; o++) { v += noise(x * f + o * 17.3, y * f + o * 9.1) * amp; tot += amp; amp *= 0.5; f *= 2; }
    return v / tot * 0.5 + 0.5;
  };
}

// Slot angles for up to 3 players; objectives sit in the gaps between them.
export const SLOT_ANGLES = [-Math.PI / 2, Math.PI / 6, Math.PI * 5 / 6];

// Tree kinds (visual): which log/leaves the renderer uses
export const TREE_KIND = { OAK: 0, BIRCH: 1, SPRUCE: 2, WARPED: 3 };
// Surface decoration (no gameplay effect except cactus, which blocks)
export const DECOR = { NONE: 0, GRASS: 1, POPPY: 2, DANDELION: 3, DEAD_BUSH: 4, CACTUS: 5, FERN: 6, WHEAT: 7 };

export function generateMap(seed) {
  const N = MAP_SIZE;          // whole grid
  const OW = DIMS.over.w;      // the Overworld is the top-left square of the grid
  const rng = mulberry32(seed);
  // distances and noise were tuned for a 976-tile world: S scales spacing, NS the noise (kept a bit
  // coarser than S, so a small board still gets proper biomes instead of speckle), FS feature sizes
  const S = OW / 976, NS = Math.max(0.27, S), FS = Math.max(0.35, S);
  const cont = fbm(perlin(rng), 5, 150 * NS);    // continentalness
  const peaks = fbm(perlin(rng), 4, 45 * NS);    // erosion / peaks & valleys
  const temp = fbm(perlin(rng), 3, 140 * NS);
  const humid = fbm(perlin(rng), 3, 110 * NS);
  const riverN = perlin(rng);
  const detail = fbm(perlin(rng), 2, 5);

  const ground = new Uint8Array(N * N);
  const height = new Uint8Array(N * N);
  const biome = new Uint8Array(N * N);
  const res = new Uint8Array(N * N);
  const amt = new Uint16Array(N * N);
  const block = new Uint8Array(N * N); // structural obstacles (2 = beacon, 3 = portal, 4 = cactus)
  const tree = new Uint8Array(N * N);
  const decor = new Uint8Array(N * N);
  const idx = (x, y) => y * N + x;
  const C = OW / 2;
  const inb = (x, y) => x >= 0 && y >= 0 && x < N && y < N;
  ground.fill(G.VOID);

  // --- shape: ocean / land / mountains / rivers (noise scaled for a ~1000-tile world)
  for (let y = 0; y < OW; y++) for (let x = 0; x < OW; x++) {
    const i = idx(x, y);
    // push the map edge out to sea so the play area is an island continent
    const rEdge = Math.hypot(x + 0.5 - C, y + 0.5 - C) / (OW / 2);
    const c = cont(x, y) + 0.3 - Math.max(0, rEdge - 0.93) * 6;
    const pk = peaks(x, y);
    const edge = Math.min(x, y, OW - 1 - x, OW - 1 - y);
    if (c < 0.42 || edge < 2) { ground[i] = G.WATER; height[i] = 0; biome[i] = BIOME.OCEAN; continue; }
    let h = 1 + Math.floor((c - 0.42) * 4.5) + Math.max(0, Math.floor((pk - 0.53) * 16));
    h = Math.min(6, Math.max(1, h));
    height[i] = h;
    // rivers follow the zero line of a noise field (Minecraft rivers sit on such lines too)
    const rv = Math.abs(riverN(x / (110 * NS), y / (110 * NS)));
    if (rv < 0.018 && h <= 3) { ground[i] = G.WATER; height[i] = 0; biome[i] = BIOME.RIVER; continue; }
    const t = temp(x, y), hu = humid(x, y);
    let b;
    if (h >= 4) b = BIOME.MOUNTAINS;
    else if (t < 0.34) b = BIOME.SNOWY;
    else if (t < 0.43) b = hu > 0.45 ? BIOME.TAIGA : BIOME.PLAINS;
    else if (t > 0.62 && hu < 0.45) b = t > 0.68 && hu < 0.38 ? BIOME.BADLANDS : BIOME.DESERT;
    else if (hu > 0.58) b = BIOME.FOREST;
    else if (hu > 0.52) b = BIOME.BIRCH;
    else b = BIOME.PLAINS;
    biome[i] = b;
    ground[i] = G.GRASS;   // real ground is picked once biomes are final
  }
  const disc = (cx, cy, r, fn) => {
    for (let y = Math.floor(cy - r - 1); y <= Math.ceil(cy + r + 1); y++)
      for (let x = Math.floor(cx - r - 1); x <= Math.ceil(cx + r + 1); x++) {
        if (!inb(x, y)) continue;
        const d = Math.hypot(x + 0.5 - cx, y + 0.5 - cy);
        if (d <= r) fn(x, y, idx(x, y), d);
      }
  };
  const isLand = i => ground[i] !== G.WATER && ground[i] !== G.VOID;
  const randLand = (test, tries = 2000) => {
    for (let t = 0; t < tries; t++) {
      const x = 8 + Math.floor(rng() * (OW - 16)), y = 8 + Math.floor(rng() * (OW - 16));
      if (isLand(idx(x, y)) && test(x, y)) return { x, y };
    }
    return null;
  };
  // --- player starts: BASE_DISTANCE apart, on a circle around the centre
  const R0 = BASE_DISTANCE / Math.sqrt(3);
  const starts = SLOT_ANGLES.map(a => ({ x: Math.round(C + Math.cos(a) * R0), y: Math.round(C + Math.sin(a) * R0), angle: a }));
  const far = (x, y, pts, d) => pts.every(p => Math.hypot(p.x - x, p.y - y) >= d);
  // --- several forests: big patches stamped on top of the noise biomes
  const forests = [];
  const nForest = Math.max(2, Math.round((6 + Math.floor(rng() * 3)) * FS * 1.2));
  for (let k = 0; k < nForest; k++) {
    const f = randLand((x, y) => biome[idx(x, y)] !== BIOME.MOUNTAINS && far(x, y, starts, 40 * FS) && far(x, y, forests, 120 * FS));
    if (!f) continue;
    f.r = (24 + rng() * 26) * FS;
    forests.push(f);
    const t = temp(f.x, f.y);
    const kind = t < 0.43 ? BIOME.TAIGA : rng() < 0.3 ? BIOME.BIRCH : BIOME.FOREST;
    disc(f.x + 0.5, f.y + 0.5, f.r + 6, (x, y, i, d) => {
      if (!isLand(i) || biome[i] === BIOME.MOUNTAINS || biome[i] === BIOME.RIVER) return;
      if (d <= f.r + (detail(x * 0.4, y * 0.4) - 0.5) * 12) biome[i] = kind;
    });
  }
  // ground from biome
  for (let y = 0; y < OW; y++) for (let x = 0; x < OW; x++) {
    const i = idx(x, y);
    if (!isLand(i)) continue;
    const b = biome[i], h = height[i];
    ground[i] = b === BIOME.MOUNTAINS ? (h >= 5 ? G.SNOW : G.STONE)
      : b === BIOME.SNOWY ? G.SNOW
      : b === BIOME.DESERT ? G.SAND
      : b === BIOME.BADLANDS ? G.RED_SAND
      : b === BIOME.TAIGA ? (detail(x, y) > 0.55 ? G.PODZOL : G.GRASS)
      : G.GRASS;
  }
  const setLand = (i, g = G.GRASS, h = 2, b = BIOME.PLAINS) => { ground[i] = g; height[i] = h; biome[i] = b; res[i] = 0; amt[i] = 0; block[i] = 0; tree[i] = 0; decor[i] = 0; };
  // flatten an area to height h, easing the surrounding ring toward it
  const flatten = (cx, cy, r, h, g = G.GRASS, b = BIOME.PLAINS) => {
    disc(cx, cy, r + 3, (x, y, i, d) => {
      if (d <= r) setLand(i, g, h, b);
      else if (ground[i] !== G.WATER) {
        const t = (d - r) / 3;
        height[i] = Math.max(1, Math.round(h + (height[i] - h) * t));
        if (height[i] < 4 && biome[i] === BIOME.MOUNTAINS) { biome[i] = b; ground[i] = g; }
      }
    });
  };
  for (const s of starts) flatten(s.x + 0.5, s.y + 0.5, 7.5, 2);

  // --- Mooshroom island: somewhere out at sea, at least 3 tiles of water from any shore,
  // so units need boats to reach it. Position and shape come from the seed.
  const protect = new Uint8Array(N * N);   // tiles carving/fords must never touch
  const allWater = (cx, cy, r) => {
    for (let y = Math.floor(cy - r); y <= Math.ceil(cy + r); y++) for (let x = Math.floor(cx - r); x <= Math.ceil(cx + r); x++) {
      if (x < 1 || y < 1 || x >= OW - 1 || y >= OW - 1) return false;
      if (Math.hypot(x + 0.5 - cx, y + 0.5 - cy) <= r && ground[idx(x, y)] !== G.WATER) return false;
    }
    return true;
  };
  // the island should be a fair trip for everyone: not near any base, not out at the world's rim
  const cands = [];
  for (let y = 8; y < OW - 8; y += 3) for (let x = 8; x < OW - 8; x += 3) {
    if (Math.hypot(x - C, y - C) > R0 * 0.8 || !far(x, y, starts, 150 * S)) continue;
    if (ground[idx(x, y)] !== G.WATER) continue;
    if (allWater(x + 0.5, y + 0.5, 6.4)) cands.push({ x, y });
  }
  let isl;
  if (cands.length) isl = cands[Math.floor(rng() * cands.length)];
  else {
    // no open sea big enough near the middle: put it out in the sea at a corner of the world (it's
    // scenery now, not a prize, so it shouldn't flood a lake between the bases)
    const k = Math.floor(rng() * 4), m = 6;
    isl = { x: k & 1 ? OW - 1 - m : m, y: k & 2 ? OW - 1 - m : m };
  }
  const islR = 2.6 + rng() * 0.9;
  disc(isl.x + 0.5, isl.y + 0.5, islR + 1, (x, y, i, d) => {
    const wob = detail(x * 3, y * 3) * 1.2 - 0.4;
    if (d <= islR + wob) setLand(i, G.MYCELIUM, 1, BIOME.MUSHROOM);
  });
  disc(isl.x + 0.5, isl.y + 0.5, 7, (x, y, i) => { protect[i] = 1; });
  const feat = { island: isl };

  // --- stronghold (End portal room) on land near the middle of the world
  let sh = randLand((x, y) => {
    const d = Math.hypot(x - C, y - C);
    return d >= 20 * S && d <= 120 * S && far(x, y, starts, 150 * S) && Math.hypot(isl.x - x, isl.y - y) >= 30 * FS && height[idx(x, y)] <= 3;
  }, 4000) || { x: C, y: C };
  flatten(sh.x + 0.5, sh.y + 0.5, 3.5, 2);
  disc(sh.x + 0.5, sh.y + 0.5, 3.2, (x, y, i) => { ground[i] = G.STONE_BRICK; });
  for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) block[idx(sh.x + dx, sh.y + dy)] = 6;
  feat.stronghold = sh;
  const sheepStart = { x: C + 2, y: C + 2 };
  flatten(sheepStart.x + 0.5, sheepStart.y + 0.5, 6, 2);

  // --- villages (1-2): houses along crossing dirt paths, a well, wheat fields and loot chests
  const villages = [];
  const nVill = 1 + (rng() < 0.6 ? 1 : 0);
  for (let k = 0; k < nVill; k++) {
    const v = randLand((x, y) => {
      const b = biome[idx(x, y)];
      if (b !== BIOME.PLAINS && b !== BIOME.DESERT && b !== BIOME.SNOWY) return false;
      if (!far(x, y, starts, 160 * S + 14) || !far(x, y, villages, 200 * S + 26) || Math.hypot(x - sh.x, y - sh.y) < 40 * FS || Math.hypot(x - isl.x, y - isl.y) < 30 * FS) return false;
      let land = 0;
      disc(x + 0.5, y + 0.5, 13, (xx, yy, i) => { if (isLand(i) && height[i] <= 3) land++; });
      return land > 480;
    }, 4000);
    if (!v) continue;
    const desert = biome[idx(v.x, v.y)] === BIOME.DESERT, snowy = biome[idx(v.x, v.y)] === BIOME.SNOWY;
    const base = desert ? G.SAND : snowy ? G.SNOW : G.GRASS, bb = desert ? BIOME.DESERT : snowy ? BIOME.SNOWY : BIOME.PLAINS;
    flatten(v.x + 0.5, v.y + 0.5, 13, 2, base, bb);
    v.style = desert ? 'desert' : snowy ? 'snowy' : 'plains';
    v.houses = []; v.fields = [];
    // paths: a cross through the centre
    for (let d = -12; d <= 12; d++) { ground[idx(v.x + d, v.y)] = G.PATH; ground[idx(v.x, v.y + d)] = G.PATH; }
    block[idx(v.x, v.y)] = 11; ground[idx(v.x, v.y)] = G.PATH;   // the well
    v.well = { x: v.x, y: v.y };
    const used = new Set();
    const free = (x0, y0, w, h) => {
      for (let y = y0 - 1; y <= y0 + h; y++) for (let x = x0 - 1; x <= x0 + w; x++) {
        if (used.has(x + ',' + y) || x === v.x || y === v.y) return false;
        if (Math.hypot(x + 0.5 - v.x, y + 0.5 - v.y) > 12) return false;
      }
      return true;
    };
    const claim = (x0, y0, w, h) => { for (let y = y0 - 1; y <= y0 + h; y++) for (let x = x0 - 1; x <= x0 + w; x++) used.add(x + ',' + y); };
    // houses face the paths
    const slots = [];
    for (let d = 3; d <= 10; d += 4) for (const s of [-1, 1]) {
      slots.push([v.x + d * s, v.y + (s > 0 ? 2 : -4)], [v.x + d * s, v.y + (s > 0 ? -4 : 2)]);
      slots.push([v.x + (s > 0 ? 2 : -4), v.y + d * s], [v.x + (s > 0 ? -4 : 2), v.y + d * s]);
    }
    for (let t = slots.length - 1; t > 0; t--) { const j = Math.floor(rng() * (t + 1)); [slots[t], slots[j]] = [slots[j], slots[t]]; }
    const want = 5 + Math.floor(rng() * 3);
    for (const [hx, hy] of slots) {
      if (v.houses.length >= want) break;
      const big = rng() < 0.35, w = big ? 3 : 2, h = 2;
      if (!free(hx, hy, w, h)) continue;
      claim(hx, hy, w, h);
      for (let y = hy; y < hy + h; y++) for (let x = hx; x < hx + w; x++) { const i = idx(x, y); setLand(i, base, 2, bb); block[i] = 10; }
      const house = { x: hx, y: hy, w, h, kind: big ? 'smithy' : 'house' };
      v.houses.push(house);
      // a loot chest beside the house, on the side away from the path
      const cx = hx + (hx > v.x ? w : -1), cy = hy;
      const ci = idx(cx, cy);
      if (inb(cx, cy) && !block[ci]) { setLand(ci, base, 2, bb); res[ci] = R.CHEST; amt[ci] = NODES[R.CHEST].amount * (big ? 2 : 1); used.add(cx + ',' + cy); }
    }
    // wheat fields in the remaining corners
    for (const [fx, fy] of [[v.x + 3, v.y + 3], [v.x - 7, v.y - 7], [v.x + 3, v.y - 7], [v.x - 7, v.y + 3]]) {
      if (v.fields.length >= 2) break;
      if (!free(fx, fy, 4, 4)) continue;
      claim(fx, fy, 4, 4);
      for (let y = fy; y < fy + 4; y++) for (let x = fx; x < fx + 4; x++) { const i = idx(x, y); setLand(i, G.FARMLAND, 2, bb); decor[i] = DECOR.WHEAT; }
      v.fields.push({ x: fx, y: fy });
    }
    villages.push(v);
  }
  feat.villages = villages;

  // --- surface lava pools (2-3): glowing lakes ringed with stone. Nothing can cross them.
  const lavaPools = [];
  const nLava = 1 + (rng() < 0.5 ? 1 : 0);
  for (let k = 0; k < nLava; k++) {
    const p = randLand((x, y) => far(x, y, starts, 120 * S + 6) && far(x, y, villages, 20) && far(x, y, lavaPools, 120 * FS) &&
      Math.hypot(x - sh.x, y - sh.y) > 25 * FS && Math.hypot(x - isl.x, y - isl.y) > 25 * FS && Math.hypot(x - sheepStart.x, y - sheepStart.y) > 25 * FS && height[idx(x, y)] <= 3, 4000);
    if (!p) continue;
    p.r = 2.6 + rng() * 1.6;
    disc(p.x + 0.5, p.y + 0.5, p.r + 1.6, (x, y, i, d) => {
      if (!isLand(i)) return;
      const wob = (detail(x * 2, y * 2) - 0.5) * 1.4;
      if (d <= p.r + wob) { setLand(i, G.LAVA, 1, BIOME.PLAINS); protect[i] = 1; }   // surface lava sits above sea level
      else { setLand(i, G.STONE, Math.max(1, height[i]), biome[i]); }
    });
    lavaPools.push(p);
  }
  feat.lava = lavaPools;

  // --- the swamp: dark mud and grass with shallow pools and a few oaks. The only place the Void can build
  // a Redstone Farm (witch hut), so it goes where the trip is most even for all three bases.
  {
    const SR = 7;
    let best = null, bs = Infinity;
    for (let y = SR; y < OW - SR; y++) for (let x = SR; x < OW - SR; x++) {
      const i = idx(x, y);
      if (!isLand(i) || height[i] > 3 || biome[i] === BIOME.MOUNTAINS || protect[i]) continue;
      if (!far(x, y, starts, 20) || !far(x, y, villages, SR + 7) || !far(x, y, lavaPools, SR + 4)) continue;
      if (Math.hypot(x - sh.x, y - sh.y) < SR + 4 || Math.hypot(x - isl.x, y - isl.y) < SR + 6 || Math.hypot(x - sheepStart.x, y - sheepStart.y) < SR + 3) continue;
      let land = 0, tot = 0;
      for (let dy = -SR; dy <= SR; dy += 2) for (let dx = -SR; dx <= SR; dx += 2) { tot++; if (inb(x + dx, y + dy) && isLand(idx(x + dx, y + dy))) land++; }
      if (land < tot * 0.8) continue;
      const ds = starts.map(s => Math.hypot(s.x - x, s.y - y));
      const score = Math.max(...ds) - Math.min(...ds) + rng() * 2;
      if (score < bs) { bs = score; best = { x, y }; }
    }
    if (best) {
      disc(best.x + 0.5, best.y + 0.5, SR + 1, (x, y, i, d) => {
        if (!isLand(i) || protect[i] || block[i] || height[i] > 3 || ground[i] === G.STONE_BRICK || ground[i] === G.LAVA || ground[i] === G.PATH) return;
        if (d > SR + (detail(x * 0.8, y * 0.8) - 0.5) * 3) return;
        biome[i] = BIOME.SWAMP; ground[i] = G.SWAMP; height[i] = 1; res[i] = 0; amt[i] = 0; tree[i] = 0; decor[i] = 0;
        if (d > 3 && d < SR - 1 && detail(x * 1.7 + 11, y * 1.7) < 0.36) { ground[i] = G.WATER; height[i] = 0; }   // shallow pools (never in the middle)
      });
      best.r = SR;
    }
    feat.swamp = best;
  }

  // --- beaches: sand where low land touches water
  for (let y = 0; y < OW; y++) for (let x = 0; x < OW; x++) {
    const i = idx(x, y);
    if (ground[i] === G.WATER || block[i] || height[i] > 2) continue;
    if (![G.GRASS, G.PODZOL, G.SNOW].includes(ground[i])) continue;
    let nearWater = false;
    for (let dy = -1; dy <= 1 && !nearWater; dy++) for (let dx = -1; dx <= 1; dx++) {
      const xx = x + dx, yy = y + dy;
      if (inb(xx, yy) && ground[idx(xx, yy)] === G.WATER) { nearWater = true; break; }
    }
    if (nearWater) { ground[i] = biome[i] === BIOME.SNOWY ? G.GRAVEL : G.SAND; height[i] = 1; if (biome[i] !== BIOME.SNOWY) biome[i] = BIOME.BEACH; }
  }

  // --- vegetation by biome
  const nearStart = (x, y, r) => starts.some(s => Math.hypot(s.x - x, s.y - y) < r);
  const nearVillage = (x, y) => villages.some(v => Math.hypot(v.x - x, v.y - y) < 15);
  const keep = (x, y) => nearStart(x, y, 9) || Math.hypot(x - sh.x, y - sh.y) < 5 || (feat.swamp && Math.hypot(x - feat.swamp.x, y - feat.swamp.y) < 3.5) || ground[idx(x, y)] === G.MYCELIUM || nearVillage(x, y);
  const TREE_DENSITY = { [BIOME.FOREST]: 0.42, [BIOME.BIRCH]: 0.36, [BIOME.TAIGA]: 0.3, [BIOME.SNOWY]: 0.04, [BIOME.PLAINS]: 0.025, [BIOME.MOUNTAINS]: 0.02, [BIOME.SWAMP]: 0.09 };
  for (let y = 0; y < OW; y++) for (let x = 0; x < OW; x++) {
    const i = idx(x, y);
    if (!isLand(i) || ground[i] === G.LAVA || block[i] || res[i] || ground[i] === G.PATH || ground[i] === G.FARMLAND) continue;
    const b = biome[i];
    // sand deposits to dig on beaches and in deserts
    if ((ground[i] === G.SAND || ground[i] === G.RED_SAND) && !nearStart(x, y, 6) && rng() < 0.08) { res[i] = R.SAND; amt[i] = NODES[R.SAND].amount; continue; }
    if (keep(x, y)) { if (b === BIOME.PLAINS && rng() < 0.18) decor[i] = DECOR.GRASS; continue; }
    const td = TREE_DENSITY[b] || 0;
    if (rng() < td && ground[i] !== G.STONE) {
      res[i] = R.TREE; amt[i] = NODES[R.TREE].amount;
      tree[i] = b === BIOME.BIRCH ? TREE_KIND.BIRCH : (b === BIOME.TAIGA || b === BIOME.SNOWY || b === BIOME.MOUNTAINS) ? TREE_KIND.SPRUCE : (b === BIOME.FOREST && rng() < 0.2 ? TREE_KIND.BIRCH : TREE_KIND.OAK);
      continue;
    }
    const r = rng();
    if (b === BIOME.PLAINS) decor[i] = r < 0.22 ? DECOR.GRASS : r < 0.26 ? DECOR.POPPY : r < 0.3 ? DECOR.DANDELION : 0;
    else if (b === BIOME.FOREST || b === BIOME.BIRCH) decor[i] = r < 0.25 ? DECOR.GRASS : r < 0.28 ? DECOR.POPPY : 0;
    else if (b === BIOME.TAIGA) decor[i] = r < 0.25 ? DECOR.FERN : 0;
    else if (b === BIOME.SWAMP) decor[i] = r < 0.3 ? DECOR.GRASS : 0;
    else if (b === BIOME.DESERT || b === BIOME.BADLANDS) {
      if (r < 0.035) { decor[i] = DECOR.CACTUS; block[i] = 4; }
      else if (r < 0.09) decor[i] = DECOR.DEAD_BUSH;
    }
  }
  // a guaranteed home wood per player (same size and distance for everyone)
  starts.forEach(s => {
    const o = { x: Math.cos(s.angle), y: Math.sin(s.angle) };
    const sd = { x: -o.y, y: o.x };
    const fx = s.x + 0.5 + sd.x * 7.5, fy = s.y + 0.5 + sd.y * 7.5;
    disc(fx, fy, 3, (x, y, i) => {
      if (ground[i] === G.WATER || block[i]) return;
      if (rng() < 0.85) { res[i] = R.TREE; amt[i] = NODES[R.TREE].amount; tree[i] = TREE_KIND.OAK; decor[i] = 0; }
    });
  });
  // keep key spots clear
  const clear = (cx, cy, r) => disc(cx, cy, r, (x, y, i) => { if (res[i] !== R.CHEST) { res[i] = 0; amt[i] = 0; } if (block[i] === 4) block[i] = 0; if (decor[i] === DECOR.CACTUS) decor[i] = 0; });
  for (const s of starts) clear(s.x + 0.5, s.y + 0.5, 4.6);
  clear(sh.x + 0.5, sh.y + 0.5, 4);
  clear(sheepStart.x + 0.5, sheepStart.y + 0.5, 4);
  // every start gets a sand deposit nearby, same distance for all
  starts.forEach(s => {
    const o = { x: Math.cos(s.angle), y: Math.sin(s.angle) };
    const sd = { x: o.y, y: -o.x };
    const px = Math.round(s.x + sd.x * 6), py = Math.round(s.y + sd.y * 6);
    disc(px + 0.5, py + 0.5, 1.2, (x, y, i) => { if (!block[i] && ground[i] !== G.WATER) { ground[i] = G.SAND; res[i] = R.SAND; amt[i] = NODES[R.SAND].amount; tree[i] = 0; decor[i] = 0; } });
  });

  // --- connectivity: carve sand fords so every key point (and every start) is reachable on foot
  const walk = i => ground[i] !== G.WATER && ground[i] !== G.LAVA && ground[i] !== G.VOID && !res[i] && !block[i];
  const flood = () => {
    const seen = new Uint8Array(N * N);
    let st = idx(sheepStart.x, sheepStart.y);
    if (!walk(st)) st = idx(starts[0].x, starts[0].y);
    const q = [st];
    seen[q[0]] = 1;
    while (q.length) {
      const i = q.pop();
      const x = i % N, y = (i / N) | 0;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const xx = x + dx, yy = y + dy;
        if (!inb(xx, yy)) continue;
        const j = idx(xx, yy);
        if (!seen[j] && walk(j)) { seen[j] = 1; q.push(j); }
      }
    }
    return seen;
  };
  const carveLine = (ax, ay, bx, by, w) => {
    const dx = bx - ax, dy = by - ay;
    const steps = Math.ceil(Math.hypot(dx, dy) * 2);
    for (let s = 0; s <= steps; s++) {
      const fx = ax + dx * s / steps, fy = ay + dy * s / steps;
      for (let oy = 0; oy < w; oy++) for (let ox = 0; ox < w; ox++) {
        const x = Math.floor(fx) + ox, y = Math.floor(fy) + oy;
        if (!inb(x, y)) continue;
        const i = idx(x, y);
        if (block[i] === 6 || block[i] === 10 || block[i] === 11 || protect[i]) continue;
        if (ground[i] === G.WATER) { ground[i] = G.SAND; height[i] = 1; biome[i] = BIOME.BEACH; }
        if (block[i] === 4) block[i] = 0;
        if (res[i] !== R.CHEST) { res[i] = 0; amt[i] = 0; }
        decor[i] = 0;
      }
    }
  };
  // Minecraft rivers are crossable at fords: put one wherever a river cuts the
  // straight path between bases, or between a base and the center
  for (let a = 0; a < starts.length; a++) {
    const s = starts[a], t = starts[(a + 1) % starts.length];
    for (const [ax, ay, bx, by] of [[s.x, s.y, t.x, t.y], [s.x, s.y, C, C]]) {
      const steps = Math.ceil(Math.hypot(bx - ax, by - ay) * 2);
      for (let k = 0; k <= steps; k++) {
        const x = Math.floor(ax + (bx - ax) * k / steps), y = Math.floor(ay + (by - ay) * k / steps);
        if (biome[idx(x, y)] === BIOME.RIVER) disc(x + 0.5, y + 0.5, 1.6, (xx, yy, i) => { if (ground[i] === G.WATER && biome[i] === BIOME.RIVER && !protect[i]) { ground[i] = G.SAND; height[i] = 1; biome[i] = BIOME.BEACH; } });
      }
    }
  }
  let seen = flood();
  const keyPts = [...starts, { x: sh.x, y: sh.y + 2 }, sheepStart, ...villages.map(v => ({ x: v.x + 1, y: v.y + 1 }))];
  for (const p of keyPts) if (!seen[idx(p.x, p.y)]) { carveLine(p.x, p.y, sheepStart.x, sheepStart.y, 2); seen = flood(); }
  seen = flood();
  // unreachable trees would just waste clicks
  for (let i = 0; i < N * N; i++) {
    if (res[i] !== R.TREE && res[i] !== R.SAND && res[i] !== R.CHEST) continue;
    const x = i % N, y = (i / N) | 0;
    let ok = false;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) if (inb(x + dx, y + dy) && seen[idx(x + dx, y + dy)]) ok = true;
    if (!ok) { res[i] = 0; amt[i] = 0; }
  }

  // --- underground: chunk ore layers
  const CN = N / CHUNK;
  const chunks = [];
  const crng = mulberry32(seed ^ 0x9e3779b9);
  for (let cy = 0; cy < CN; cy++) for (let cx = 0; cx < CN; cx++) {
    if ((cx + 1) * CHUNK > OW || (cy + 1) * CHUNK > OW) { chunks.push({ upper: {}, deep: {}, total: 0, mined: 0, void: true }); continue; }
    // biome makeup of the chunk drives ore bonuses (Minecraft: extra iron in
    // mountains, extra gold in badlands)
    let mtn = 0, bad = 0;
    for (let y = cy * CHUNK; y < (cy + 1) * CHUNK; y++) for (let x = cx * CHUNK; x < (cx + 1) * CHUNK; x++) {
      const b = biome[idx(x, y)];
      if (b === BIOME.MOUNTAINS) mtn++;
      if (b === BIOME.BADLANDS) bad++;
    }
    const f = CHUNK * CHUNK;
    const layer = (L, isDeep) => {
      const o = {};
      let total = 0, ores = 0;
      for (const k of ORE_TYPES) total += L[k] || 0;
      for (const k of ORE_TYPES) {
        if (k === 'stone') continue;
        let v = L[k] * (0.7 + crng() * 0.6);
        if (k === 'iron') v *= 1 + 0.8 * mtn / f;
        if (k === 'gold') v *= 1 + 2.5 * bad / f;
        if (k === 'diamond' && isDeep) v = Math.max(1, v);
        o[k] = Math.round(v);
        ores += o[k];
      }
      o.stone = total - ores;
      return o;
    };
    chunks.push(makeChunk(layer(CHUNK_LAYERS.upper, false), layer(CHUNK_LAYERS.deep, true)));
  }
  // fairness: every player's home chunks (3x3 around the HQ) get identical ores
  const homeOf = s => ({ cx: Math.floor(s.x / CHUNK), cy: Math.floor(s.y / CHUNK) });
  const h0 = homeOf(starts[0]);
  const template = [];
  for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
    const cx = h0.cx + dx, cy = h0.cy + dy;
    template.push(cx >= 0 && cy >= 0 && cx < CN && cy < CN ? chunks[cy * CN + cx] : null);
  }
  for (let k = 1; k < starts.length; k++) {
    const h = homeOf(starts[k]);
    let t = 0;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++, t++) {
      const cx = h.cx + dx, cy = h.cy + dy;
      if (cx < 0 || cy < 0 || cx >= CN || cy >= CN || !template[t] || template[t].void || chunks[cy * CN + cx].void) continue;
      chunks[cy * CN + cx] = makeChunk({ ...template[t].upper }, { ...template[t].deep });
    }
  }

  // every tree holds exactly the logs its trunk shows
  for (let i = 0; i < N * N; i++) if (res[i] === R.TREE) amt[i] = treeLogs(i % N, (i / N) | 0, tree[i]);

  const reach = seen;   // overworld tiles reachable on foot (from the starts)
  const nether = genNether(rng, { ground, height, res, amt, block, idx, N, reach, tree });
  const end = genEnd(rng, { ground, height, block, idx, N, reach });

  return {
    w: N, h: N, seed,
    ground, height, biome, res, amt, block, tree, decor,
    chunks, cn: CN, reach,
    starts: starts.map(s => ({ x: s.x, y: s.y })),
    features: {
      island: feat.island, sheep: sheepStart, stronghold: sh, villages: feat.villages, lava: feat.lava, swamp: feat.swamp,
      fortress: nether.fortress, bastion: nether.bastion, warped: nether.warped,
      star: nether.star, disc: nether.disc,
      egg: end.egg, endExit: end.exit, endArrive: end.arrive, pillars: end.pillars,
    },
  };
}

// ----------------------------------------------------------------------------
// The Nether: netherrack hills on a lava sea, a fortress (nether-brick bridges,
// blaze spawners, the Nether Star) and a bastion remnant holding Pigstep.
// ----------------------------------------------------------------------------
function genNether(rng, M) {
  const { ground, height, res, amt, block, idx, N, reach, tree } = M;
  const D = DIMS.nether;
  const n1 = fbm(perlin(rng), 4, 22), n2 = fbm(perlin(rng), 3, 8), n3 = fbm(perlin(rng), 2, 9);
  for (let y = D.y0; y < D.y0 + D.h; y++) for (let x = D.x0; x < D.x0 + D.w; x++) {
    const i = idx(x, y);
    const edge = Math.min(x - D.x0, y - D.y0, D.x0 + D.w - 1 - x, D.y0 + D.h - 1 - y);
    const v = n1(x, y) - Math.max(0, 3 - edge) * 0.08;
    if (v < 0.4 || edge < 1) { ground[i] = G.LAVA; height[i] = 0; continue; }
    ground[i] = n3(x, y) > 0.64 ? G.SOUL_SAND : G.NETHERRACK;
    height[i] = Math.max(1, Math.min(4, 1 + Math.floor((v - 0.4) * 6 + n2(x, y) * 1.5)));
  }
  const pick = (margin, avoid, minD) => {
    for (let t = 0; t < 300; t++) {
      const x = D.x0 + margin + Math.floor(rng() * (D.w - margin * 2)), y = D.y0 + margin + Math.floor(rng() * (D.h - margin * 2));
      if (avoid.every(a => Math.hypot(a.x - x, a.y - y) >= minD)) return { x, y };
    }
    return { x: D.x0 + margin, y: D.y0 + margin };
  };
  const floor = (x, y, g, h) => { const i = idx(x, y); ground[i] = g; height[i] = h; res[i] = 0; block[i] = 0; };
  // fortress: a courtyard with four nether-brick bridges running out over the lava
  const fo = pick(18, [], 0);
  for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) floor(fo.x + dx, fo.y + dy, G.NETHER_BRICK, 2);
  const arms = [[1, 0], [-1, 0], [0, 1], [0, -1]];
  for (const [ax, ay] of arms) for (let k = 3; k <= 14; k++) for (let w = -1; w <= 1; w++) {
    const x = fo.x + ax * k + (ay ? w : 0), y = fo.y + ay * k + (ax ? w : 0);
    if (x <= D.x0 || y <= D.y0 || x >= D.x0 + D.w - 1 || y >= D.y0 + D.h - 1) continue;
    floor(x, y, G.NETHER_BRICK, 2);
    if (w !== 0 && k % 3 === 0) block[idx(x, y)] = 7;  // nether-brick fence posts
  }
  // courtyard walls with gaps where the bridges leave
  for (let dy = -3; dy <= 3; dy++) for (let dx = -3; dx <= 3; dx++) {
    if (Math.max(Math.abs(dx), Math.abs(dy)) !== 3 || Math.min(Math.abs(dx), Math.abs(dy)) <= 1) continue;
    floor(fo.x + dx, fo.y + dy, G.NETHER_BRICK, 2); block[idx(fo.x + dx, fo.y + dy)] = 7;
  }
  // blaze spawners on two of the bridges
  for (const [ax, ay] of [arms[0], arms[2]]) { const i = idx(fo.x + ax * 6, fo.y + ay * 6); res[i] = R.BLAZE; amt[i] = NODES[R.BLAZE].amount; block[i] = 0; }
  // bastion remnant: blackstone ring with two gates
  const ba = pick(10, [fo], 45);
  for (let dy = -4; dy <= 4; dy++) for (let dx = -4; dx <= 4; dx++) {
    const d = Math.hypot(dx, dy);
    if (d > 4.6) continue;
    floor(ba.x + dx, ba.y + dy, G.BLACKSTONE, 2);
    if (d > 3.4 && Math.abs(dx) > 1 && Math.abs(dy) > 1) block[idx(ba.x + dx, ba.y + dy)] = 8;
  }
  // warped forest: a patch of teal nylium with huge warped fungi, away from the fortress and bastion.
  // Only endermen spawn here, so it's the one place a Warped Enderman Farm can be built.
  const wa = pick(14, [fo, ba], 34);
  const wn = fbm(perlin(rng), 2, 5), WR = 12;
  for (let dy = -WR - 3; dy <= WR + 3; dy++) for (let dx = -WR - 3; dx <= WR + 3; dx++) {
    const x = wa.x + dx, y = wa.y + dy;
    if (x <= D.x0 || y <= D.y0 || x >= D.x0 + D.w - 1 || y >= D.y0 + D.h - 1) continue;
    const i = idx(x, y), d = Math.hypot(dx, dy);
    if (d > WR * (0.75 + wn(x, y) * 0.5) || block[i] || res[i] === R.BLAZE) continue;
    if (ground[i] === G.LAVA) { if (d > WR * 0.6) continue; height[i] = 1 + (wn(x * 2, y * 2) > 0.6 ? 1 : 0); }
    ground[i] = G.WARPED_NYLIUM;
    // fungi stand apart, with the middle left open for a farm
    if (d > 3 && rng() < 0.11 && !res[idx(x - 1, y)] && !res[idx(x, y - 1)] && !res[idx(x - 1, y - 1)]) { res[i] = R.TREE; tree[i] = TREE_KIND.WARPED; amt[i] = treeLogs(x, y, TREE_KIND.WARPED); }
  }
  // connect: flood from the fortress, bridge the lava to anything big that is cut off
  const walk = i => ground[i] !== G.LAVA && ground[i] !== G.VOID && !block[i] && !res[i];
  const flood = () => {
    const seen = new Uint8Array(N * N);
    const q = [idx(fo.x, fo.y)]; seen[q[0]] = 1;
    while (q.length) {
      const i = q.pop(); const x = i % N, y = (i / N) | 0;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const j = idx(x + dx, y + dy);
        if (x + dx < D.x0 || y + dy < D.y0 || x + dx >= D.x0 + D.w || y + dy >= D.y0 + D.h) continue;
        if (!seen[j] && walk(j)) { seen[j] = 1; q.push(j); }
      }
    }
    return seen;
  };
  const bridge = (ax, ay, bx, by) => {
    const steps = Math.ceil(Math.hypot(bx - ax, by - ay) * 2);
    for (let s = 0; s <= steps; s++) {
      const x = Math.floor(ax + (bx - ax) * s / steps), y = Math.floor(ay + (by - ay) * s / steps);
      for (const [ox, oy] of [[0, 0], [1, 0], [0, 1], [1, 1]]) {
        const i = idx(x + ox, y + oy);
        if (ground[i] === G.LAVA) { ground[i] = G.NETHERRACK; height[i] = 1; }
        if (block[i] === 8 || block[i] === 7) continue;
        res[i] === R.BLAZE || (res[i] = 0);
      }
    }
  };
  let seen = flood();
  if (!seen[idx(ba.x, ba.y)]) { bridge(ba.x, ba.y, fo.x, fo.y); seen = flood(); }
  if (!seen[idx(wa.x, wa.y)]) { bridge(wa.x, wa.y, fo.x, fo.y); seen = flood(); }
  // big unconnected netherrack areas get a bridge too (so portals can land anywhere sensible)
  for (let y = D.y0 + 2; y < D.y0 + D.h - 2; y += 4) for (let x = D.x0 + 2; x < D.x0 + D.w - 2; x += 4) {
    const i = idx(x, y);
    if (walk(i) && !seen[i]) { bridge(x, y, fo.x, fo.y); seen = flood(); }
  }
  for (let i = 0; i < N * N; i++) if (seen[i]) reach[i] = 1;
  return { fortress: fo, bastion: ba, warped: { x: wa.x, y: wa.y, r: WR }, star: { x: fo.x, y: fo.y }, disc: { x: ba.x, y: ba.y } };
}

// ----------------------------------------------------------------------------
// The End: an end-stone island in the void, obsidian pillars, the exit portal
// with the dragon egg on top, and the obsidian platform where travellers arrive.
// ----------------------------------------------------------------------------
function genEnd(rng, M) {
  const { ground, height, block, idx, N, reach } = M;
  const D = DIMS.end;
  const cx = D.x0 + D.w / 2, cy = D.y0 + D.h / 2;
  const n = fbm(perlin(rng), 3, 6);
  for (let y = D.y0; y < D.y0 + D.h; y++) for (let x = D.x0; x < D.x0 + D.w; x++) {
    const i = idx(x, y);
    const d = Math.hypot(x + 0.5 - cx, y + 0.5 - cy);
    if (d < 10.5 + n(x, y) * 4) { ground[i] = G.END_STONE; height[i] = 2 + (n(x * 2, y * 2) > 0.62 ? 1 : 0); }
  }
  const ex = Math.floor(cx), ey = Math.floor(cy);
  for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) { const i = idx(ex + dx, ey + dy); ground[i] = G.END_STONE; height[i] = 2; }
  for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) block[idx(ex + dx, ey + dy)] = 5;
  const pillars = [];
  const a0 = rng() * Math.PI * 2;
  for (let k = 0; k < 6; k++) {
    const a = a0 + k * Math.PI / 3;
    const px = Math.floor(cx + Math.cos(a) * 7), py = Math.floor(cy + Math.sin(a) * 7);
    const i = idx(px, py);
    if (ground[i] !== G.END_STONE) continue;
    block[i] = 9; pillars.push({ x: px, y: py, h: 4 + (k % 3) * 1.5 });
  }
  // arrival platform on the rim, away from the first pillar
  const aa = a0 + Math.PI / 6;
  const ax = Math.floor(cx + Math.cos(aa) * 10), ay = Math.floor(cy + Math.sin(aa) * 10);
  for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { const i = idx(ax + dx, ay + dy); ground[i] = G.OBSIDIAN; height[i] = 2; block[i] = 0; }
  // walkway from the platform toward the centre so it is never cut off
  for (let s = 0; s <= 20; s++) {
    const x = Math.floor(ax + (ex - ax) * s / 20), y = Math.floor(ay + (ey - ay) * s / 20);
    for (const [ox, oy] of [[0, 0], [1, 0], [0, 1]]) { const i = idx(x + ox, y + oy); if (ground[i] === G.VOID) { ground[i] = G.END_STONE; height[i] = 2; } if (block[i] === 9) block[i] = 0; }
  }
  for (let y = D.y0; y < D.y0 + D.h; y++) for (let x = D.x0; x < D.x0 + D.w; x++) { const i = idx(x, y); if (ground[i] === G.END_STONE || ground[i] === G.OBSIDIAN) if (!block[i]) reach[i] = 1; }
  return { egg: { x: ex, y: ey }, exit: { x: ex, y: ey }, arrive: { x: ax, y: ay }, pillars: pillars.filter(p => block[idx(p.x, p.y)] === 9) };
}

function makeChunk(upper, deep) {
  let total = 0;
  for (const k in upper) total += upper[k];
  for (const k in deep) total += deep[k];
  return { upper, deep, total, mined: 0 };
}

// Village ground: each village's houses, fields and well plus a 2-tile margin. Creepers without
// Courage can't enter it (the village cats), and it's the only place an Iron Farm can be built.
export function villageMask(features, N) {
  const at = new Uint8Array(N * N);
  for (const v of features.villages || []) {
    const parts = [...(v.houses || []), ...(v.fields || []).map(f => ({ x: f.x, y: f.y, w: 3, h: 3 })), v.well ? { x: v.well.x, y: v.well.y, w: 2, h: 2 } : null].filter(Boolean);
    let x0 = v.x - 3, y0 = v.y - 3, x1 = v.x + 3, y1 = v.y + 3;
    for (const h of parts) { x0 = Math.min(x0, h.x); y0 = Math.min(y0, h.y); x1 = Math.max(x1, h.x + (h.w || 1)); y1 = Math.max(y1, h.y + (h.h || 1)); }
    for (let y = y0 - 2; y <= y1 + 2; y++) for (let x = x0 - 2; x <= x1 + 2; x++) if (x >= 0 && y >= 0 && x < N && y < N) at[y * N + x] = 1;
  }
  return at;
}
