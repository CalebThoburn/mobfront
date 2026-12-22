// ============================================================================
// Procedurally generated 16x16 pixel-art block textures (no external assets).
// ============================================================================
import * as THREE from 'three';
import { mulberry32 } from './map.js';

const cache = new Map();
const rng = mulberry32(1337);

function hex(c) {
  const n = parseInt(c.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
function rgb(r, g, b) { return `rgb(${r | 0},${g | 0},${b | 0})`; }
function jitter(c, v) {
  const k = (rng() - 0.5) * 2 * v;
  return [c[0] + k, c[1] + k, c[2] + k].map(x => Math.max(0, Math.min(255, x)));
}

export function canvasTex(size, draw, key) {
  if (key && cache.has(key)) return cache.get(key);
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d');
  draw(g, size);
  const t = new THREE.CanvasTexture(c);
  t.magFilter = THREE.NearestFilter;
  t.minFilter = THREE.NearestFilter;
  t.generateMipmaps = false;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  if (key) cache.set(key, t);
  return t;
}

function noise(g, base, v = 18, size = 16) {
  const c = hex(base);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    g.fillStyle = rgb(...jitter(c, v));
    g.fillRect(x, y, 1, 1);
  }
}
function oreSpots(g, light, dark) {
  for (let i = 0; i < 6; i++) {
    const x = 1 + ((rng() * 12) | 0), y = 1 + ((rng() * 12) | 0);
    g.fillStyle = light; g.fillRect(x, y, 2, 2); g.fillRect(x + 2, y + 1, 1, 1);
    g.fillStyle = dark; g.fillRect(x + 1, y + 1, 2, 1);
  }
}
function speckle(g, color, n, size = 16, w = 1, h = 1) {
  g.fillStyle = color;
  for (let i = 0; i < n; i++) g.fillRect((rng() * size) | 0, (rng() * size) | 0, w, h);
}

const T = {
  grass_top: g => { noise(g, '#5fa83a', 22); speckle(g, '#4e9230', 30); speckle(g, '#73bf48', 20); },
  grass_side: g => { noise(g, '#866043', 16); speckle(g, '#6d4c33', 20); g.fillStyle = '#5fa83a'; g.fillRect(0, 0, 16, 3); for (let x = 0; x < 16; x++) if (rng() < 0.5) g.fillRect(x, 3, 1, 1 + (rng() * 2 | 0)); },
  path: g => { noise(g, '#9a7a46', 12); speckle(g, '#7d6236', 20); speckle(g, '#b09058', 12); },
  farmland: g => { noise(g, '#5a3a1e', 10); g.fillStyle = '#3e2812'; for (const y of [1, 5, 9, 13]) g.fillRect(0, y, 16, 2); },
  dirt: g => { noise(g, '#866043', 16); speckle(g, '#6d4c33', 24); speckle(g, '#9b7653', 12); },
  sand: g => { noise(g, '#dccf9b', 10); speckle(g, '#c9b97f', 20); },
  stone: g => { noise(g, '#7d7d7d', 12); speckle(g, '#6a6a6a', 20, 16, 2, 1); speckle(g, '#8e8e8e', 14, 16, 2, 1); },
  cobble: g => {
    noise(g, '#6f6f6f', 10);
    for (let i = 0; i < 9; i++) { g.fillStyle = rgb(...jitter(hex('#8a8a8a'), 25)); g.fillRect((rng() * 13) | 0, (rng() * 13) | 0, 3 + (rng() * 3 | 0), 3 + (rng() * 2 | 0)); }
    speckle(g, '#4a4a4a', 25);
  },
  mossy: g => { T.cobble(g); speckle(g, '#5b7d2e', 40, 16, 2, 1); speckle(g, '#6d9437', 20); },
  stonebrick: g => {
    noise(g, '#7a7a7a', 8);
    g.fillStyle = '#5a5a5a';
    for (const y of [0, 4, 8, 12]) g.fillRect(0, y, 16, 1);
    for (let r = 0; r < 4; r++) { const off = r % 2 ? 4 : 0; for (let x = off; x < 16; x += 8) g.fillRect(x, r * 4, 1, 4); }
  },
  deepslate: g => { noise(g, '#46464d', 10); speckle(g, '#36363c', 30, 16, 2, 1); },
  gravel: g => { noise(g, '#857f7c', 26); speckle(g, '#a09895', 25); speckle(g, '#5e5856', 25); },
  snow_top: g => { noise(g, '#f4f8fa', 6); },
  snow_side: g => { T.dirt(g); g.fillStyle = '#f4f8fa'; g.fillRect(0, 0, 16, 4); for (let x = 0; x < 16; x++) if (rng() < 0.5) g.fillRect(x, 4, 1, 1); },
  mycelium_top: g => { noise(g, '#6f6369', 16); speckle(g, '#8a7f8c', 30); speckle(g, '#5b4f58', 20); },
  mycelium_side: g => { T.dirt(g); g.fillStyle = '#6f6369'; g.fillRect(0, 0, 16, 3); for (let x = 0; x < 16; x++) if (rng() < 0.5) g.fillRect(x, 3, 1, 1); },
  obsidian: g => { noise(g, '#140f1f', 8); speckle(g, '#3b2a5a', 18, 16, 2, 1); speckle(g, '#24183a', 18); },
  crying: g => { T.obsidian(g); speckle(g, '#8b2be2', 14); speckle(g, '#c070ff', 6); },
  netherrack: g => { noise(g, '#6e2727', 20); speckle(g, '#8a3232', 25); speckle(g, '#4a1818', 20); },
  // warped forest (drawn from scratch: teal nylium, stems and wart)
  swamp_top: g => { noise(g, '#4a5e2a', 20); speckle(g, '#3b4d22', 30); speckle(g, '#5c7334', 16); speckle(g, '#2f3a1c', 8); },
  swamp_side: g => { noise(g, '#5e4632', 16); speckle(g, '#4a3626', 22); g.fillStyle = '#4a5e2a'; g.fillRect(0, 0, 16, 3); for (let x = 0; x < 16; x++) if (rng() < 0.5) g.fillRect(x, 3, 1, 1 + (rng() * 2 | 0)); },
  warped_nylium_top: g => { noise(g, '#1f6e66', 18); speckle(g, '#2fa394', 26); speckle(g, '#14524c', 18); },
  warped_nylium_side: g => { T.netherrack(g); g.fillStyle = '#1f6e66'; g.fillRect(0, 0, 16, 3); for (let x = 0; x < 16; x++) if (rng() < 0.55) g.fillRect(x, 3, 1, 1 + (rng() < 0.3 ? 1 : 0)); },
  warped_stem: g => { noise(g, '#3a2f4a', 12); g.fillStyle = '#1f8f84'; for (let x = 1; x < 16; x += 4) g.fillRect(x, 0, 1, 16); speckle(g, '#5ad1c1', 10, 16, 1, 2); },
  warped_stem_top: g => { noise(g, '#4a3a5e', 10); g.strokeStyle = '#2a8a80'; for (const r of [2.5, 5.5]) g.strokeRect(8 - r, 8 - r, r * 2, r * 2); g.fillStyle = '#1f8f84'; g.fillRect(0, 0, 16, 1); g.fillRect(0, 15, 16, 1); g.fillRect(0, 0, 1, 16); g.fillRect(15, 0, 1, 16); },
  warped_wart: g => { noise(g, '#168a7c', 22); speckle(g, '#2cc0ae', 22); speckle(g, '#0e5f56', 16); },
  shroomlight: g => { noise(g, '#f0a04a', 24); speckle(g, '#ffd890', 22, 16, 2, 2); },
  water: g => { noise(g, '#3a63c9', 10); speckle(g, '#5580e0', 12, 16, 3, 1); },
  log_side: g => { noise(g, '#6b5133', 10); g.fillStyle = '#4f3b24'; for (let x = 1; x < 16; x += 3) g.fillRect(x, 0, 1, 16); speckle(g, '#5a4429', 14, 16, 1, 3); },
  log_top: g => { noise(g, '#b8945f', 10); g.strokeStyle = '#8c6c40'; for (const r of [2, 4.5, 7]) { g.strokeRect(8 - r, 8 - r, r * 2, r * 2); } g.fillStyle = '#6b5133'; g.fillRect(0, 0, 16, 1); g.fillRect(0, 15, 16, 1); g.fillRect(0, 0, 1, 16); g.fillRect(15, 0, 1, 16); },
  leaves: g => {
    g.clearRect(0, 0, 16, 16);
    for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
      if (rng() < 0.18) continue;
      g.fillStyle = rgb(...jitter(hex('#3f8a2a'), 30));
      g.fillRect(x, y, 1, 1);
    }
  },
  spruce_leaves: g => {
    g.clearRect(0, 0, 16, 16);
    for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) { if (rng() < 0.15) continue; g.fillStyle = rgb(...jitter(hex('#2f5a34'), 22)); g.fillRect(x, y, 1, 1); }
  },
  birch_leaves: g => {
    g.clearRect(0, 0, 16, 16);
    for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) { if (rng() < 0.18) continue; g.fillStyle = rgb(...jitter(hex('#6a9a3a'), 26)); g.fillRect(x, y, 1, 1); }
  },
  birch_log: g => { noise(g, '#e4e0d4', 6); g.fillStyle = '#2a2a2a'; for (let i = 0; i < 9; i++) { const x = (rng() * 14) | 0, y = (rng() * 15) | 0; g.fillRect(x, y, 2 + ((rng() * 2) | 0), 1); } },
  red_sand: g => { noise(g, '#be6621', 10); speckle(g, '#a8561a', 20); },
  cactus_side: g => { noise(g, '#5a8a2a', 8); g.fillStyle = '#3a6a1a'; for (const x of [1, 5, 10, 14]) g.fillRect(x, 0, 1, 16); g.fillStyle = '#e8e0a0'; for (const [x, y] of [[2, 3], [6, 9], [11, 5], [13, 12], [3, 13]]) g.fillRect(x, y, 1, 1); },
  cactus_top: g => { noise(g, '#6a9a32', 8); g.strokeStyle = '#3a6a1a'; g.strokeRect(1.5, 1.5, 13, 13); },
  tall_grass: g => { g.clearRect(0, 0, 16, 16); for (let i = 0; i < 14; i++) { const x = 1 + ((rng() * 14) | 0), h = 6 + ((rng() * 9) | 0); g.fillStyle = rgb(...jitter(hex('#5a9a3a'), 25)); g.fillRect(x, 16 - h, 1, h); } },
  fern: g => { g.clearRect(0, 0, 16, 16); g.fillStyle = '#3a7a2a'; for (let y = 2; y < 16; y++) { const w = Math.min(6, (16 - y) >> 1); g.fillRect(8 - w, y, w * 2, 1); } g.fillStyle = '#2a5a1a'; g.fillRect(7, 2, 2, 14); },
  poppy: g => { g.clearRect(0, 0, 16, 16); g.fillStyle = '#3a7a2a'; g.fillRect(7, 8, 2, 8); g.fillRect(5, 11, 2, 1); g.fillStyle = '#d4201a'; g.fillRect(5, 3, 6, 5); g.fillStyle = '#1a1a1a'; g.fillRect(7, 5, 2, 1); },
  dandelion: g => { g.clearRect(0, 0, 16, 16); g.fillStyle = '#3a7a2a'; g.fillRect(7, 9, 2, 7); g.fillStyle = '#f8d830'; g.fillRect(6, 5, 4, 4); g.fillStyle = '#e8a818'; g.fillRect(7, 6, 2, 2); },
  iron_ore: g => { T.stone(g); for (let i = 0; i < 6; i++) { const x = rng() * 13 | 0, y = rng() * 13 | 0; g.fillStyle = '#d8af93'; g.fillRect(x, y, 2, 2); g.fillStyle = '#a37b63'; g.fillRect(x + 1, y + 1, 2, 1); } },
  planks: g => { noise(g, '#a2834f', 10); g.fillStyle = '#7a6038'; for (const y of [3, 7, 11, 15]) g.fillRect(0, y, 16, 1); g.fillRect(5, 0, 1, 4); g.fillRect(12, 4, 1, 4); g.fillRect(3, 8, 1, 4); g.fillRect(10, 12, 1, 4); },
  purpur: g => { noise(g, '#a77ba7', 10); g.fillStyle = '#8a5f8a'; for (const v of [0, 8]) { g.fillRect(0, v, 16, 1); g.fillRect(v, 0, 1, 16); } },
  nether_bricks: g => { g.fillStyle = '#2c1316'; g.fillRect(0, 0, 16, 16); for (let r = 0; r < 4; r++) for (let c = 0; c < 2; c++) { const x = c * 8 + (r % 2) * 4, y = r * 4; g.fillStyle = rgb(...jitter(hex('#4a1e22'), 12)); g.fillRect(x % 16, y, 7, 3); if (x + 7 > 16) g.fillRect(0, y, (x + 7) % 16, 3); } },
  blackstone: g => { noise(g, '#2a2528', 14); speckle(g, '#3c3539', 30, 16, 2, 1); speckle(g, '#18151a', 20); },
  portal_frame: g => { noise(g, '#4f7a64', 10); g.fillStyle = '#2a4a3a'; g.fillRect(4, 4, 8, 8); g.fillStyle = '#1d3a2c'; g.fillRect(6, 6, 4, 4); g.strokeStyle = '#d8dca0'; g.strokeRect(0.5, 0.5, 15, 15); },
  endstone: g => { noise(g, '#dbdea0', 12); speckle(g, '#c5c78a', 25, 16, 2, 1); },
  iron_block: g => { noise(g, '#dcdcdc', 6); g.fillStyle = '#bfbfbf'; g.fillRect(0, 15, 16, 1); g.fillRect(15, 0, 1, 16); g.fillStyle = '#f2f2f2'; g.fillRect(0, 0, 16, 1); },
  gold_block: g => { noise(g, '#f5d33a', 8); g.fillStyle = '#d4a91e'; g.fillRect(0, 15, 16, 1); g.fillRect(15, 0, 1, 16); g.fillStyle = '#fff59a'; g.fillRect(0, 0, 16, 1); },
  diamond_block: g => { noise(g, '#62e0d8', 8); g.fillStyle = '#3cb5ad'; g.fillRect(0, 15, 16, 1); g.fillRect(15, 0, 1, 16); g.fillStyle = '#c8fff9'; g.fillRect(0, 0, 16, 1); },
  emerald_block: g => { noise(g, '#3ed46a', 8); g.fillStyle = '#20a04a'; g.fillRect(0, 15, 16, 1); g.fillRect(15, 0, 1, 16); },
  beacon: g => { g.fillStyle = '#bdf6f2'; g.fillRect(0, 0, 16, 16); g.fillStyle = '#7fdfe0'; g.fillRect(1, 1, 14, 14); g.fillStyle = '#2b2b38'; g.fillRect(3, 3, 10, 10); g.fillStyle = '#d6fffd'; g.fillRect(5, 5, 6, 6); },
  tnt_side: g => { noise(g, '#d23a2a', 10); g.fillStyle = '#f2f2f2'; g.fillRect(0, 5, 16, 6); g.fillStyle = '#222'; g.fillRect(3, 7, 2, 2); g.fillRect(7, 7, 2, 2); g.fillRect(11, 7, 2, 2); },
  tnt_top: g => { noise(g, '#d23a2a', 10); g.fillStyle = '#f2e6c8'; g.fillRect(6, 6, 4, 4); g.fillStyle = '#333'; g.fillRect(7, 7, 2, 2); },
  bricks: g => { noise(g, '#9a5a48', 12); g.fillStyle = '#c8bcb0'; for (const y of [3, 7, 11, 15]) g.fillRect(0, y, 16, 1); for (let r = 0; r < 4; r++) { const off = r % 2 ? 4 : 0; for (let x = off; x < 16; x += 8) g.fillRect(x, r * 4, 1, 3); } },
  bookshelf: g => { T.planks(g); const cols = ['#7a2a2a', '#2a4a7a', '#3a6a2a', '#7a6a2a', '#5a2a6a']; for (const y of [1, 9]) for (let x = 1; x < 15; x += 2) { g.fillStyle = cols[(rng() * 5) | 0]; g.fillRect(x, y, 2, 6); } },
  spawner: g => { g.clearRect(0, 0, 16, 16); g.fillStyle = '#1d2a35'; for (let i = 0; i < 16; i += 5) { g.fillRect(i, 0, 1, 16); g.fillRect(0, i, 16, 1); } g.fillRect(15, 0, 1, 16); g.fillRect(0, 15, 16, 1); },
  bone: g => { noise(g, '#e8e3cc', 6); g.fillStyle = '#cfc8a8'; g.fillRect(0, 0, 16, 2); g.fillRect(0, 14, 16, 2); },
  podzol: g => { noise(g, '#5c3f1d', 16); speckle(g, '#7a5426', 25); },
  soul: g => { noise(g, '#51402f', 14); speckle(g, '#3a2c20', 25); },
  moss: g => { noise(g, '#5a7d2c', 16); speckle(g, '#6d9437', 25); speckle(g, '#47661f', 20); },
  chorus: g => { noise(g, '#8a5d8a', 14); speckle(g, '#c8a5d8', 20); },
  wood_dark: g => { noise(g, '#3d2814', 10); g.fillStyle = '#2a1b0c'; for (let x = 1; x < 16; x += 3) g.fillRect(x, 0, 1, 16); },
  glass: g => { g.clearRect(0, 0, 16, 16); g.fillStyle = 'rgba(220,240,255,0.25)'; g.fillRect(0, 0, 16, 16); g.fillStyle = '#e8f6ff'; g.fillRect(0, 0, 16, 1); g.fillRect(0, 15, 16, 1); g.fillRect(0, 0, 1, 16); g.fillRect(15, 0, 1, 16); g.fillRect(3, 3, 2, 1); g.fillRect(4, 4, 1, 1); },
  lava: g => { noise(g, '#d9561a', 25); speckle(g, '#ffb02e', 25, 16, 2, 1); },
  portal: g => { noise(g, '#6a20c8', 30); speckle(g, '#b060ff', 30); },
  hay: g => { noise(g, '#c9a422', 12); g.fillStyle = '#9c7d12'; g.fillRect(0, 3, 16, 1); g.fillRect(0, 12, 16, 1); },
  dispenser_face: g => { T.cobble(g); g.fillStyle = '#222'; g.fillRect(5, 5, 6, 6); g.fillStyle = '#555'; g.fillRect(6, 6, 4, 4); g.fillStyle = '#111'; g.fillRect(7, 7, 2, 2); },
  rail: g => { g.clearRect(0, 0, 16, 16); g.fillStyle = '#6b5133'; for (let y = 1; y < 16; y += 4) g.fillRect(1, y, 14, 2); g.fillStyle = '#9a9a9a'; g.fillRect(3, 0, 1, 16); g.fillRect(12, 0, 1, 16); },

  // ---- ores
  coal_ore: g => { T.stone(g); oreSpots(g, '#2a2a2a', '#111111'); },
  gold_ore: g => { T.stone(g); oreSpots(g, '#f8e04a', '#c79a1c'); },
  redstone_ore: g => { T.stone(g); oreSpots(g, '#ff2a1a', '#a01010'); },
  diamond_ore: g => { T.stone(g); oreSpots(g, '#7ff5ee', '#2fb5ad'); },
  // ---- stone family
  mossy_stonebrick: g => { T.stonebrick(g); speckle(g, '#5b7d2e', 30, 16, 2, 1); speckle(g, '#6d9437', 12); },
  cracked_stonebrick: g => { T.stonebrick(g); g.fillStyle = '#4a4a4a'; for (let i = 0; i < 9; i++) g.fillRect(3 + i, 2 + ((i * 7) % 11), 1, 2); },
  chiseled_stonebrick: g => { noise(g, '#7a7a7a', 8); g.strokeStyle = '#555'; g.strokeRect(1.5, 1.5, 13, 13); g.strokeRect(4.5, 4.5, 7, 7); },
  deepslate_tiles: g => { noise(g, '#3c3c42', 8); g.fillStyle = '#26262b'; for (const v of [0, 4, 8, 12]) { g.fillRect(0, v, 16, 1); g.fillRect(v, 0, 1, 16); } },
  smooth_stone: g => { noise(g, '#a0a0a0', 6); g.fillStyle = '#7a7a7a'; g.fillRect(0, 0, 16, 1); g.fillRect(0, 15, 16, 1); },
  bedrock: g => { noise(g, '#565656', 40); speckle(g, '#222', 40, 16, 2, 2); },
  coarse_dirt: g => { T.dirt(g); speckle(g, '#5a4632', 30); speckle(g, '#8a8a8a', 10); },
  soul_sand: g => { noise(g, '#4f3d2e', 12); g.fillStyle = '#2e2218'; for (const [x, y] of [[3, 4], [10, 3], [6, 10], [12, 11]]) { g.fillRect(x, y, 2, 1); g.fillRect(x, y + 2, 1, 1); g.fillRect(x + 1, y + 2, 1, 1); } },
  bone_side: g => { noise(g, '#e5dfc6', 5); g.fillStyle = '#c9c2a4'; for (const y of [2, 7, 12]) g.fillRect(0, y, 16, 1); },
  bone_top: g => { noise(g, '#e5dfc6', 5); g.fillStyle = '#b8b090'; g.fillRect(4, 4, 8, 8); g.fillStyle = '#d8d1b6'; g.fillRect(6, 6, 4, 4); },
  // ---- wood family
  spruce_planks: g => { noise(g, '#6b4e2e', 8); g.fillStyle = '#4e3820'; for (const y of [3, 7, 11, 15]) g.fillRect(0, y, 16, 1); g.fillRect(5, 0, 1, 4); g.fillRect(12, 4, 1, 4); g.fillRect(3, 8, 1, 4); g.fillRect(10, 12, 1, 4); },
  spruce_log: g => { noise(g, '#3b2a18', 8); g.fillStyle = '#26190c'; for (let x = 1; x < 16; x += 3) g.fillRect(x, 0, 1, 16); },
  dark_oak_planks: g => { noise(g, '#45301a', 8); g.fillStyle = '#2e1f10'; for (const y of [3, 7, 11, 15]) g.fillRect(0, y, 16, 1); g.fillRect(6, 0, 1, 4); g.fillRect(13, 4, 1, 4); g.fillRect(2, 8, 1, 4); g.fillRect(9, 12, 1, 4); },
  crafting_top: g => { T.planks(g); g.fillStyle = '#5a4020'; g.fillRect(0, 0, 16, 2); g.fillRect(0, 14, 16, 2); g.fillRect(0, 0, 2, 16); g.fillRect(14, 0, 2, 16); g.fillStyle = '#3a2a14'; for (const v of [5, 10]) { g.fillRect(2, v, 12, 1); g.fillRect(v, 2, 1, 12); } },
  crafting_side: g => { T.planks(g); g.fillStyle = '#5a4020'; g.fillRect(0, 0, 16, 3); g.fillStyle = '#9a9a9a'; g.fillRect(3, 5, 2, 7); g.fillRect(2, 5, 4, 2); g.fillStyle = '#6b5133'; g.fillRect(11, 5, 2, 8); g.fillStyle = '#9a9a9a'; g.fillRect(10, 4, 4, 3); },
  crafting_front: g => { T.planks(g); g.fillStyle = '#5a4020'; g.fillRect(0, 0, 16, 3); g.fillStyle = '#6b5133'; g.fillRect(4, 6, 1, 8); g.fillRect(11, 6, 1, 8); g.fillStyle = '#aaa'; g.fillRect(2, 5, 5, 2); g.fillRect(9, 5, 5, 2); },
  furnace_side: g => { noise(g, '#7a7a7a', 10); speckle(g, '#5e5e5e', 25, 16, 2, 1); },
  furnace_top: g => { noise(g, '#8a8a8a', 8); g.fillStyle = '#5e5e5e'; g.fillRect(0, 0, 16, 1); g.fillRect(0, 15, 16, 1); },
  furnace_front: g => { T.furnace_side(g); g.fillStyle = '#3a3a3a'; g.fillRect(3, 2, 10, 4); g.fillStyle = '#1a1a1a'; g.fillRect(4, 9, 8, 5); g.fillStyle = '#4a4a4a'; g.fillRect(3, 8, 10, 1); },
  furnace_front_on: g => { T.furnace_front(g); g.fillStyle = '#ff9a2a'; g.fillRect(5, 11, 6, 3); g.fillStyle = '#ffd84a'; g.fillRect(6, 12, 4, 2); },
  chest_front: g => { noise(g, '#a5732e', 8); g.fillStyle = '#5a3a14'; g.fillRect(0, 0, 16, 1); g.fillRect(0, 6, 16, 1); g.fillRect(0, 15, 16, 1); g.fillRect(0, 0, 1, 16); g.fillRect(15, 0, 1, 16); g.fillStyle = '#c8c8c8'; g.fillRect(7, 5, 2, 4); },
  chest_side: g => { noise(g, '#a5732e', 8); g.fillStyle = '#5a3a14'; g.fillRect(0, 0, 16, 1); g.fillRect(0, 6, 16, 1); g.fillRect(0, 15, 16, 1); g.fillRect(0, 0, 1, 16); g.fillRect(15, 0, 1, 16); },
  chest_top: g => { noise(g, '#a5732e', 8); g.fillStyle = '#5a3a14'; g.strokeStyle = '#5a3a14'; g.strokeRect(0.5, 0.5, 15, 15); },
  barrel_side: g => { noise(g, '#7a5a34', 8); g.fillStyle = '#4a3418'; g.fillRect(0, 2, 16, 1); g.fillRect(0, 13, 16, 1); for (let x = 0; x < 16; x += 4) g.fillRect(x, 0, 1, 16); },
  barrel_top: g => { noise(g, '#7a5a34', 8); g.strokeStyle = '#4a3418'; g.strokeRect(1.5, 1.5, 13, 13); g.fillStyle = '#2a1a08'; g.fillRect(6, 6, 4, 4); },
  // ---- redstone family
  redstone_lamp: g => { noise(g, '#5a3a22', 10); g.fillStyle = '#8a5a30'; for (const v of [3, 8, 12]) { g.fillRect(v, 0, 1, 16); g.fillRect(0, v, 16, 1); } },
  redstone_lamp_on: g => { noise(g, '#f2c060', 14); g.fillStyle = '#fff0b0'; for (const v of [3, 8, 12]) { g.fillRect(v, 0, 1, 16); g.fillRect(0, v, 16, 1); } },
  redstone_block: g => { noise(g, '#b01408', 14); g.fillStyle = '#7a0a04'; g.fillRect(0, 0, 16, 1); g.fillRect(0, 0, 1, 16); speckle(g, '#ff3a2a', 18); },
  piston_side: g => { noise(g, '#7a7a7a', 8); g.fillStyle = '#a5844f'; g.fillRect(0, 0, 16, 4); g.fillStyle = '#5a5a5a'; g.fillRect(7, 4, 2, 12); },
  piston_top: g => { noise(g, '#a5844f', 8); g.fillStyle = '#5a4020'; g.strokeStyle = '#5a4020'; g.strokeRect(0.5, 0.5, 15, 15); g.fillStyle = '#8a8a8a'; g.fillRect(6, 6, 4, 4); },
  hopper: g => { noise(g, '#4a4a4e', 8); g.fillStyle = '#2a2a2e'; g.fillRect(3, 3, 10, 10); g.fillStyle = '#1a1a1e'; g.fillRect(6, 6, 4, 4); },
  // ---- end family
  purpur_pillar: g => { noise(g, '#a77ba7', 8); g.fillStyle = '#8a5f8a'; for (let x = 2; x < 16; x += 4) g.fillRect(x, 0, 1, 16); },
  purpur_pillar_top: g => { noise(g, '#a77ba7', 8); g.strokeStyle = '#8a5f8a'; g.strokeRect(2.5, 2.5, 11, 11); },
  end_stone_bricks: g => { noise(g, '#e2e4ab', 8); g.fillStyle = '#b8b97e'; for (const y of [0, 8]) g.fillRect(0, y, 16, 1); g.fillRect(8, 0, 1, 8); g.fillRect(0, 8, 1, 8); },
  magenta_glass: g => { g.fillStyle = 'rgba(200,80,210,0.55)'; g.fillRect(0, 0, 16, 16); g.fillStyle = 'rgba(240,160,250,0.9)'; g.fillRect(0, 0, 16, 1); g.fillRect(0, 15, 16, 1); g.fillRect(0, 0, 1, 16); g.fillRect(15, 0, 1, 16); },
  enchant_top: g => { noise(g, '#b8242c', 10); g.fillStyle = '#1a1a2a'; g.fillRect(0, 0, 16, 2); g.fillRect(0, 14, 16, 2); g.fillRect(0, 0, 2, 16); g.fillRect(14, 0, 2, 16); g.fillStyle = '#5ce8e0'; g.fillRect(0, 0, 2, 2); g.fillRect(14, 0, 2, 2); g.fillRect(0, 14, 2, 2); g.fillRect(14, 14, 2, 2); },
  enchant_side: g => { noise(g, '#16111f', 8); g.fillStyle = '#b8242c'; g.fillRect(0, 0, 16, 4); g.fillStyle = '#5ce8e0'; g.fillRect(2, 2, 2, 2); g.fillRect(12, 2, 2, 2); },
  end_portal: g => { g.fillStyle = '#050a14'; g.fillRect(0, 0, 16, 16); speckle(g, '#2a6a7a', 10); speckle(g, '#9af0e0', 5); speckle(g, '#ffffff', 2); },
  cauldron: g => { noise(g, '#3a3a3e', 8); g.fillStyle = '#26262a'; g.fillRect(0, 0, 16, 2); g.fillRect(0, 14, 16, 2); g.fillRect(4, 6, 8, 6); },
  // ---- transparent / decorative
  iron_bars: g => { g.clearRect(0, 0, 16, 16); g.fillStyle = '#6a6a6a'; for (const x of [1, 6, 10, 14]) g.fillRect(x, 0, 1, 16); g.fillRect(0, 1, 16, 1); g.fillRect(0, 14, 16, 1); },
  cobweb: g => { g.clearRect(0, 0, 16, 16); g.strokeStyle = 'rgba(240,240,240,0.9)'; g.beginPath(); g.moveTo(0, 0); g.lineTo(16, 16); g.moveTo(16, 0); g.lineTo(0, 16); g.moveTo(8, 0); g.lineTo(8, 16); g.moveTo(0, 8); g.lineTo(16, 8); g.stroke(); g.strokeRect(4.5, 4.5, 7, 7); },
  wheat: g => { g.clearRect(0, 0, 16, 16); for (let i = 0; i < 6; i++) { const x = 1 + i * 2.6 | 0; g.fillStyle = '#6a8a2a'; g.fillRect(x, 7, 1, 9); g.fillStyle = rgb(...jitter(hex('#d8b84a'), 18)); g.fillRect(x - 1, 2 + (i % 2), 3, 6); } },
  dead_bush: g => { g.clearRect(0, 0, 16, 16); g.fillStyle = '#7a5a2a'; g.fillRect(7, 6, 2, 10); g.fillRect(4, 4, 1, 5); g.fillRect(5, 8, 2, 1); g.fillRect(11, 3, 1, 6); g.fillRect(9, 8, 2, 1); g.fillRect(2, 2, 1, 3); g.fillRect(13, 1, 1, 3); },
  vine: g => { g.clearRect(0, 0, 16, 16); for (let i = 0; i < 55; i++) { g.fillStyle = rng() < 0.5 ? '#3a7a1c' : '#2c6214'; g.fillRect((rng() * 16) | 0, (rng() * 16) | 0, 1, 2); } },
  oak_door: g => { T.planks(g); g.fillStyle = '#7a6038'; g.fillRect(2, 2, 12, 5); g.fillRect(2, 9, 12, 5); g.fillStyle = '#3a2a14'; g.fillRect(12, 7, 2, 2); },
  dark_door: g => { T.dark_oak_planks(g); g.fillStyle = '#2a1a0a'; g.fillRect(3, 2, 4, 5); g.fillRect(9, 2, 4, 5); g.fillStyle = '#888'; g.fillRect(12, 8, 2, 1); },
  iron_door: g => { noise(g, '#c8c8c8', 6); g.fillStyle = '#8a8a8a'; g.fillRect(3, 2, 4, 4); g.fillRect(9, 2, 4, 4); g.fillRect(2, 9, 12, 1); },
  trapdoor: g => { T.planks(g); g.fillStyle = '#4a3418'; g.fillRect(2, 2, 3, 3); g.fillRect(11, 2, 3, 3); g.fillRect(2, 11, 3, 3); g.fillRect(11, 11, 3, 3); },
  white_wool: g => { noise(g, '#e8e8e8', 8); },
  terracotta: g => { noise(g, '#985e43', 8); },
  glowstone: g => { noise(g, '#d8a04a', 30); speckle(g, '#fff0a0', 20, 16, 2, 2); },
  shulker_box: g => { noise(g, '#8e5f9c', 8); g.fillStyle = '#6f4580'; g.fillRect(0, 6, 16, 2); },
  pumpkin_face: g => { noise(g, '#d87a14', 10); g.fillStyle = '#3a1a00'; g.fillRect(3, 4, 3, 3); g.fillRect(10, 4, 3, 3); g.fillRect(3, 10, 10, 2); g.fillRect(5, 12, 2, 1); g.fillRect(9, 12, 2, 1); },
  pumpkin_side: g => { noise(g, '#d87a14', 10); g.fillStyle = '#a85a08'; for (const x of [3, 8, 12]) g.fillRect(x, 0, 1, 16); },
  mushroom_cap: g => { noise(g, '#c41e1e', 10); g.fillStyle = '#f2f2f2'; for (const [x, y, w] of [[2, 2, 3], [10, 1, 3], [6, 8, 4], [12, 10, 3], [1, 11, 3]]) g.fillRect(x, y, w, w - 1); },
  mushroom_stem: g => { noise(g, '#e4dccb', 6); g.fillStyle = '#cfc6b0'; for (let x = 1; x < 16; x += 4) g.fillRect(x, 0, 1, 16); },
  magma: g => { noise(g, '#7a2a0a', 14); g.fillStyle = '#ff8a1a'; for (const [x, y] of [[2, 3], [9, 2], [5, 9], [12, 11], [1, 13]]) g.fillRect(x, y, 3, 1); },
  gold_rail: g => { T.rail(g); g.fillStyle = '#f8d830'; g.fillRect(3, 0, 1, 16); g.fillRect(12, 0, 1, 16); g.fillStyle = '#c01818'; g.fillRect(7, 7, 2, 2); },
};

export function tex(name) {
  return canvasTex(16, g => T[name](g), name);
}

// Materials ------------------------------------------------------------------
const matCache = new Map();
export function mat(name, opts = {}) {
  const key = name + JSON.stringify(opts);
  if (matCache.has(key)) return matCache.get(key);
  const m = new THREE.MeshLambertMaterial({ map: tex(name), ...opts });
  matCache.set(key, m);
  return m;
}
// Six-sided block materials: [px, nx, py, ny, pz, nz]
const BLOCKS = {
  grass: ['grass_side', 'grass_side', 'grass_top', 'dirt', 'grass_side', 'grass_side'],
  snow: ['snow_side', 'snow_side', 'snow_top', 'dirt', 'snow_side', 'snow_side'],
  mycelium: ['mycelium_side', 'mycelium_side', 'mycelium_top', 'dirt', 'mycelium_side', 'mycelium_side'],
  swamp: ['swamp_side', 'swamp_side', 'swamp_top', 'dirt', 'swamp_side', 'swamp_side'],
  warped_nylium: ['warped_nylium_side', 'warped_nylium_side', 'warped_nylium_top', 'netherrack', 'warped_nylium_side', 'warped_nylium_side'],
  warped_stem_b: ['warped_stem', 'warped_stem', 'warped_stem_top', 'warped_stem_top', 'warped_stem', 'warped_stem'],
  log: ['log_side', 'log_side', 'log_top', 'log_top', 'log_side', 'log_side'],
  tnt: ['tnt_side', 'tnt_side', 'tnt_top', 'tnt_top', 'tnt_side', 'tnt_side'],
  dispenser: ['cobble', 'cobble', 'cobble', 'cobble', 'dispenser_face', 'cobble'],
  crafting_table: ['crafting_side', 'crafting_side', 'crafting_top', 'planks', 'crafting_front', 'crafting_side'],
  furnace: ['furnace_side', 'furnace_side', 'furnace_top', 'furnace_top', 'furnace_front', 'furnace_side'],
  furnace_on: ['furnace_side', 'furnace_side', 'furnace_top', 'furnace_top', 'furnace_front_on', 'furnace_side'],
  chest: ['chest_side', 'chest_side', 'chest_top', 'chest_top', 'chest_front', 'chest_side'],
  barrel: ['barrel_side', 'barrel_side', 'barrel_top', 'barrel_top', 'barrel_side', 'barrel_side'],
  bone_block: ['bone_side', 'bone_side', 'bone_top', 'bone_top', 'bone_side', 'bone_side'],
  purpur_pillar_b: ['purpur_pillar', 'purpur_pillar', 'purpur_pillar_top', 'purpur_pillar_top', 'purpur_pillar', 'purpur_pillar'],
  piston: ['piston_side', 'piston_side', 'piston_top', 'furnace_top', 'piston_side', 'piston_side'],
  spruce_log_b: ['spruce_log', 'spruce_log', 'log_top', 'log_top', 'spruce_log', 'spruce_log'],
  enchanting_table: ['enchant_side', 'enchant_side', 'enchant_top', 'obsidian', 'enchant_side', 'enchant_side'],
  cactus: ['cactus_side', 'cactus_side', 'cactus_top', 'cactus_top', 'cactus_side', 'cactus_side'],
  birch_log_b: ['birch_log', 'birch_log', 'log_top', 'log_top', 'birch_log', 'birch_log'],
  pumpkin: ['pumpkin_side', 'pumpkin_side', 'pumpkin_side', 'pumpkin_side', 'pumpkin_face', 'pumpkin_side'],
};
const TRANSPARENT = new Set(['wheat', 'iron_bars', 'cobweb', 'dead_bush', 'vine', 'rail', 'gold_rail', 'spawner', 'magenta_glass', 'tall_grass', 'fern', 'poppy', 'dandelion', 'spruce_leaves', 'birch_leaves']);
const blockCache = new Map();
export function blockMat(name) {
  if (blockCache.has(name)) return blockCache.get(name);
  let m;
  if (BLOCKS[name]) m = BLOCKS[name].map(n => mat(n));
  else if (name === 'leaves') m = new THREE.MeshLambertMaterial({ map: tex('leaves'), alphaTest: 0.5, side: THREE.DoubleSide });
  else if (name === 'glass') m = new THREE.MeshLambertMaterial({ map: tex('glass'), transparent: true, depthWrite: false });
  else if (name === 'spawner') m = new THREE.MeshLambertMaterial({ map: tex('spawner'), transparent: true, alphaTest: 0.3, side: THREE.DoubleSide });
  else if (name === 'portal') m = new THREE.MeshBasicMaterial({ map: tex('portal'), transparent: true, opacity: 0.8, side: THREE.DoubleSide });
  else if (name === 'lava') m = new THREE.MeshBasicMaterial({ map: tex('lava') });
  else if (name === 'magenta_glass') m = new THREE.MeshLambertMaterial({ map: tex('magenta_glass'), transparent: true, depthWrite: false });
  else if (name === 'end_portal') m = new THREE.MeshBasicMaterial({ map: tex('end_portal') });
  else if (name === 'glowstone' || name === 'redstone_lamp_on' || name === 'shroomlight') m = new THREE.MeshBasicMaterial({ map: tex(name) });
  else if (TRANSPARENT.has(name)) m = new THREE.MeshLambertMaterial({ map: tex(name), alphaTest: 0.4, side: THREE.DoubleSide });
  else m = mat(name);
  blockCache.set(name, m);
  return m;
}

// Small face textures for mobs (8x8)
export function faceTex(kind) {
  return canvasTex(8, g => {
    const F = {
      zombie: () => { noiseN(g, '#4f8a3a', 12, 8); g.fillStyle = '#1b2b14'; g.fillRect(1, 3, 2, 1); g.fillRect(5, 3, 2, 1); g.fillStyle = '#2e4d22'; g.fillRect(3, 5, 2, 1); },
      husk: () => { noiseN(g, '#8f7c58', 10, 8); g.fillStyle = '#2a2214'; g.fillRect(1, 3, 2, 1); g.fillRect(5, 3, 2, 1); g.fillStyle = '#5a4a30'; g.fillRect(2, 6, 4, 1); },
      drowned: () => { noiseN(g, '#4fa59a', 12, 8); g.fillStyle = '#9ef8ff'; g.fillRect(1, 3, 2, 1); g.fillRect(5, 3, 2, 1); g.fillStyle = '#2b6b66'; g.fillRect(3, 5, 2, 1); },
      shambler: () => { noiseN(g, '#4f8a3a', 12, 8); g.fillStyle = '#c33'; g.fillRect(1, 3, 2, 1); g.fillRect(5, 3, 2, 1); g.fillStyle = '#3d6b2c'; g.fillRect(3, 3, 2, 4); },
      creeper: () => { noiseN(g, '#4fb83c', 25, 8); g.fillStyle = '#0b0b0b'; g.fillRect(1, 2, 2, 2); g.fillRect(5, 2, 2, 2); g.fillRect(3, 4, 2, 2); g.fillRect(2, 5, 1, 2); g.fillRect(5, 5, 1, 2); },
      spitter: () => { noiseN(g, '#3a7d2a', 25, 8); g.fillStyle = '#ff8a1a'; g.fillRect(1, 2, 2, 2); g.fillRect(5, 2, 2, 2); g.fillStyle = '#0b0b0b'; g.fillRect(2, 4, 4, 3); },
      creeper_skin: () => { noiseN(g, '#4fb83c', 35, 8); },
      spitter_skin: () => { noiseN(g, '#3a7d2a', 35, 8); speckleN(g, '#d8741a', 4, 8); },
      enderman: () => { noiseN(g, '#141414', 6, 8); g.fillStyle = '#d27bff'; g.fillRect(0, 4, 3, 1); g.fillRect(5, 4, 3, 1); g.fillStyle = '#f3c4ff'; g.fillRect(1, 4, 1, 1); g.fillRect(6, 4, 1, 1); },
      sheep: () => { noiseN(g, '#e8a7b8', 8, 8); g.fillStyle = '#2a2a2a'; g.fillRect(1, 3, 1, 1); g.fillRect(6, 3, 1, 1); g.fillStyle = '#f2c7d2'; g.fillRect(3, 5, 2, 1); },
      wool: () => { noiseN(g, '#f49cbb', 14, 8); },
      cow: () => { noiseN(g, '#a51f1f', 10, 8); g.fillStyle = '#eee'; g.fillRect(2, 0, 3, 3); g.fillRect(5, 5, 3, 3); },
      cowface: () => { noiseN(g, '#a51f1f', 10, 8); g.fillStyle = '#111'; g.fillRect(1, 3, 1, 1); g.fillRect(6, 3, 1, 1); g.fillStyle = '#b8b8b8'; g.fillRect(2, 5, 4, 3); },
      shulker: () => { noiseN(g, '#8e5f9c', 10, 8); g.fillStyle = '#6f4580'; g.fillRect(0, 7, 8, 1); },
      endermite: () => { noiseN(g, '#4a3f55', 14, 8); speckleN(g, '#7a5f9a', 5, 8); },
      egg: () => { noiseN(g, '#1a0f24', 8, 8); speckleN(g, '#6a2a9a', 8, 8); },
      disc: () => { g.fillStyle = '#111'; g.fillRect(0, 0, 8, 8); g.fillStyle = '#2a2a2a'; g.fillRect(1, 1, 6, 6); g.fillStyle = '#e06030'; g.fillRect(3, 3, 2, 2); g.fillStyle = '#4a4a4a'; g.fillRect(2, 1, 4, 1); },
    };
    F[kind]();
  }, 'face_' + kind);
}
function noiseN(g, base, v, size) { noise(g, base, v, size); }
function speckleN(g, color, n, size) { speckle(g, color, n, size); }


// ============================================================================
// Item icons (drawn in code, 32x32). Block items are isometric cubes.
// ============================================================================
const ICON_BLOCKS = {
  sand: ['sand', 'sand', 'sand'],
  glass: ['glass', 'glass', 'glass'],
  obsidian: ['obsidian', 'obsidian', 'obsidian'],
  oak_log: ['log_top', 'log_side', 'log_side'],
  oak_planks: ['planks', 'planks', 'planks'],
  cobblestone: ['cobble', 'cobble', 'cobble'],
  stone: ['stone', 'stone', 'stone'],
  coal_ore: ['coal_ore', 'coal_ore', 'coal_ore'],
  iron_ore: ['iron_ore', 'iron_ore', 'iron_ore'],
  gold_ore: ['gold_ore', 'gold_ore', 'gold_ore'],
  redstone_ore: ['redstone_ore', 'redstone_ore', 'redstone_ore'],
  diamond_ore: ['diamond_ore', 'diamond_ore', 'diamond_ore'],
  crafting_table: ['crafting_top', 'crafting_front', 'crafting_side'],
  furnace: ['furnace_top', 'furnace_front', 'furnace_side'],
  furnace_lit: ['furnace_top', 'furnace_front_on', 'furnace_side'],
  tnt: ['tnt_top', 'tnt_side', 'tnt_side'],
  carved_pumpkin: ['pumpkin_side', 'pumpkin_face', 'pumpkin_side'],
  oak_leaves: ['leaves', 'leaves', 'leaves'],
  chest: ['chest_top', 'chest_front', 'chest_side'],
  grass_block: ['grass_top', 'grass_side', 'grass_side'],
  netherrack: ['netherrack', 'netherrack', 'netherrack'],
  end_stone: ['endstone', 'endstone', 'endstone'],
  beacon: ['beacon', 'beacon', 'beacon'],
  enchanting_table: ['enchant_top', 'enchant_side', 'enchant_side'],
  redstone_lamp: ['redstone_lamp_on', 'redstone_lamp_on', 'redstone_lamp_on'],
  bookshelf: ['planks', 'bookshelf', 'bookshelf'],
  spawner: ['spawner', 'spawner', 'spawner'],
  iron_block: ['iron_block', 'iron_block', 'iron_block'],
};
function isoCube(g, [top, left, right]) {
  const draw = (name, a, b, c, d, e, f, shade) => {
    g.setTransform(a, b, c, d, e, f);
    g.drawImage(tex(name).image, 0, 0);
    if (shade) { g.fillStyle = `rgba(0,0,0,${shade})`; g.fillRect(0, 0, 16, 16); }
  };
  g.imageSmoothingEnabled = false;
  draw(top, 15 / 16, 7.5 / 16, -15 / 16, 7.5 / 16, 16, 1, 0);
  draw(left, 15 / 16, 7.5 / 16, 0, 15 / 16, 1, 8.5, 0.22);
  draw(right, 15 / 16, -7.5 / 16, 0, 15 / 16, 16, 16, 0.4);
  g.setTransform(1, 0, 0, 1, 0, 0);
}
// Pixel helpers on a 16x16 grid, drawn 2x
function px(g, x, y, c) { g.fillStyle = c; g.fillRect(x * 2, y * 2, 2, 2); }
function blob(g, cx, cy, rx, ry, cols, seed) {
  const r = mulberry32(seed);
  for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
    const d = ((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2 + (r() - 0.5) * 0.35;
    if (d > 1) continue;
    const light = (x - cx) + (y - cy) < -1;
    const edge = d > 0.7;
    px(g, x, y, edge ? cols[2] : light ? cols[0] : cols[1]);
  }
}
// draw a sprite from rows of chars using a palette
function sprite(g, rows, C, oy = 0) {
  rows.forEach((row, y) => [...row].forEach((ch, x) => { if (C[ch]) px(g, x, y + oy, C[ch]); }));
}
// diagonal bar from bottom-left to top-right (sticks, bones, arrows)
function diag(g, from, to, cols, w = 2) {
  for (let i = from; i <= to; i++) for (let k = 0; k < w; k++) px(g, i + k, 15 - i, cols[(i + k) % cols.length]);
}
// a bucket, with what's in it showing at the top
function bucket(g, fill, hi) {
  const rim = '#d8d8d8', side = '#a9a9a9', dark = '#6e6e6e';
  for (let y = 5; y <= 13; y++) { const w = y < 7 ? 6 : 6 - Math.floor((y - 7) / 3); for (let x = 8 - w; x < 8 + w; x++) px(g, x, y, x === 8 - w || x === 7 + w ? dark : y === 5 ? rim : side); }
  for (let x = 3; x < 13; x++) px(g, x, 6, fill);
  for (let x = 4; x < 12; x += 3) px(g, x, 6, hi);
  for (let x = 4; x < 12; x++) px(g, x, 3, dark);
  px(g, 3, 4, dark); px(g, 12, 4, dark);
}
// Hand-drawn 16x16 item sprites: each letter is a colour from the palette that follows
const TOOL_HEAD = ['', '', '     xxxxx', '    xooooxx', '        xooxx', '          xoox', '          xoox', '           xox', '           xox', '            x'];
const SPR = {
  iron_pickaxe: [TOOL_HEAD, { x: '#5a5a5a', o: '#d8d8d8' }, 'pick'],
  diamond_pickaxe: [TOOL_HEAD, { x: '#1d6e66', o: '#5fe8d8' }, 'pick'],
  iron_axe: [['', '', '       xx', '      xoox', '     xooox', '     xoooxx', '      xoxx', '       x'], { x: '#5a5a5a', o: '#d8d8d8' }, 'axe'],
  iron_helmet: [['', '', '', '', '    dddddddd', '   dllllllmmd', '  dlmmmmmmmmmd', '  dmmmmmmmmmmd', '  dmmd    dmmd', '  dmmd    dmmd', '  dddd    dddd'], { d: '#4a4a4a', l: '#ffffff', m: '#c6c6c6' }],
  golden_helmet: [['', '', '', '', '    dddddddd', '   dllllllmmd', '  dlmmmmmmmmmd', '  dmmmmmmmmmmd', '  dmmd    dmmd', '  dmmd    dmmd', '  dddd    dddd'], { d: '#8a5a10', l: '#fff6a0', m: '#f0c830' }],
  iron_chestplate: [['', '', '  dddd    dddd', ' dlmmd    dmmmd', ' dmmmddddddmmmd', ' dmmmmmmmmmmmmd', ' ddddmmmmmmdddd', '    dmmmmmmd', '    dmmlmmmd', '    dmmmmmmd', '    dmmmmmmd', '    dmmmmmmd', '    dddddddd'], { d: '#4a4a4a', l: '#ffffff', m: '#c6c6c6' }],
  diamond_chestplate: [['', '', '  dddd    dddd', ' dlmmd    dmmmd', ' dmmmddddddmmmd', ' dmmmmmmmmmmmmd', ' ddddmmmmmmdddd', '    dmmmmmmd', '    dmmlmmmd', '    dmmmmmmd', '    dmmmmmmd', '    dmmmmmmd', '    dddddddd'], { d: '#1d6e66', l: '#c8fff8', m: '#4fd8c8' }],
  iron_boots: [['', '', '', '', '', '', '  ddd    ddd', '  dmd    dmd', '  dmd    dmd', '  dmd    dmd', ' dmmd    dmmd', 'dlmmd    dmmmd', 'ddddd    ddddd'], { d: '#4a4a4a', l: '#ffffff', m: '#c6c6c6' }],
  shield: [['', '', '   dddddddddd', '   dwwwwmwwwd', '   dwwwwmwwwd', '   dwwwwmwwwd', '   dmmmmmmmmd', '   dwwwwmwwwd', '   dwwwwmwwwd', '   dwwwwmwwwd', '    dwwwmwwd', '     dwwwwd', '      dddd'], { d: '#3a2a14', w: '#9a7040', m: '#b8b8b8' }],
  enchanted_book: [['', '', '  dddddddddd', '  dppppppppbd', '  dpPppppppbd', '  dppppPpppbd', '  dppppppppbd', '  dpppPppppbd', '  dppppppPpbd', '  dpPppppppbd', '  dppppppppbd', '  dppppPpppbd', '  dddddddddd'], { d: '#2a1040', p: '#7a3ac0', P: '#f0b0ff', b: '#f0ead0' }],
  book: [['', '', '  dddddddddd', '  dppppppppbd', '  dppppppppbd', '  dpyyyyyypbd', '  dppppppppbd', '  dppppppppbd', '  dppppppppbd', '  dppppppppbd', '  dppppppppbd', '  dppppppppbd', '  dddddddddd'], { d: '#3a1a0a', p: '#8a4a20', y: '#e8c050', b: '#f0ead0' }],
  totem: [['', '     dddddd', '    dyyyyyyd', '    dyGyyGyd', '    dyyyyyyd', '    dyyYYyyd', '  ddyyyyyyyydd', '  dyyddyyddyyd', '  ddd dGGd ddd', '     dyyd', '     dyyd', '     dddd'], { d: '#6a4a08', y: '#f0c830', Y: '#c89a18', G: '#3ad04a' }],
  red_mushroom: [['', '', '', '    dddddddd', '   drrwrrrrwrd', '  drrrrrrwrrrd', '  drwrrrrrrrwd', '  dddddddddddd', '      dssd', '      dssd', '      dssd', '     ddssdd', '     dddddd'], { d: '#5a1010', r: '#d82a2a', w: '#f4f4f4', s: '#e8dcc0' }],
  nether_star: [['', '       w', '       w', '      wbw', '      wbw', ' wwwwwbbbwwwww', '   wwbbbbbww', '     wbbbw', '    wbw wbw', '   wb     bw', '  w         w'], { w: '#ffffff', b: '#e8f0ff' }],
  oak_sapling: [['', '', '     ll ll', '    lLLlLLl', '   lLLLLLLLl', '    lLLlLLl', '     lLLLl', '      lLl', '       s', '      ss', '       s', '      ss', '      ss'], { l: '#2a6a1a', L: '#5aa83a', s: '#6b4a22' }],
  compass: [['', '', '     dddddd', '    dggggggd', '   dggggrgggd', '   dgggrrgggd', '   dggrrggggd', '   dggwwggggd', '   dgwwgggggd', '   dggggggggd', '    dggggggd', '     dddddd'], { d: '#3a3a3a', g: '#b0b0b0', r: '#e02020', w: '#f4f4f4' }],
  clock: [['', '', '     dddddd', '    dyyyyyyd', '   dyybbbbyyd', '   dybbbwbbyd', '   dybbbwbbyd', '   dybbbwwbyd', '   dybbbbbbyd', '   dyybbbbyyd', '    dyyyyyyd', '     dddddd'], { d: '#6a4a08', y: '#f0c830', b: '#2a3a8a', w: '#f4f4f4' }],
  heart: [['', '', '', '   dd   dd', '  drrd ddrrd', ' drwrrdrrrrrd', ' drwrrrrrrrrd', ' drrrrrrrrrrd', '  drrrrrrrrd', '   drrrrrrd', '    drrrrd', '     drrd', '      dd'], { d: '#3a0808', r: '#e02a2a', w: '#ffb0b0' }],
  feather: [['', '            w', '           ww', '          wwg', '         wwwg', '        wwwg', '       wwwg', '      wwwg', '     wwwg', '    wwg', '   wg', '  s', ' s'], { w: '#f4f4f4', g: '#b8b8c8', s: '#8a8a8a' }],
  barrier: [['', '', '     rrrrrr', '    rr    rr', '   r     rr r', '   r    rr  r', '   r   rr   r', '   r  rr    r', '   r rr     r', '    rr    rr', '     rrrrrr'], { r: '#e02020' }],
  music_disc: [['', '', '     dddddd', '    dddddddd', '   ddgddddddd', '   ddddggdddd', '   dddgPPgddd', '   dddgPPgddd', '   ddddggdddd', '   ddddddddgd', '    dddddddd', '     dddddd'], { d: '#1a1a1a', g: '#404040', P: '#e05ab0' }],
  dragon_egg: [['', '', '      dddd', '     dddpdd', '    ddddddpd', '    dpdddddd', '   dddddpdddd', '   ddddddddpd', '   dpdddddddd', '   ddddpddddd', '    dddddddd', '     dddddd'], { d: '#14081a', p: '#7a2aa0' }],
  goat_horn: [['', '', '', '         ddd', '        dhhd', '       dhhd', '      dhhd', '     dhhhd', '   ddhhhd', '  dhhhhd', '  dhhdd', '   dd'], { d: '#5a4a30', h: '#d8c8a0' }],
  red_bed: [['', '', '', '', '', '', ' wwwwrrrrrrrrr', ' wwwwrrrrrrrrr', ' wwwwrrrrrrrrr', ' ppppppppppppp', ' p           p'], { w: '#f4f4f4', r: '#c02a2a', p: '#8a6230' }],
  banner: [['', '  ppppppppppp', '   cccccccc', '   cccccccc', '   cwwccwwc', '   cccccccc', '   cccccccc', '   cccccccc', '   cccccccc', '    cccccc', '     s', '     s', '     s', '     s', '     s'], { p: '#6b4a22', s: '#6b4a22', c: '#c02a2a', w: '#f4f4f4' }],
  bow: [['', '  dddd', '     dd', '       dd', '        d    s', '         d  s', '         d s', '          ds', '          ds', '         d s', '         d  s', '        d    s', '       dd', '     dd', '  dddd'], { d: '#8a6230', s: '#e8e8e8' }],
  oak_boat: [['', '', '', '', '', '', '', ' d           d', ' dpppppppppppd', ' dpddddddddpd', '  dpppppppppd', '   ddddddddd'], { d: '#4a3214', p: '#a2834f' }],
  rail: [['', '  s        s', ' tttttttttttttt', '  s        s', '  s        s', ' tttttttttttttt', '  s        s', '  s        s', ' tttttttttttttt', '  s        s', '  s        s', ' tttttttttttttt', '  s        s'], { s: '#a0a0a0', t: '#6b4a22' }],
  bucket: [[], {}, 'bucket'],
};
function drawSpr(g, key) {
  const [rows, C, extra] = SPR[key];
  if (extra === 'pick') diag(g, 2, 9, ['#6b4a22', '#8a6230', '#4a3214']);
  if (extra === 'axe') diag(g, 2, 10, ['#6b4a22', '#8a6230', '#4a3214']);
  if (extra === 'bucket') { bucket(g, '#6e6e6e', '#5a5a5a'); return; }
  sprite(g, rows, C);
}
const ICON_DRAW = {
  ...Object.fromEntries(Object.keys(SPR).map(k => [k, g => drawSpr(g, k)])),
  iron_sword: g => {
    diag(g, 5, 13, ['#ffffff', '#c6c6c6']);
    for (const [x, y] of [[3, 9], [4, 10], [5, 11], [6, 12], [4, 9], [6, 11]]) px(g, x, y, '#4a4a4a');
    diag(g, 2, 3, ['#6b4a22', '#4a3214']); px(g, 1, 14, '#4a4a4a');
  },
  wheat: g => { for (let k = 0; k < 3; k++) { const x0 = 4 + k * 3; for (let y = 6; y < 15; y++) px(g, x0 + (y > 11 ? 1 - k : 0), y, '#7a8a2a'); for (let y = 1; y < 7; y++) px(g, x0 + (y % 2), y, y % 3 ? '#e0c050' : '#b89a2a'); } },
  lava_bucket: g => bucket(g, '#e0601c', '#ffc040'),
  water_bucket: g => bucket(g, '#3a63c9', '#7aa4ff'),
  blaze_rod: g => diag(g, 3, 11, ['#e8a020', '#ffd84a', '#b86a10']),
  stick: g => diag(g, 3, 11, ['#6b4a22', '#8a6230', '#4a3214']),
  bone: g => {
    diag(g, 4, 10, ['#e8e4d0', '#cfc9ae'], 2);
    for (const [x, y] of [[2, 12], [3, 13], [2, 13], [3, 12], [1, 13], [3, 14], [12, 2], [13, 3], [12, 3], [13, 2], [14, 2], [12, 1]]) px(g, x, y, '#f4f0dc');
  },
  arrow: g => {
    diag(g, 4, 11, ['#6b4a22', '#8a6230'], 1);
    sprite(g, ['   xxx', '    xx', '     x'].map(r => r.padStart(15)), { x: '#c8c8c8' }, 0);
    for (const [x, y] of [[12, 1], [13, 1], [14, 1], [13, 2], [14, 2], [14, 3]]) px(g, x, y, '#d8d8d8');
    for (const [x, y] of [[2, 11], [1, 12], [3, 13], [2, 14], [1, 11], [3, 14]]) px(g, x, y, '#f0f0f0');
  },
  string: g => {
    const pts = [[3, 12], [4, 11], [5, 11], [6, 10], [7, 9], [8, 9], [9, 8], [9, 7], [8, 6], [7, 6], [6, 5], [7, 4], [8, 3], [9, 3], [10, 4], [11, 5], [12, 5]];
    for (const [x, y] of pts) px(g, x, y, '#f0f0f0');
    for (const [x, y] of pts.slice(0, 8)) px(g, x + 1, y + 1, '#b8b8b8');
  },
  spider_eye: g => {
    blob(g, 8, 8.5, 4.5, 4, ['#d8505a', '#a8243a', '#6a1020'], 23);
    px(g, 6, 7, '#ffffff'); px(g, 9, 9, '#3a0a14'); px(g, 10, 8, '#3a0a14');
  },
  glowstone_dust: g => {
    const r = mulberry32(29);
    for (let i = 0; i < 70; i++) {
      const x = 3 + Math.floor(r() * 10), y = 5 + Math.floor(r() * 8);
      if (((x - 8) / 5.5) ** 2 + ((y - 9) / 4) ** 2 > 1) continue;
      px(g, x, y, ['#fff07a', '#e8b83a', '#b8802a'][(r() * 3) | 0]);
    }
  },
  sugar: g => {
    const r = mulberry32(31);
    for (let i = 0; i < 70; i++) {
      const x = 3 + Math.floor(r() * 10), y = 5 + Math.floor(r() * 8);
      if (((x - 8) / 5.5) ** 2 + ((y - 9) / 4) ** 2 > 1) continue;
      px(g, x, y, ['#ffffff', '#e8e8f0', '#c8c8d8'][(r() * 3) | 0]);
    }
  },
  glass_bottle: g => sprite(g, [
    '      bb      ', '      ww      ', '     w  w     ', '     w  w     ', '    w    w    ', '   w  l   w   ',
    '   w  l   w   ', '   w      w   ', '   w      w   ', '    wwwwww    '], { b: '#8a6230', w: '#d8eef8', l: '#ffffff' }, 3),

  coal: g => blob(g, 7.5, 8.5, 5.5, 4.8, ['#4a4a4a', '#2a2a2a', '#141414'], 3),
  raw_iron: g => blob(g, 7.5, 8.5, 5.5, 4.8, ['#e8c8a8', '#c8a080', '#8a6a52'], 5),
  raw_gold: g => blob(g, 7.5, 8.5, 5.5, 4.8, ['#fff07a', '#f0c030', '#a8781a'], 7),
  iron_ingot: g => ingot(g, ['#ffffff', '#d8d8d8', '#a8a8a8', '#6a6a6a']),
  gold_ingot: g => ingot(g, ['#fffbd0', '#f8de48', '#d4a420', '#8a6410']),
  diamond: g => {
    const rows = ['     xxxxxx     ', '    xllwlllx    ', '   xllwllmmmx   ', '  xlwllmmmmmmx  ', '  xmmmmmmmmddx  ', '   xmmmmmmddx   ', '    xmmmmddx    ', '     xmmddx     ', '      xmdx      ', '       xx       '];
    const C = { x: '#0e5a56', l: '#c8fff9', w: '#ffffff', m: '#4ae0d8', d: '#2aa8a0' };
    rows.forEach((row, y) => [...row].forEach((ch, x) => { if (C[ch]) px(g, x, y + 3, C[ch]); }));
  },
  redstone: g => {
    const r = mulberry32(11);
    for (let i = 0; i < 70; i++) {
      const x = 3 + Math.floor(r() * 10), y = 5 + Math.floor(r() * 8);
      if (((x - 8) / 5.5) ** 2 + ((y - 9) / 4) ** 2 > 1) continue;
      px(g, x, y, ['#ff3a2a', '#c81a0a', '#7a0a04'][(r() * 3) | 0]);
    }
  },
  gunpowder: g => {
    const r = mulberry32(13);
    for (let i = 0; i < 90; i++) {
      const x = 2 + Math.floor(r() * 12), y = 4 + Math.floor(r() * 10);
      if (((x - 8) / 6) ** 2 + ((y - 10) / 4) ** 2 > 1) continue;
      px(g, x, y, ['#7a7a7a', '#5a5a5a', '#3a3a3a', '#9a9a9a'][(r() * 4) | 0]);
    }
  },
  rotten_flesh: g => {
    blob(g, 8, 8, 6, 4.2, ['#c87a5a', '#a2543a', '#6a3020'], 17);
    const r = mulberry32(19);
    for (let i = 0; i < 7; i++) px(g, 4 + ((r() * 8) | 0), 6 + ((r() * 5) | 0), '#6a8a3a');
  },
  ender_pearl: g => {
    for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
      const d = Math.hypot(x - 7.5, y - 7.5);
      if (d > 5.6) continue;
      px(g, x, y, d > 4.6 ? '#0a3a34' : d < 1.6 ? '#7af0d8' : (x + y < 13 ? '#2a8a78' : '#15584e'));
    }
    px(g, 5, 5, '#c8fff0');
  },
};
function ingot(g, [hi, light, mid, dark]) {
  // isometric bar
  for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
    const u = x - y * 0.5;
    if (y < 5 || y > 11 || u < -1 || u > 9) continue;
    const top = y <= 7, edge = y === 11 || u > 8 || u < 0;
    px(g, x, y, edge ? dark : top ? (y === 5 ? hi : light) : mid);
  }
}
const iconCache = new Map();
export function iconURL(item) {
  if (iconCache.has(item)) return iconCache.get(item);
  const c = document.createElement('canvas');
  c.width = c.height = 32;
  const g = c.getContext('2d');
  g.imageSmoothingEnabled = false;
  if (ICON_BLOCKS[item]) isoCube(g, ICON_BLOCKS[item]);
  else if (ICON_DRAW[item]) ICON_DRAW[item](g);
  const url = c.toDataURL();
  iconCache.set(item, url);
  return url;
}

// Mob head icons (8x8 face drawn at 2x) for the troop panel
const HEADS = {
  zombie: g => {
    noisePx(g, '#4f8a3c', 18);
    g.fillStyle = '#1d2b16'; g.fillRect(2, 6, 4, 2); g.fillRect(10, 6, 4, 2);
    g.fillStyle = '#3c6a2e'; g.fillRect(6, 9, 4, 2);
    g.fillStyle = '#2a4a20'; g.fillRect(4, 12, 8, 1);
    g.fillStyle = '#3f6e30'; g.fillRect(0, 0, 16, 3);
  },
  baby: g => { HEADS.zombie(g); g.fillStyle = '#5fa04a'; g.fillRect(0, 0, 16, 2); },
  // shield zombie: a plank shield with an iron rim over the lower half of the face
  shieldzombie: g => { HEADS.zombie(g); g.fillStyle = '#9a9aa2'; g.fillRect(7, 7, 9, 9); g.fillStyle = '#9c7a48'; g.fillRect(8, 8, 7, 7); g.fillStyle = '#7a5c32'; g.fillRect(8, 11, 7, 1); g.fillStyle = '#c8c8d0'; g.fillRect(11, 8, 1, 7); },
  // zombie leader: glowing green eyes and a bright rim
  leader: g => { HEADS.zombie(g); g.fillStyle = '#8dff5a'; g.fillRect(2, 6, 4, 2); g.fillRect(10, 6, 4, 2); g.fillStyle = '#5dff3a'; g.fillRect(0, 0, 16, 1); g.fillRect(0, 15, 16, 1); g.fillRect(0, 0, 1, 16); g.fillRect(15, 0, 1, 16); },
  creeper: g => {
    noisePx(g, '#5bb84a', 30);
    g.fillStyle = '#0c140a';
    g.fillRect(2, 4, 4, 4); g.fillRect(10, 4, 4, 4);
    g.fillRect(6, 8, 4, 4); g.fillRect(4, 10, 2, 5); g.fillRect(10, 10, 2, 5);
  },
  husk: g => {
    noisePx(g, '#8a7a50', 16);
    g.fillStyle = '#2a2414'; g.fillRect(2, 6, 4, 2); g.fillRect(10, 6, 4, 2);
    g.fillStyle = '#6a5a38'; g.fillRect(6, 9, 4, 2); g.fillRect(0, 0, 16, 3);
  },
  chicken: g => {
    g.fillStyle = '#f4f4f4'; g.fillRect(0, 0, 16, 16);
    g.fillStyle = '#111'; g.fillRect(2, 5, 2, 2); g.fillRect(12, 5, 2, 2);
    g.fillStyle = '#f0a020'; g.fillRect(4, 7, 8, 3);
    g.fillStyle = '#d02020'; g.fillRect(6, 10, 4, 3);
  },
  cat: g => {
    noisePx(g, '#d89040', 24);
    g.fillStyle = '#a05a18'; g.fillRect(0, 0, 4, 3); g.fillRect(12, 0, 4, 3); g.fillRect(6, 0, 4, 2);
    g.fillStyle = '#3ad04a'; g.fillRect(2, 7, 3, 2); g.fillRect(11, 7, 3, 2);
    g.fillStyle = '#111'; g.fillRect(3, 7, 1, 2); g.fillRect(12, 7, 1, 2);
    g.fillStyle = '#f0b0b0'; g.fillRect(7, 10, 2, 1);
  },
  charged: g => {
    HEADS.creeper(g);
    g.fillStyle = 'rgba(120,190,255,0.55)';
    for (let k = -16; k < 16; k += 5) for (let i = 0; i < 16; i++) g.fillRect(i, i + k, 1, 2);
  },
  sheep: g => {
    noisePx(g, '#f4a8d0', 20);
    g.fillStyle = '#d8c8b0'; g.fillRect(3, 4, 10, 10);
    g.fillStyle = '#111'; g.fillRect(4, 7, 2, 2); g.fillRect(10, 7, 2, 2);
    g.fillStyle = '#f0a0a0'; g.fillRect(7, 11, 2, 2);
  },
  enderman: g => {
    noisePx(g, '#141016', 10);
    g.fillStyle = '#e07cf5'; g.fillRect(1, 8, 5, 2); g.fillRect(10, 8, 5, 2);
    g.fillStyle = '#c03ae0'; g.fillRect(2, 8, 3, 2); g.fillRect(11, 8, 3, 2);
  },
};
function noisePx(g, base, amt) {
  const c = parseInt(base.slice(1), 16);
  for (let y = 0; y < 16; y += 2) for (let x = 0; x < 16; x += 2) {
    const j = (((x * 73 + y * 37) * 2654435761) >>> 24) / 255 - 0.5;
    const ch = s => Math.max(0, Math.min(255, ((c >> s) & 255) + j * amt));
    g.fillStyle = `rgb(${ch(16)},${ch(8)},${ch(0)})`; g.fillRect(x, y, 2, 2);
  }
}
const headCache = new Map();
export function headURL(type) {
  if (headCache.has(type)) return headCache.get(type);
  const c = document.createElement('canvas'); c.width = c.height = 16;
  const g = c.getContext('2d');
  (HEADS[type] || HEADS.zombie)(g);
  const url = c.toDataURL();
  headCache.set(type, url);
  return url;
}

// A picture for a "kind:name" spec: item:<item or block>, head:<mob>
export function picURL(spec) {
  const [kind, name] = String(spec).split(':');
  if (kind === 'head') return headURL(name);
  return iconURL(name);
}
