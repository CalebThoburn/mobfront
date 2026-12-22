// ============================================================================
// Voxel models for mobs, buildings and objectives — all built from boxes.
// Models face +X. Units: 1 world unit = 1 tile.
// ============================================================================
import * as THREE from 'three';
import { blockMat, faceTex } from './textures.js';
import { BLOCK, BUILDINGS, MATERIALS } from './data.js';

export const BOX = new THREE.BoxGeometry(1, 1, 1);
const colorCache = new Map();
export function cmat(color, opts = {}) {
  const key = color + JSON.stringify(opts);
  if (!colorCache.has(key)) {
    const basic = opts.basic; delete opts.basic;
    colorCache.set(key, basic ? new THREE.MeshBasicMaterial({ color, ...opts }) : new THREE.MeshLambertMaterial({ color, ...opts }));
  }
  return colorCache.get(key);
}
const faceMatCache = new Map();
const LEADER_GLOW = new THREE.MeshBasicMaterial({ color: 0x5dff3a, side: THREE.BackSide });
function faceMat(kind) {
  if (!faceMatCache.has(kind)) faceMatCache.set(kind, new THREE.MeshLambertMaterial({ map: faceTex(kind) }));
  return faceMatCache.get(kind);
}
// head with a textured face on +X
const headCache = new Map();
function headMats(faceKind, skin) {
  const s = typeof skin === 'string' ? cmat(skin) : skin;
  const key = faceKind + '|' + s.uuid;
  if (!headCache.has(key)) headCache.set(key, [faceMat(faceKind), s, s, s, s, s]);
  return headCache.get(key);
}

function box(parent, w, h, d, material, x, y, z) {
  const m = new THREE.Mesh(BOX, material);
  m.scale.set(w, h, d);
  m.position.set(x, y, z);
  m.castShadow = true;
  parent.add(m);
  return m;
}
// limb that hangs from a pivot at (x,y,z)
function limb(parent, w, h, d, material, x, y, z) {
  const pivot = new THREE.Group();
  pivot.position.set(x, y, z);
  box(pivot, w, h, d, material, 0, -h / 2, 0);
  parent.add(pivot);
  return pivot;
}

// ---------------------------------------------------------------------------
// Mobs
// ---------------------------------------------------------------------------
function humanoid({ px, skin, face, shirt, pants, armsForward = true, nose = null, robe = false }) {
  const root = new THREE.Group();
  const body = new THREE.Group();
  root.add(body);
  const P = v => v * px;
  const shirtM = cmat(shirt), pantsM = cmat(pants), skinM = cmat(skin);
  const legs = [limb(body, P(4), P(12), P(4), pantsM, 0, P(12), P(-2)), limb(body, P(4), P(12), P(4), pantsM, 0, P(12), P(2))];
  box(body, P(4), P(12), P(8), shirtM, 0, P(18), 0);
  if (robe) box(body, P(4.4), P(8), P(8.4), shirtM, 0, P(10), 0);
  const head = new THREE.Group();
  head.position.set(0, P(24), 0);
  const hm = new THREE.Mesh(BOX, headMats(face, skin));
  hm.scale.set(P(8), P(8), P(8)); hm.position.y = P(4); hm.castShadow = true;
  head.add(hm);
  if (nose) box(head, P(2), P(4), P(2), cmat(nose), P(5), P(1.5), 0);
  body.add(head);
  const armM = armsForward ? skinM : shirtM;
  const arms = [limb(body, P(4), P(12), P(4), armM, 0, P(22), P(-6)), limb(body, P(4), P(12), P(4), armM, 0, P(22), P(6))];
  if (armsForward) arms.forEach(a => (a.rotation.z = Math.PI / 2));
  return { root, body, legs, arms, head, armsForward, height: P(32), handY: P(22), handX: P(12) };
}

function creeperModel({ px, skin, face, charged = false }) {
  const root = new THREE.Group();
  const body = new THREE.Group();
  root.add(body);
  const P = v => v * px;
  const skinM = faceMat(skin);   // (shared, so a crowd of creepers draws in one batch)
  const legs = [];
  for (const [x, z] of [[2, -2], [2, 2], [-2, -2], [-2, 2]]) legs.push(limb(body, P(4), P(6), P(4), skinM, P(x), P(6), P(z)));
  box(body, P(4), P(12), P(8), skinM, 0, P(12), 0);
  const head = new THREE.Group(); head.position.y = P(18);
  const hm = new THREE.Mesh(BOX, headMats(face, skinM)); hm.scale.setScalar(P(8)); hm.position.y = P(4); hm.castShadow = true;
  head.add(hm); body.add(head);
  let aura = null;
  if (charged) {
    aura = new THREE.Mesh(BOX, new THREE.MeshBasicMaterial({ color: 0x66ccff, transparent: true, opacity: 0.28, depthWrite: false, blending: THREE.AdditiveBlending }));
    aura.scale.set(P(11), P(28), P(11)); aura.position.y = P(13);
    body.add(aura);
  }
  return { root, body, legs, arms: [], head, height: P(26), handY: P(14), handX: P(6), aura, quad: true };
}

function endermanModel(px) {
  const root = new THREE.Group();
  const body = new THREE.Group(); root.add(body);
  const P = v => v * px;
  const black = cmat('#161616');
  const legs = [limb(body, P(2), P(30), P(2), black, 0, P(30), P(-2)), limb(body, P(2), P(30), P(2), black, 0, P(30), P(2))];
  box(body, P(4), P(12), P(8), black, 0, P(36), 0);
  const head = new THREE.Group(); head.position.y = P(42);
  const hm = new THREE.Mesh(BOX, headMats('enderman', black)); hm.scale.setScalar(P(8)); hm.position.y = P(4); hm.castShadow = true;
  head.add(hm); body.add(head);
  const arms = [limb(body, P(2), P(30), P(2), black, 0, P(41), P(-5)), limb(body, P(2), P(30), P(2), black, 0, P(41), P(5))];
  return { root, body, legs, arms, head, height: P(50), handY: P(14), handX: P(3) };
}

function endermiteModel() {
  const root = new THREE.Group(); const body = new THREE.Group(); root.add(body);
  const m = faceMat('endermite');
  const segs = [];
  const P = v => v / 18;
  [[4, 3, 4, 3], [0, 4, 5, 4], [-4, 3.5, 4, 3.5], [-7, 2, 3, 2]].forEach(([x, h, w, d]) => segs.push(box(body, P(d), P(h), P(w), m, P(x), P(h / 2), 0)));
  const eye = cmat('#b070ff', { basic: true });
  box(body, P(0.6), P(1), P(1), eye, P(5.6), P(2), P(-1.2)); box(body, P(0.6), P(1), P(1), eye, P(5.6), P(2), P(1.2));
  return { root, body, legs: [], arms: [], segs, height: P(5), handY: P(4), handX: P(4), crawl: true };
}

function shulkerModel() {
  const root = new THREE.Group(); const body = new THREE.Group(); root.add(body);
  const m = faceMat('shulker');
  const P = v => v / 26;
  box(body, P(16), P(8), P(16), m, 0, P(4), 0);
  const lid = new THREE.Group(); lid.position.y = P(8);
  box(lid, P(16), P(8), P(16), m, 0, P(4), 0);
  body.add(lid);
  const head = box(body, P(6), P(6), P(6), cmat('#e8d36a'), P(1), P(9), 0);
  box(body, P(0.5), P(1), P(3), cmat('#222'), P(4.1), P(9.5), 0);
  return { root, body, legs: [], arms: [], lid, head, height: P(16), handY: P(10), handX: P(8), shulker: true };
}

function dragonModel() {
  const root = new THREE.Group(); const body = new THREE.Group(); root.add(body);
  const P = v => v / 22;
  const black = cmat('#1c1824'), dark = cmat('#2c2338'), eye = cmat('#d48cff', { basic: true });
  box(body, P(16), P(7), P(9), black, 0, 0, 0);
  box(body, P(6), P(4), P(4), black, P(10), P(2), 0);
  const head = new THREE.Group(); head.position.set(P(15), P(3), 0);
  box(head, P(7), P(5), P(6), black, 0, 0, 0);
  box(head, P(4), P(2), P(4), dark, P(5), P(-1), 0);
  box(head, P(1), P(1), P(1.5), eye, P(3.6), P(1), P(-2.2)); box(head, P(1), P(1), P(1.5), eye, P(3.6), P(1), P(2.2));
  box(head, P(1), P(3), P(1), dark, P(-1), P(3.5), P(-2)); box(head, P(1), P(3), P(1), dark, P(-1), P(3.5), P(2));
  body.add(head);
  box(body, P(10), P(4), P(4), black, P(-12), P(1), 0);
  box(body, P(8), P(3), P(3), black, P(-20), P(2), 0);
  for (let k = -6; k <= 6; k += 4) box(body, P(2), P(2), P(1), dark, P(k), P(4.5), 0);
  const wings = [];
  for (const s of [-1, 1]) {
    const w = new THREE.Group(); w.position.set(P(2), P(3), s * P(4.5));
    box(w, P(10), P(1), P(16), dark, 0, 0, s * P(8));
    box(w, P(2), P(2), P(16), black, P(4), P(0.5), s * P(8));
    body.add(w); wings.push({ g: w, s });
  }
  return { root, body, legs: [], arms: [], head, wings, height: P(10), handY: P(0), handX: P(8), flying: true };
}

function tntCartModel() {
  const root = new THREE.Group(); const body = new THREE.Group(); root.add(body);
  const P = v => v / 24;
  const iron = cmat('#7d7f85'), dark = cmat('#3a3b3f');
  box(body, P(14), P(2), P(10), iron, 0, P(3), 0);
  box(body, P(14), P(5), P(1), iron, 0, P(6), P(-5)); box(body, P(14), P(5), P(1), iron, 0, P(6), P(5));
  box(body, P(1), P(5), P(10), iron, P(7), P(6), 0); box(body, P(1), P(5), P(10), iron, P(-7), P(6), 0);
  const tnt = new THREE.Mesh(BOX, blockMat('tnt')); tnt.scale.setScalar(P(11)); tnt.position.y = P(9.5); tnt.castShadow = true; body.add(tnt);
  const wheels = [];
  for (const [x, z] of [[4, -5.5], [-4, -5.5], [4, 5.5], [-4, 5.5]]) wheels.push(box(body, P(3), P(3), P(1), dark, P(x), P(1.5), P(z)));
  return { root, body, legs: [], arms: [], wheels, tnt, height: P(15), handY: P(8), handX: P(7), cart: true };
}

export function sheepModel() {
  const root = new THREE.Group(); const body = new THREE.Group(); root.add(body);
  const P = v => v / 22;
  const wool = new THREE.MeshLambertMaterial({ map: faceTex('wool') });
  const skin = cmat('#d9a3ae');
  const legs = [];
  for (const [x, z] of [[3, -2], [3, 2], [-3, -2], [-3, 2]]) legs.push(limb(body, P(2.5), P(6), P(2.5), skin, P(x), P(6), P(z)));
  box(body, P(11), P(7), P(7), wool, 0, P(9), 0);
  const head = new THREE.Group(); head.position.set(P(6.5), P(11), 0);
  const hm = new THREE.Mesh(BOX, headMats('sheep', skin)); hm.scale.set(P(5), P(5), P(5)); hm.castShadow = true; head.add(hm);
  body.add(head);
  return { root, body, legs, arms: [], head, height: P(14), quad: true };
}

export function cowModel() {
  const root = new THREE.Group(); const body = new THREE.Group(); root.add(body);
  const P = v => v / 22;
  const hide = new THREE.MeshLambertMaterial({ map: faceTex('cow') });
  const legs = [];
  for (const [x, z] of [[4, -2.5], [4, 2.5], [-4, -2.5], [-4, 2.5]]) legs.push(limb(body, P(3), P(7), P(3), cmat('#8a1a1a'), P(x), P(7), P(z)));
  box(body, P(14), P(8), P(9), hide, 0, P(11), 0);
  const head = new THREE.Group(); head.position.set(P(9), P(13), 0);
  const hm = new THREE.Mesh(BOX, headMats('cowface', '#a51f1f')); hm.scale.set(P(5), P(6), P(6)); hm.castShadow = true; head.add(hm);
  body.add(head);
  // mushrooms on its back
  for (const [x, z] of [[-3, 0], [2, 1.5]]) { box(body, P(1), P(3), P(1), cmat('#eee'), P(x), P(16.5), P(z)); box(body, P(3), P(1.5), P(3), cmat('#c22'), P(x), P(18.5), P(z)); }
  return { root, body, legs, arms: [], head, height: P(16), quad: true };
}

const UNIT_BUILDERS = {
  zombie: () => humanoid({ px: 1 / 32, skin: '#4f8a3a', face: 'zombie', shirt: '#2fa3a6', pants: '#3a3f9a' }),
  baby: () => { const m = humanoid({ px: 1 / 52, skin: '#4f8a3a', face: 'zombie', shirt: '#2fa3a6', pants: '#3a3f9a' }); m.head.scale.setScalar(1.3); return m; },
  // shield zombie: a plank shield with an iron rim held in front (the model faces +x)
  shieldzombie: () => {
    const m = humanoid({ px: 1 / 32, skin: '#4f8a3a', face: 'zombie', shirt: '#2fa3a6', pants: '#3a3f9a' }), P = v => v / 32;
    box(m.body, P(1.2), P(14), P(11), cmat('#9a9aa2'), P(7), P(18), 0);
    box(m.body, P(1.4), P(12), P(9), cmat('#9c7a48'), P(7.2), P(18), 0);
    box(m.body, P(1.6), P(1), P(9), cmat('#6e5230'), P(7.3), P(18), 0);
    return m;
  },
  // zombie leader: a zombie wrapped in a glowing green outline (back faces of a slightly bigger copy)
  leader: () => {
    const m = humanoid({ px: 1 / 30, skin: '#4f8a3a', face: 'zombie', shirt: '#2fa3a6', pants: '#3a3f9a' });
    const glowM = LEADER_GLOW;
    const meshes = []; m.root.traverse(o => { if (o.isMesh) meshes.push(o); });
    for (const o of meshes) { const g = new THREE.Mesh(o.geometry, glowM); g.scale.setScalar(1.18); g.castShadow = false; o.add(g); }
    return m;
  },
  husk: () => humanoid({ px: 1 / 30, skin: '#8f7c58', face: 'husk', shirt: '#6b5a3a', pants: '#4a3e2a' }),
  drowned: () => humanoid({ px: 1 / 31, skin: '#4fa59a', face: 'drowned', shirt: '#5a8c7c', pants: '#3b6b6a' }),
  giant: () => humanoid({ px: 1 / 13, skin: '#4f8a3a', face: 'zombie', shirt: '#2fa3a6', pants: '#3a3f9a' }),
  shambler: () => humanoid({ px: 1 / 33, skin: '#4f8a3a', face: 'shambler', shirt: '#6b4a2e', pants: '#4a3320', armsForward: false, nose: '#3d6b2c', robe: true }),
  creeper: () => creeperModel({ px: 1 / 28, skin: 'creeper_skin', face: 'creeper' }),
  creepling: () => creeperModel({ px: 1 / 42, skin: 'creeper_skin', face: 'creeper' }),
  spitter: () => creeperModel({ px: 1 / 28, skin: 'spitter_skin', face: 'spitter' }),
  charged: () => creeperModel({ px: 1 / 24, skin: 'creeper_skin', face: 'creeper', charged: true }),
  tntcart: () => tntCartModel(),
  enderman: () => endermanModel(1 / 32),
  endermite: () => endermiteModel(),
  shulker: () => shulkerModel(),
  dragonling: () => dragonModel(),
};

// Village cat (an orange tabby), about 1/2 block tall
export function catModel() {
  const root = new THREE.Group();
  const fur = cmat('#d9902f'), dark = cmat('#9a5a1a'), eye = cmat('#7ed957', { basic: true });
  const box = (m, sx, sy, sz, x, y, z) => { const o = new THREE.Mesh(BOX, m); o.scale.set(sx, sy, sz); o.position.set(x, y, z); o.castShadow = true; root.add(o); return o; };
  const P = v => v / 32;
  box(fur, P(16), P(6), P(4), 0, P(7), 0);
  box(dark, P(3), P(6.2), P(4.2), P(-2), P(7), 0);
  box(fur, P(5), P(4), P(5), P(10), P(9), 0);          // head
  box(eye, P(0.6), P(1), P(1), P(12.6), P(9.5), P(1.2)); box(eye, P(0.6), P(1), P(1), P(12.6), P(9.5), P(-1.2));
  box(fur, P(1), P(1.5), P(1), P(10), P(11.6), P(1.6)); box(fur, P(1), P(1.5), P(1), P(10), P(11.6), P(-1.6));
  const legs = [];
  for (const [x, z] of [[6, 1.2], [6, -1.2], [-6, 1.2], [-6, -1.2]]) legs.push(box(fur, P(2), P(4), P(2), P(x), P(2), P(z)));
  const tail = box(fur, P(8), P(1), P(1), P(-11), P(9), 0); tail.rotation.z = 0.5;
  // a collar in its owner's colour (hidden while it's a stray)
  const collar = box(cmat('#ffffff'), P(1.6), P(6.8), P(4.8), P(7.2), P(7.6), 0);
  collar.material = new THREE.MeshLambertMaterial({ color: '#ffffff' }); collar.visible = false;
  return { root, legs, collar };
}
// A village Iron Golem: tall, broad-shouldered, long arms, vines growing on it
export function golemModel() {
  const root = new THREE.Group();
  const iron = cmat('#d6d2c8'), shade = cmat('#b5b0a4'), vine = cmat('#4f7a2a'), eye = cmat('#a01818', { basic: true }), nose = cmat('#b39a86');
  const P = v => v / 16;
  const box = (m, sx, sy, sz, x, y, z, parent = root) => { const o = new THREE.Mesh(BOX, m); o.scale.set(sx, sy, sz); o.position.set(x, y, z); o.castShadow = true; parent.add(o); return o; };
  const legs = [new THREE.Group(), new THREE.Group()], arms = [new THREE.Group(), new THREE.Group()];
  legs[0].position.set(0, P(11), P(2.5)); legs[1].position.set(0, P(11), P(-2.5)); root.add(legs[0], legs[1]);
  for (const l of legs) box(shade, P(4), P(11), P(4), 0, P(-5.5), 0, l);
  box(iron, P(5), P(6), P(9), 0, P(14), 0);                 // waist
  box(iron, P(7), P(10), P(16), 0, P(22), 0);               // chest
  box(vine, P(0.4), P(6), P(2), P(3.6), P(20), P(-3));       // vines
  box(vine, P(0.4), P(3), P(2), P(3.6), P(24), P(4));
  box(iron, P(7), P(8), P(7), P(1), P(30), 0);              // head
  box(eye, P(0.4), P(1), P(1), P(4.6), P(31), P(1.6)); box(eye, P(0.4), P(1), P(1), P(4.6), P(31), P(-1.6));
  box(nose, P(1.6), P(3), P(1.6), P(5.2), P(29), 0);
  arms[0].position.set(0, P(26), P(9.5)); arms[1].position.set(0, P(26), P(-9.5)); root.add(arms[0], arms[1]);
  for (const a of arms) box(iron, P(4), P(22), P(3), 0, P(-10), 0, a);
  return { root, legs, arms };
}
// A chicken for a jockey to ride
export function chickenModel() {
  const g = new THREE.Group();
  const P = v => v / 32;
  const box = (m, sx, sy, sz, x, y, z) => { const o = new THREE.Mesh(BOX, m); o.scale.set(sx, sy, sz); o.position.set(x, y, z); o.castShadow = true; g.add(o); return o; };
  box(cmat('#f4f4f4'), P(6), P(6), P(8), 0, P(8), 0);
  box(cmat('#f4f4f4'), P(4), P(6), P(3), 0, P(12), P(4.5));
  box(cmat('#e8a020'), P(4), P(2), P(2), 0, P(12), P(7));
  box(cmat('#d8222a'), P(2), P(2), P(1), 0, P(10.5), P(6.5));
  box(cmat('#e8a020'), P(1), P(5), P(1), P(1.5), P(2.5), 0); box(cmat('#e8a020'), P(1), P(5), P(1), P(-1.5), P(2.5), 0);
  g.rotation.y = Math.PI / 2;           // built facing +z; mobs face +x
  const outer = new THREE.Group(); outer.add(g);
  return outer;
}

export function unitModel(type) {
  const m = UNIT_BUILDERS[type]();
  // carried resource block
  const carry = new THREE.Mesh(BOX, blockMat('log'));
  carry.scale.setScalar(0.16);
  carry.position.set(m.handX + 0.06, m.handY, 0);
  carry.visible = false;
  m.body.add(carry);
  m.carry = carry;
  return m;
}

// ---------------------------------------------------------------------------
// Objectives
// ---------------------------------------------------------------------------
export function eggModel() {
  const g = new THREE.Group();
  const m = new THREE.MeshLambertMaterial({ map: faceTex('egg'), emissive: 0x220833 });
  let y = 0;
  for (const [w, h] of [[8, 1], [10, 2], [10, 3], [8, 2], [6, 2], [4, 1]]) {
    const b = new THREE.Mesh(BOX, m); b.scale.set(w / 26, h / 26, w / 26); b.position.y = y + h / 52; b.castShadow = true; g.add(b); y += h / 26;
  }
  return g;
}
// Nether Star: a little glowing four-pointed star
export function starModel() {
  const g = new THREE.Group();
  const m = cmat('#fffbe0', { basic: true });
  const c = new THREE.Mesh(BOX, m); c.scale.set(0.14, 0.14, 0.14); g.add(c);
  for (const [x, y] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
    const p = new THREE.Mesh(BOX, m); p.scale.set(x ? 0.2 : 0.06, y ? 0.2 : 0.06, 0.06); p.position.set(x * 0.15, y * 0.15, 0); g.add(p);
  }
  const halo = new THREE.Mesh(BOX, cmat('#fff2a0', { basic: true, transparent: true, opacity: 0.35 }));
  halo.scale.set(0.34, 0.34, 0.1); g.add(halo);
  return g;
}
// Oak boat (Minecraft: 5 planks)
export function boatModel() {
  const b = new Build();
  b.p('planks', -1.2, 0, -0.6, 2.4, 0.25, 1.2);
  b.p('planks', -1.2, 0.25, -0.6, 2.4, 0.4, 0.15).p('planks', -1.2, 0.25, 0.45, 2.4, 0.4, 0.15);
  b.p('planks', -1.35, 0.15, -0.6, 0.15, 0.5, 1.2).p('planks', 1.2, 0.15, -0.6, 0.15, 0.5, 1.2);
  return b.compile();
}
export function discModel() {
  const g = new THREE.Group();
  const d = new THREE.Mesh(BOX, [cmat('#111'), cmat('#111'), new THREE.MeshLambertMaterial({ map: faceTex('disc') }), cmat('#111'), cmat('#111'), cmat('#111')]);
  d.scale.set(0.42, 0.04, 0.42); d.castShadow = true;
  d.rotation.x = 0.5;
  g.add(d);
  const glowRing = new THREE.Mesh(BOX, cmat('#ffcc33', { basic: true, transparent: true, opacity: 0.5 }));
  glowRing.scale.set(0.5, 0.02, 0.5); glowRing.rotation.x = 0.5;
  g.add(glowRing);
  return g;
}

// ---------------------------------------------------------------------------
// Block builder. Everything is placed in Minecraft block units (1 block =
// BLOCK world units) and merged into one mesh per material, with UVs that tile
// the 16px texture once per block (so slabs show half a texture, like in MC).
// ---------------------------------------------------------------------------
export function blockBoxGeo(sx, sy, sz) {
  const g = new THREE.BoxGeometry(sx, sy, sz);
  const uv = g.attributes.uv;
  // face order: +x, -x, +y, -y, +z, -z (4 verts each)
  const dims = [[sz, sy], [sz, sy], [sx, sz], [sx, sz], [sx, sy], [sx, sy]];
  for (let f = 0; f < 6; f++) for (let v = 0; v < 4; v++) {
    const i = f * 4 + v;
    uv.setXY(i, uv.getX(i) * dims[f][0], uv.getY(i) * dims[f][1]);
  }
  return g;
}

export function mergeGeos(geos) {
  let nv = 0, ni = 0;
  for (const g of geos) { nv += g.attributes.position.count; ni += g.index.count; }
  const pos = new Float32Array(nv * 3), nor = new Float32Array(nv * 3), uv = new Float32Array(nv * 2);
  const idx = new Uint32Array(ni);
  let ov = 0, oi = 0;
  for (const g of geos) {
    pos.set(g.attributes.position.array, ov * 3);
    nor.set(g.attributes.normal.array, ov * 3);
    uv.set(g.attributes.uv.array, ov * 2);
    const gi = g.index.array;
    for (let k = 0; k < gi.length; k++) idx[oi + k] = gi[k] + ov;
    ov += g.attributes.position.count; oi += gi.length;
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  out.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  out.setIndex(new THREE.BufferAttribute(idx, 1));
  out.computeBoundingSphere();
  return out;
}

class Build {
  constructor() { this.parts = []; this.extras = []; }
  // arbitrary box in block units; m = block material name or a Material
  p(m, x, y, z, sx = 1, sy = 1, sz = 1) { if (this.remap && m === this.remap[0]) m = this.remap[1]; this.parts.push({ m, x, y, z, sx, sy, sz }); return this; }
  // fill inclusive block range as one box
  fill(m, x0, y0, z0, x1, y1, z1) { return this.p(m, x0, y0, z0, x1 - x0 + 1, y1 - y0 + 1, z1 - z0 + 1); }
  // individual blocks with a per-block material function (for mossy/cracked variety)
  each(x0, y0, z0, x1, y1, z1, fn) {
    for (let y = y0; y <= y1; y++) for (let z = z0; z <= z1; z++) for (let x = x0; x <= x1; x++) {
      const m = fn(x, y, z);
      if (m) this.p(m, x, y, z);
    }
    return this;
  }
  ring(x0, z0, x1, z1, y0, y1, fn) {
    return this.each(x0, y0, z0, x1, y1, z1, (x, y, z) => (x === x0 || x === x1 || z === z0 || z === z1) ? fn(x, y, z) : null);
  }
  slab(m, x, y, z, sx = 1, sz = 1, top = false) { return this.p(m, x, y + (top ? 0.5 : 0), z, sx, 0.5, sz); }
  fence(x, y, z, h = 1, m = 'planks') { return this.p(m, x + 0.375, y, z + 0.375, 0.25, h, 0.25); }
  torch(x, y, z) {
    this.p('wood_dark', x + 0.44, y, z + 0.44, 0.12, 0.55, 0.12);
    return this.p(glow('#ffcc44'), x + 0.42, y + 0.55, z + 0.42, 0.16, 0.16, 0.16);
  }
  redTorch(x, y, z) {
    this.p('wood_dark', x + 0.44, y, z + 0.44, 0.12, 0.55, 0.12);
    return this.p(glow('#ff2a1a'), x + 0.42, y + 0.55, z + 0.42, 0.16, 0.16, 0.16);
  }
  lantern(x, y, z, soul = false) {
    this.p(cmat('#3a3a40'), x + 0.31, y, z + 0.31, 0.38, 0.08, 0.38);
    this.p(glow(soul ? '#6ae8ff' : '#ffc24a'), x + 0.34, y + 0.08, z + 0.34, 0.32, 0.36, 0.32);
    return this.p(cmat('#3a3a40'), x + 0.31, y + 0.44, z + 0.31, 0.38, 0.08, 0.38);
  }
  // 2-high door panel on the +z face of block (x, y, z) or +x face if axis = 'x'
  door(m, x, y, z, axis = 'z') {
    return axis === 'z' ? this.p(m, x, y, z + 0.82, 1, 2, 0.18) : this.p(m, x + 0.82, y, z, 0.18, 2, 1);
  }
  // team banner standing on a post
  banner(x, y, z, color) {
    if (this.noBanner) return this;   // build-bar pictures leave the team banner off
    this.p('wood_dark', x + 0.45, y, z + 0.45, 0.1, 2.6, 0.1);
    this.p('wood_dark', x + 0.05, y + 2.5, z + 0.45, 0.9, 0.08, 0.1);
    this.p(cmat(color), x + 0.08, y + 0.9, z + 0.52, 0.84, 1.6, 0.06);
    return this.p(cmat('#111111'), x + 0.38, y + 1.5, z + 0.585, 0.24, 0.4, 0.01);
  }
  // non-merged extra mesh (animated or multi-material), placed in block units
  extra(mesh, name) { if (name) mesh.name = name; this.extras.push(mesh); return mesh; }
  compile() {
    const g = new THREE.Group();
    const inner = new THREE.Group();
    inner.scale.setScalar(BLOCK);
    g.add(inner);
    const groups = new Map();
    for (const pt of this.parts) {
      const mat = typeof pt.m === 'string' ? blockMat(pt.m) : pt.m;
      if (Array.isArray(mat)) {
        const mesh = new THREE.Mesh(blockBoxGeo(pt.sx, pt.sy, pt.sz), mat);
        mesh.position.set(pt.x + pt.sx / 2, pt.y + pt.sy / 2, pt.z + pt.sz / 2);
        mesh.castShadow = mesh.receiveShadow = true;
        if (pt.m === 'furnace') mesh.name = 'furnace';
        inner.add(mesh);
        continue;
      }
      if (!groups.has(mat)) groups.set(mat, []);
      const geo = blockBoxGeo(pt.sx, pt.sy, pt.sz);
      geo.translate(pt.x + pt.sx / 2, pt.y + pt.sy / 2, pt.z + pt.sz / 2);
      groups.get(mat).push(geo);
    }
    for (const [mat, geos] of groups) {
      const mesh = new THREE.Mesh(mergeGeos(geos), mat);
      mesh.castShadow = !mat.transparent;
      mesh.receiveShadow = true;
      inner.add(mesh);
      geos.forEach(x => x.dispose());
    }
    for (const e of this.extras) inner.add(e);
    return g;
  }
  // Split every part into single blocks (a 9x1x9 floor becomes 81 blocks) and
  // order them the way a builder would place them: bottom layer first, each
  // layer swept row by row. Returns meshes whose draw range reveals the first
  // k blocks, so a building under construction appears block by block.
  cells() {
    const out = [];
    for (const pt of this.parts) {
      const nx = pt.sx >= 1.5 ? Math.round(pt.sx) : 1, ny = pt.sy >= 1.5 ? Math.round(pt.sy) : 1, nz = pt.sz >= 1.5 ? Math.round(pt.sz) : 1;
      const cx = pt.sx / nx, cy = pt.sy / ny, cz = pt.sz / nz;
      for (let j = 0; j < ny; j++) for (let k = 0; k < nz; k++) for (let i = 0; i < nx; i++)
        out.push({ m: pt.m, x: pt.x + i * cx, y: pt.y + j * cy, z: pt.z + k * cz, sx: cx, sy: cy, sz: cz });
    }
    out.sort((a, b) => (Math.floor(a.y * 2) - Math.floor(b.y * 2)) || (Math.round(a.z) - Math.round(b.z)) || (((Math.round(a.z) & 1) ? -1 : 1) * (a.x - b.x)));
    return out;
  }
  compileStaged() {
    const g = new THREE.Group();
    const inner = new THREE.Group();
    inner.scale.setScalar(BLOCK);
    g.add(inner);
    const cells = this.cells();
    const groups = new Map(), solo = [];
    cells.forEach((pt, order) => {
      const mat = typeof pt.m === 'string' ? blockMat(pt.m) : pt.m;
      const geo = blockBoxGeo(pt.sx, pt.sy, pt.sz);
      if (Array.isArray(mat)) {
        const mesh = new THREE.Mesh(geo, mat);
        mesh.position.set(pt.x + pt.sx / 2, pt.y + pt.sy / 2, pt.z + pt.sz / 2);
        mesh.castShadow = mesh.receiveShadow = true;
        inner.add(mesh); solo.push({ mesh, order });
        return;
      }
      geo.translate(pt.x + pt.sx / 2, pt.y + pt.sy / 2, pt.z + pt.sz / 2);
      if (!groups.has(mat)) groups.set(mat, { geos: [], orders: [] });
      const gr = groups.get(mat); gr.geos.push(geo); gr.orders.push(order);
    });
    const meshes = [];
    for (const [mat, gr] of groups) {
      const mesh = new THREE.Mesh(mergeGeos(gr.geos), mat);
      mesh.castShadow = !mat.transparent; mesh.receiveShadow = true;
      mesh.frustumCulled = false;
      inner.add(mesh);
      meshes.push({ mesh, orders: gr.orders, per: gr.geos[0].index.count });
      gr.geos.forEach(x => x.dispose());
    }
    const show = k => {
      for (const m of meshes) {
        let n = 0; while (n < m.orders.length && m.orders[n] < k) n++;
        m.mesh.geometry.setDrawRange(0, n * m.per);
        m.mesh.visible = n > 0;
      }
      for (const s of solo) s.mesh.visible = s.order < k;
    };
    show(0);
    return { group: g, total: cells.length, show };
  }
}
const glow = c => cmat(c, { basic: true });
const BLACK = cmat('#07070a', { basic: true });
const mixStone = (x, y, z) => { const h = (x * 7 + y * 13 + z * 5) % 9; return h === 0 ? 'mossy_stonebrick' : h === 4 ? 'cracked_stonebrick' : 'stonebrick'; };
const mixCobble = (x, y, z) => ((x * 5 + y * 3 + z * 7) % 4 === 0 ? 'cobble' : 'mossy');

function spinMesh(material, size) {
  const m = new THREE.Mesh(BOX, material);
  m.scale.setScalar(size);
  return m;
}

const BUILDERS = {
  // ======================= Shared =======================
  // Cobblestone wall: fills the tile, 2 blocks high, with a post on top
  wall: (b, c) => {
    b.p('cobble', 0, 0, 0, 2, 1.75, 2);
    b.p('cobble', 0.5, 1.75, 0.5, 1, 0.25, 1);
  },
  // Crafting Station: just one crafting table and one furnace, side by side
  craftstation: (b, c) => {
    b.p('crafting_table', 0, 0, 0.5).p('furnace', 1, 0, 0.5);
    b.banner(0, 1, 0, c);
  },
  crafting_table: (b, c) => {
    b.p('crafting_table', 0, 0, 1).p('chest', 1, 0, 1).p('log', 0, 0, 0).p('barrel', 1, 0, 0);
    b.torch(0, 1, 0);
    b.banner(1, 1, 0, c);
  },
  furnace: (b, c) => {
    b.p('furnace', 0, 0, 1).p('furnace', 1, 0, 1);
    b.fill('cobble', 0, 0, 0, 0, 2, 0).slab('stonebrick', 0, 3, 0);
    b.p('chest', 1, 0, 0);
    b.banner(1, 1, 0, c);
  },

  mine: (b, c) => {
    // mineshaft entrance: oak support frame over a dark shaft, ladder, rails out to a minecart
    b.fill('cobble', 0, 0, 0, 3, 0, 3);
    b.p(BLACK, 1, 0.02, 1, 2, 0.01, 2);                      // the shaft
    b.p('cobble', 0.98, -0.01, 0.98, 2.04, 0.04, 0.04).p('cobble', 0.98, -0.01, 2.98, 2.04, 0.04, 0.04);
    for (const [x, z] of [[0.6, 0.6], [2.9, 0.6], [0.6, 2.9], [2.9, 2.9]]) b.p('planks', x, 0, z, 0.5, 2.6, 0.5);
    b.p('planks', 0.5, 2.6, 0.5, 3, 0.4, 0.6).p('planks', 0.5, 2.6, 2.9, 3, 0.4, 0.6);
    b.p('planks', 0.5, 2.6, 0.5, 0.6, 0.4, 3).p('planks', 2.9, 2.6, 0.5, 0.6, 0.4, 3);
    b.p('trapdoor', 1.1, 0.05, 1.1, 0.8, 0.9, 0.08);            // ladder rungs down the shaft wall
    b.p('rail', 1.4, 0.03, 2.9, 1.2, 0.02, 1.2);
    b.p(cmat('#7d7f85'), 1.45, 0.1, 3.15, 1.1, 0.55, 0.75).p(BLACK, 1.55, 0.5, 3.25, 0.9, 0.12, 0.55).p('cobble', 1.6, 0.45, 3.3, 0.8, 0.3, 0.45);
    b.torch(0.1, 0.1, 2.9);
    b.p('barrel', 3, 0, 3);
    b.banner(3.4, 0, 0.2, c);
  },
  smelter: (b, c) => {
    // super smelter: chest -> hopper line on top, 4 furnaces, hoppers below into an output chest
    for (let x = 0; x < 4; x++) b.p('furnace', x, 0, 1.5);
    for (let x = 0; x < 4; x++) b.p('hopper', x + 0.15, 1, 1.65, 0.7, 0.55, 0.7);
    b.p('chest', 0, 1.55, 1.5).p('chest', 1, 1.55, 1.5).p('chest', 2, 1.55, 1.5).p('chest', 3, 1.55, 1.5);
    b.p('cobble', 0, 0, 0, 4, 1, 1.5);
    b.p('chest', 1, 1, 0.3).p('chest', 2, 1, 0.3);
    b.p('hopper', 0.2, 1, 0.4, 0.6, 0.5, 0.6).p('hopper', 3.2, 1, 0.4, 0.6, 0.5, 0.6);
    b.slab('stonebrick', 0, 2.55, 1.5, 4, 1);
    b.p(glow('#ff9a2a'), 0.3, 0.2, 2.51, 3.4, 0.05, 0.01);
    b.banner(3.6, 0, 3.2, c);
  },
  netherportal: (b, c) => BUILDERS.portal(b, c),
  beacon: (b) => {
    // preview only (the live building uses beaconModel)
    b.p('obsidian', 2.5, 0, 2.5, 1, 0.3, 1).p('glass', 2.5, 0.3, 2.5, 1, 1, 1);
  },
  cobblegen: (b, c) => {
    // lava + water flowing into a channel; cobblestone forms between them
    b.fill('cobble', 0, 0, 0, 1, 0, 1);
    b.p('cobble', 0, 1, 0, 2, 0.5, 0.25).p('cobble', 0, 1, 1.75, 2, 0.5, 0.25);
    b.p('lava', 0, 1, 0.25, 0.7, 0.4, 1.5);
    b.p(cmat('#3a63c9', { transparent: true, opacity: 0.8 }), 1.3, 1, 0.25, 0.7, 0.35, 1.5);
    b.p('cobble', 0.7, 1, 0.5, 0.6, 0.6, 1);                  // the freshly formed block
    b.p('glass', -0.05, 1, -0.05, 0.1, 0.8, 2.1);
    b.banner(1.6, 1.5, 1.6, c);
  },
  // Roof: a plank-slab roof over a whole chunk (16x16 blocks) on four log posts.
  // The posts reach down so they still touch lower ground.
  roof: (b, c, o = {}) => {
    const W = (o.w || 8) * 2, H = (o.h || 8) * 2;
    for (const [x, z] of [[0, 0], [W - 1, 0], [0, H - 1], [W - 1, H - 1]]) b.fill('log', x, b.noBanner ? 0 : -6, z, x, 6, z);   // (posts reach underground for slopes, but not in the build-bar picture)
    b.p('planks', 0, 7, 0, W, 0.5, H);
    b.banner(W / 2 - 0.5, 7.5, H / 2 - 0.5, c);
  },
  // TNT cannon: a water channel, a dispenser of TNT and a redstone line
  tntcannon: (b, c) => {
    b.fill('cobble', 0, 0, 0, 3, 0, 3);
    b.p('cobble', 0, 1, 0, 4, 1, 1).p('cobble', 0, 1, 3, 4, 1, 1);
    b.p(cmat('#3a63c9', { transparent: true, opacity: 0.8 }), 0, 1, 1, 4, 0.8, 2);   // the water channel
    b.p('tnt', 2, 1.6, 1.5).p('tnt', 0.4, 1.6, 1.5);
    b.p('dispenser', 3, 2, 1.5).p('redstone_block', 3, 2, 0).p('redstone_block', 3, 2, 3);
    b.banner(0, 2, 0, c);
  },
  storage: (b, c) => {
    // a pile of chests: two double chests, one on top, a barrel
    b.p('chest', 0, 0, 0).p('chest', 1, 0, 0).p('chest', 0, 0, 1).p('barrel', 1, 0, 1);
    b.p('chest', 0, 1, 0);
    b.banner(1, 1, 1, c);
  },
  mobfarm: (b, c) => {
    // Dark-room tower: tall cobblestone shell, spawning floors marked by slab bands,
    // water streams on the floors push mobs to a central 22-block drop; kill chamber + hoppers at the bottom.
    b.each(0, 0, 0, 5, 9, 5, (x, y, z) => {
      const edge = x === 0 || x === 5 || z === 0 || z === 5;
      if (!edge) return null;
      if (y < 2 && z === 5 && (x === 2 || x === 3)) return null;          // kill-chamber opening
      if ((y === 4 || y === 7) && !((x === 0 || x === 5) && (z === 0 || z === 5))) return 'smooth_stone';
      return (x * 5 + y * 3 + z * 7) % 6 === 0 ? 'mossy' : 'cobble';
    });
    b.fill('cobble', 1, 0, 1, 4, 0, 4);
    b.p('cobble', 1, 10, 1, 4, 0.5, 4);
    // trapdoor lip around the roof + torches so nothing spawns on top
    b.p('trapdoor', -0.2, 10, -0.2, 6.4, 0.19, 0.2).p('trapdoor', -0.2, 10, 5.99, 6.4, 0.19, 0.2);
    b.p('trapdoor', -0.2, 10, 0, 0.2, 0.19, 6).p('trapdoor', 5.99, 10, 0, 0.2, 0.19, 6);
    b.torch(1, 10.5, 1).torch(4, 10.5, 4).torch(1, 10.5, 4).torch(4, 10.5, 1);
    // kill chamber: hoppers into chests
    b.p(BLACK, 1, 0.5, 4.9, 4, 1.5, 0.05);
    b.p('hopper', 2, 0, 5.1, 2, 0.6, 0.9).p('chest', 2, 0, 6).p('chest', 3, 0, 6);
    b.p(cmat('#3a63c9', { transparent: true, opacity: 0.8 }), 0.05, 4.95, 0.05, 0.02, 2, 5.9);
    b.banner(5.4, 0, 6, c);
  },
  spawner: (b, c) => {
    // Dungeon spawner walled in with cobblestone; water stream pushes zombies to a drop and a chest
    b.each(0, 0, 0, 3, 2, 3, (x, y, z) => {
      const edge = x === 0 || x === 3 || z === 0 || z === 3;
      if (!edge) return null;
      if (z === 3 && x >= 1 && x <= 2 && y >= 1) return null; // viewing window
      return mixCobble(x, y, z);
    });
    b.fill('mossy', 0, 0, 0, 3, 0, 3);
    b.p('glass', 1, 1, 3, 2, 2, 0.1);
    b.p('spawner', 1.5, 1, 1);
    const z = new THREE.Group();
    const zb = new THREE.Mesh(BOX, cmat('#4f8a3a')); zb.scale.set(0.25, 0.25, 0.25); zb.position.y = 0.3; z.add(zb);
    const zc = new THREE.Mesh(BOX, cmat('#2fa3a6')); zc.scale.set(0.15, 0.3, 0.22); z.add(zc);
    z.position.set(2, 1.4, 1.5);
    b.extra(z, 'spin');
    b.p(cmat('#3a63c9', { transparent: true, opacity: 0.75 }), 0.5, 1, 2, 3, 0.12, 0.9);  // water stream
    b.slab('cobble', 0, 3, 0, 4, 4);
    // drop chute + collection chest on the side
    b.fill('cobble', 4, 0, 1, 4, 2, 1);
    b.p('hopper', 4, 0, 2).p('chest', 4, 0, 3);
    b.banner(4, 0, 0, c);
  },
  // Hourglass creeper farm: a spawning floor pinched in the middle like an hourglass, walled,
  // under a trapdoor roof; carpets and two cats push creepers into the campfire channel.
  hourglass: (b, c) => {
    const widths = [6, 4, 2, 2, 4, 6];
    widths.forEach((w, z) => {
      const x0 = (6 - w) / 2;
      b.p('stone', x0, 0, z, w, 0.5, 1);
      b.p('cobble', x0, 0.5, z, 0.5, 1.5, 1).p('cobble', x0 + w - 0.5, 0.5, z, 0.5, 1.5, 1);
      b.p('trapdoor', x0, 2, z, w, 0.19, 1);
    });
    b.p('cobble', 0, 0.5, 0, 6, 1.5, 0.5).p('cobble', 0, 0.5, 5.5, 6, 1.5, 0.5);
    for (const [x, z] of [[1, 1], [4, 1], [1, 4], [4, 4]]) b.p('white_wool', x, 0.5, z, 1, 0.06, 1);
    // the two cats, one in each half
    b.p(cmat('#e8a04a'), 2.6, 0.55, 0.8, 0.8, 0.4, 0.45).p(cmat('#e8a04a'), 3.2, 0.75, 0.85, 0.35, 0.35, 0.35);
    b.p(cmat('#3a3a3a'), 2.6, 0.55, 4.75, 0.8, 0.4, 0.45).p(cmat('#3a3a3a'), 2.45, 0.75, 4.8, 0.35, 0.35, 0.35);
    // the pinch: water channel onto the campfires
    b.p(glow('#3a63c9'), 2, 0.5, 2, 2, 0.12, 2);
    b.p(glow('#ff8a1a'), 2.2, 0, 6, 1.6, 0.35, 0.6).p('log', 2.2, 0, 6, 1.6, 0.15, 0.6);
    b.banner(5.2, 0.5, 5.2, c);
  },
  ironfarm: (b, c) => {
    // Villager iron farm: three villagers in glass pods on a platform, a caged zombie scaring them,
    // a golem-spawning floor in the middle, lava blade, and a hopper into chests below.
    b.fill('cobble', 0, 0, 0, 5, 0, 5);
    for (const [x, z] of [[0, 0], [5, 0], [0, 5], [5, 5]]) b.fill('planks', x, 1, z, x, 4, z);
    b.p('planks', 0, 4, 0, 6, 0.5, 6);
    // villager pods along the back edge
    for (const x of [0.6, 2.4, 4.2]) {
      b.p('glass', x, 4.5, 4.4, 1.2, 1.6, 1.2);
      b.p(cmat('#6b4a2e'), x + 0.3, 4.5, 4.7, 0.6, 1, 0.6).p(cmat('#c89a74'), x + 0.33, 5.5, 4.73, 0.54, 0.5, 0.54).p(cmat('#a07858'), x + 0.53, 5.62, 4.65, 0.14, 0.24, 0.1);
    }
    // the caged zombie that scares them
    b.p('iron_bars', 2.3, 4.5, 0.4, 1.4, 1.8, 1.2).p(cmat('#4f8a3a'), 2.75, 4.6, 0.75, 0.5, 1.4, 0.5);
    // lava blade and collection
    b.p(glow('#ff7a1a'), 1, 1.8, 1, 4, 0.25, 3);
    b.p('glass', 1, 1, 1, 4, 0.8, 0.1).p('glass', 1, 1, 4, 4, 0.8, 0.1);
    b.p('hopper', 2, 0.5, 2, 2, 0.6, 1.4).p('chest', 2, 0, 5.2).p('chest', 3, 0, 5.2);
    b.p(cmat('#d8d8d0'), 2.4, 2.1, 2.2, 1.2, 1.6, 0.9);   // a golem on its way down
    b.banner(5.4, 0, 6, c);
  },
  redstonefarm: (b, c) => {
    // Witch-hut redstone farm: a dark-plank swamp hut on log stilts, a witch by her cauldron, trapdoor
    // floor over the drop, and a hopper into chests underneath glowing with redstone dust.
    for (const [x, z] of [[0, 0], [5, 0], [0, 5], [5, 5]]) b.fill('log', x, 0, z, x, 2, z);
    const dark = cmat('#4a3424'), darker = cmat('#33241a');
    b.p(dark, 0, 2.5, 0, 6, 0.5, 6);                                         // floor
    b.p(dark, 0, 3, 0, 6, 2.4, 0.4).p(dark, 0, 3, 5.6, 6, 2.4, 0.4).p(dark, 0, 3, 0, 0.4, 2.4, 6);   // walls (front open)
    b.p(darker, -0.3, 5.4, -0.3, 6.6, 0.5, 6.6).p(darker, 0.6, 5.9, 0.6, 4.8, 0.5, 4.8);             // stepped roof
    b.p('glass', 0.02, 3.8, 2.3, 0.1, 0.9, 1.4);                              // window
    b.p('trapdoor', 1.5, 3.01, 1.5, 3, 0.19, 3);                              // the floor the witches fall through
    // the witch: purple robe, face, big nose, pointed hat with a green buckle
    b.p(cmat('#3b2a5a'), 3.6, 3, 3.8, 0.7, 1.4, 0.7).p(cmat('#b98d6c'), 3.65, 4.4, 3.85, 0.6, 0.6, 0.6).p(cmat('#a07858'), 4.2, 4.55, 4.05, 0.18, 0.3, 0.2);
    b.p(cmat('#241632'), 3.5, 5, 3.7, 0.9, 0.15, 0.9).p(cmat('#241632'), 3.7, 5.15, 3.9, 0.5, 0.45, 0.5).p(cmat('#4caa3a'), 3.68, 5.15, 4.1, 0.54, 0.12, 0.1);
    b.p(cmat('#3a3a3a'), 1, 3, 3.6, 1.1, 0.9, 1.1).p(glow('#3fd46a'), 1.12, 3.82, 3.72, 0.86, 0.1, 0.86);   // cauldron (a bubbling brew)
    // kill chamber and collection under the hut
    b.p('cobble', 1.5, 0, 1.5, 3, 1.6, 0.4).p('cobble', 1.5, 0, 4.1, 3, 1.6, 0.4);
    b.p('hopper', 2, 0, 2.2, 2, 0.6, 1.6).p(glow('#ff2a1a'), 2.3, 0.62, 2.5, 1.4, 0.06, 1);           // redstone dust in the hopper
    b.p('chest', 2, 0, 6).p('chest', 3, 0, 6);
    // the redstone: spawning platforms on the roof, a tripwire (hooks + string) across the drop that
    // fires two dispensers (water to wash witches off the platforms) and four pistons that sweep them in
    b.p(dark, -0.5, 6.4, -0.5, 7, 0.25, 1.2).p(dark, -0.5, 6.4, 4.3, 7, 0.25, 1.2);           // spawning platforms
    b.p('dispenser', 0.4, 3, 0.4).p('dispenser', 4.6, 3, 0.4);
    b.p('piston', 0.4, 0, 0.6).p('piston', 4.6, 0, 0.6).p('piston', 0.4, 0, 4.4).p('piston', 4.6, 0, 4.4);
    b.p(cmat('#8a6230'), 1.3, 2.6, 0.2, 0.2, 0.4, 0.2).p(cmat('#8a6230'), 4.5, 2.6, 0.2, 0.2, 0.4, 0.2);   // tripwire hooks
    b.p(cmat('#f0f0f0', { basic: true }), 1.5, 2.75, 0.27, 3, 0.04, 0.05);                         // the string
    b.p(glow('#ff2a1a'), 1, 1.62, 0.6, 4, 0.05, 0.12);                                             // redstone wire
    b.banner(5.4, 0, 6, c);
  },
  supersmelter: (b, c) => {
    // A hopper-fed furnace bank: a chest of ore on top, hoppers into a row of lit furnaces,
    // hoppers underneath draining into the output chest.
    b.fill('stonebrick', 0, 0, 0, 3, 2, 1);
    for (let x = 0; x < 4; x++) b.p('hopper', x, 0, 2).p('furnace_on', x, 1, 2).p('hopper', x, 2, 2);
    b.p('chest', 1, 3, 2).p('chest', 2, 3, 2).p('chest', 1, 3, 1).p('chest', 2, 3, 1).p('chest', 1, 0, 3).p('chest', 2, 0, 3);
    b.banner(3.4, 0, 3.4, c);
  },
  warpedfarm: (b, c) => {
    // Warped-forest enderman farm: an open spawning platform on stems over a 1-block gap
    // (endermen are 3 tall, so they can't stand under it and won't teleport out), trapdoor
    // rails that walk them to the edge, and a fall into the kill chamber with hoppers and chests.
    for (const [x, z] of [[0, 0], [5, 0], [0, 5], [5, 5]]) b.fill('warped_stem', x, 0, z, x, 5, z);
    b.fill('cobble', 1, 0, 1, 4, 0, 4);
    b.p('warped_nylium_top', 0, 5, 0, 6, 0.5, 6);
    b.p(BLACK, 2, 5.01, 2, 2, 0.5, 2);                                     // the drop hole
    b.p('trapdoor', -0.2, 5.5, -0.2, 6.4, 0.19, 0.2).p('trapdoor', -0.2, 5.5, 5.99, 6.4, 0.19, 0.2);
    b.p('trapdoor', -0.2, 5.5, 0, 0.2, 0.19, 6).p('trapdoor', 5.99, 5.5, 0, 0.2, 0.19, 6);
    b.p('warped_wart', 0.5, 5.5, 0.5, 1, 1, 1).p('warped_wart', 4.5, 5.5, 4.5, 1, 1, 1).p('shroomlight', 4.5, 5.5, 0.5, 1, 1, 1);
    // an enderman on the platform (black, with purple eyes)
    b.p(cmat('#111'), 1.1, 5.5, 3.6, 0.5, 2.6, 0.4).p(cmat('#111'), 1, 8.1, 3.5, 0.7, 0.6, 0.6).p(glow('#d36bff'), 1.02, 8.35, 4.05, 0.66, 0.12, 0.08);
    // kill chamber
    b.p('cobble', 1, 0, 1, 4, 2, 0.5).p('cobble', 1, 0, 4.5, 4, 2, 0.5);
    b.p(glow('#ff6a1a'), 2, 0.5, 2, 2, 0.2, 2);                           // magma floor
    b.p('hopper', 1.5, 0, 5.1, 3, 0.6, 0.9).p('chest', 2, 0, 6).p('chest', 3, 0, 6);
    b.banner(5.4, 0, 6, c);
  },
  powderfarm: (b, c) => {
    // Trapdoor creeper farm (Java): 3 spawning floors, each 2 blocks high with trapdoors
    // hung under the ceiling so the gap is only 1 13/16 blocks — creepers fit, zombies and
    // skeletons don't. Carpets every 3rd block stop spiders. Cats in boats in the middle
    // scare creepers off the edge into the campfire kill chamber below.
    const floorY = [2, 5, 8];
    for (const [x, z] of [[0, 0], [5, 0], [0, 5], [5, 5]]) b.fill('cobble', x, 0, z, x, 10, z);
    b.fill('cobble', 1, 0, 1, 4, 0, 4);
    for (const fy of floorY) {
      b.p('stone', 0, fy, 0, 6, 1, 6);
      // trapdoors under the next ceiling (top half), lowering the space to 1 13/16
      b.p('trapdoor', 0.05, fy + 2.81, 0.05, 5.9, 0.19, 5.9);
      // carpets in a grid (spider-proofing)
      for (let x = 0; x < 6; x += 3) for (let z = 0; z < 6; z += 3) b.p('white_wool', x + 1, fy + 1, z + 1, 1, 0.06, 1);
      // cat in a boat
      b.p('planks', 2.4, fy + 1, 2.5, 1.2, 0.35, 0.9);
      b.p(cmat('#e8a04a'), 2.7, fy + 1.3, 2.7, 0.5, 0.35, 0.4).p(cmat('#e8a04a'), 3.15, fy + 1.45, 2.75, 0.3, 0.3, 0.3);
    }
    b.p('stone', 0, 11, 0, 6, 0.5, 6);
    b.torch(1, 11.5, 1).torch(4, 11.5, 4).torch(1, 11.5, 4).torch(4, 11.5, 1);
    // kill chamber: campfires keep the gunpowder; hoppers to chests
    b.p('cobble', 1, 0, 1, 4, 1, 1);
    b.p(glow('#ff8a1a'), 2, 1, 2.2, 2, 0.35, 1.6).p('log', 2, 1, 2.2, 2, 0.15, 1.6);
    b.p('hopper', 1, 0, 4.2, 4, 0.6, 1).p('chest', 1, 0, 5.2).p('chest', 2, 0, 5.2).p('chest', 3, 0, 5.2).p('chest', 4, 0, 5.2);
    b.banner(5.4, 0, 5.2, c);
  },

  // ======================= Zombies =======================
  crypt: (b, c) => {
    b.each(0, 0, 0, 5, 0, 5, mixCobble);
    const door = (x, y, z) => z === 5 && (x === 2 || x === 3) && y <= 2;
    const window = (x, y, z) => y === 2 && ((x === 5 && (z === 2 || z === 3)) || (z === 5 && (x === 1 || x === 4)));
    b.ring(0, 0, 5, 5, 1, 3, (x, y, z) => {
      const corner = (x === 0 || x === 5) && (z === 0 || z === 5);
      if (corner) return 'chiseled_stonebrick';
      if (door(x, y, z)) return null;
      if (window(x, y, z)) return 'iron_bars';
      return mixStone(x, y, z);
    });
    b.fill('stonebrick', 1, 1, 1, 4, 3, 4); // solid core
    b.door('dark_door', 2, 1, 4).door('dark_door', 3, 1, 4);
    b.fill('deepslate_tiles', 0, 4, 0, 5, 4, 5);
    b.fill('deepslate_tiles', 1, 5, 1, 4, 5, 4);
    b.fill('chiseled_stonebrick', 2, 6, 2, 3, 6, 3);
    for (const [x, z] of [[0, 0], [5, 0], [0, 5], [5, 5]]) b.p(new THREE.MeshLambertMaterial({ map: faceTex('zombie') }), x + 0.25, 5, z + 0.25, 0.5, 0.5, 0.5);
    b.lantern(1, 3, 5.6, true).lantern(4, 3, 5.6, true);
    b.p(cmat('#2a2a2e'), 1.45, 3.4, 5.5, 0.1, 0.6, 0.1).p(cmat('#2a2a2e'), 4.45, 3.4, 5.5, 0.1, 0.6, 0.1);
    b.banner(5, 5, 5, c);
  },
  graveyard: (b, c) => {
    b.p('podzol', 0, 0, 0, 4, 0.1, 4);
    for (const [x, z] of [[0, 0], [0, 2], [2, 0], [2, 2]]) {
      b.p('coarse_dirt', x + 0.5, 0.1, z + 0.15, 1.3, 0.12, 0.7);
      b.p((x + z) % 4 ? 'mossy' : 'cobble', x + 0.05, 0.1, z + 0.2, 0.45, 1.1, 0.6);
      b.p('stonebrick', x, 1.2, z + 0.15, 0.55, 0.15, 0.7);
    }
    for (let z = 0; z < 4; z++) b.fence(3, 0.1, z, 1.2);
    b.p('planks', 3.45, 0.7, 0, 0.1, 0.12, 4).p('planks', 3.45, 1.05, 0, 0.1, 0.12, 4);
    b.p('cobweb', 1.5, 0.1, 3, 1, 1, 0.02).p('dead_bush', 2.5, 0.1, 1.5, 0.8, 0.8, 0.02);
    b.fence(0, 0.1, 3, 1.5, 'wood_dark'); b.lantern(0, 1.6, 3, true);
    b.banner(3, 0.1, 3, c);
  },
  tomb: (b, c) => {
    b.ring(0, 0, 3, 3, 0, 1, (x, y, z) => (z === 3 && x === 1 && y <= 1) ? null : mixStone(x, y, z));
    b.fill('stonebrick', 1, 0, 1, 2, 1, 2);
    b.door('iron_door', 1, 0, 2);
    b.slab('smooth_stone', -0.25, 2, -0.25, 4.5, 4.5);
    b.fill('chiseled_stonebrick', 1, 2.5, 1, 2, 2.5, 2);
    b.p(new THREE.MeshLambertMaterial({ map: faceTex('zombie') }), 1.25, 3.5, 1.25, 0.5, 0.5, 0.5);
    b.lantern(2.3, 1.2, 3.6, true);
    b.banner(3, 2.5, 0, c);
  },
  brewery: (b, c) => {
    b.fill('cobble', 0, 0, 0, 3, 0, 3);
    for (const [x, z] of [[0, 0], [3, 0], [0, 3], [3, 3]]) b.fill('spruce_log_b', x, 1, z, x, 3, z);
    b.fill('spruce_planks', 1, 1, 0, 2, 2, 0).fill('spruce_planks', 0, 1, 1, 0, 2, 2);
    b.p('spruce_planks', -0.25, 4, -0.25, 4.5, 0.5, 4.5);
    b.p('spruce_planks', 0.5, 4.5, 0.5, 3, 0.5, 3);
    // cauldron with water
    b.p('cauldron', 2, 1, 1).p(cmat('#3a63c9'), 2.12, 1.8, 1.12, 0.76, 0.06, 0.76);
    // brewing stand
    b.p('stone', 1.1, 1, 2.1, 0.8, 0.12, 0.8).p(glow('#ffd24a'), 1.44, 1.12, 2.44, 0.12, 0.8, 0.12);
    for (const [dx, dz, col] of [[0.15, 0.15, '#ff3a6a'], [0.65, 0.2, '#3a8aff'], [0.4, 0.65, '#6aff4a']]) b.p(cmat(col), 1 + dx, 1.12, 2 + dz, 0.18, 0.3, 0.18);
    b.p('barrel', 1, 1, 1);
    b.lantern(1.5, 3.4, 1.5);
    b.banner(3, 1, 3.4, c);
  },

  fossilpit: (b, c) => {
    b.p('soul_sand', 0, 0, 0, 6, 0.4, 6);
    b.each(0, 0, 0, 5, 0, 5, (x, y, z) => (x === 0 || x === 5 || z === 0 || z === 5) ? 'netherrack' : null);
    for (let z = 0; z < 6; z++) b.p('bone_block', 2.5, 3, z);
    for (const z of [1, 3, 5]) {
      b.fill('bone_block', 0.5, 1, z, 0.5, 2, z).fill('bone_block', 4.5, 1, z, 4.5, 2, z);
      b.p('bone_block', 1.5, 2.5, z).p('bone_block', 3.5, 2.5, z);
    }
    b.p('bone_block', 2.5, 3, -0.6).p('bone_block', 2.5, 3.6, -0.9, 1, 0.6, 0.6);
    for (const [x, z] of [[1.5, 1.6], [4, 4.2]]) b.p(glow('#5ae8ff'), x, 0.4, z, 0.3, 0.5, 0.3);
    b.banner(5, 0.5, 2.5, c);
  },

  // ======================= Creepers =======================
  hollow: (b, c) => {
    b.each(0, 0, 0, 5, 1, 5, (x, y, z) => (z === 5 && (x === 2 || x === 3) && y === 1) ? null : mixCobble(x, y, z));
    b.p(BLACK, 2, 0.5, 4.95, 2, 1.5, 0.06);
    b.each(1, 2, 1, 4, 3, 4, (x, y, z) => (x * 3 + z + y) % 5 === 0 ? 'chiseled_stonebrick' : mixCobble(x, y, z));
    b.fill('chiseled_stonebrick', 2, 4, 2, 3, 4, 3);
    b.p('leaves', 0, 2, 0).p('leaves', 5, 2, 0).p('leaves', 0, 2, 5).p('leaves', 1, 4, 1).p('leaves', 4, 4, 4);
    b.p('vine', 6.01, 0.3, 0.5, 0.02, 1.6, 1.2).p('vine', 6.01, 0.6, 3.6, 0.02, 1.3, 1).p('vine', 1, 0.4, 6.01, 0.8, 1.5, 0.02).p('vine', 4.3, 0.7, 6.01, 1.2, 1.2, 0.02);
    b.redTorch(2, 2, 5).redTorch(3, 2, 5);
    b.banner(5, 2, 5, c);
  },
  burrow: (b, c) => {
    b.fill('stone', 0, 0, 0, 3, 0, 3);
    b.each(0, 1, 0, 3, 1, 3, (x, y, z) => (x === 0 || x === 3 || z === 0 || z === 3) ? 'grass' : 'dirt');
    b.fill('grass', 1, 2, 0, 2, 2, 2);
    b.p('stone', 0, 1, 0).p('cobble', 3, 1, 0);
    b.p(BLACK, 1, 0.1, 4.01, 2, 1.6, 0.02);
    b.p('moss', 3, 2, 3, 1, 0.1, 1).p('cobweb', 0.2, 1.2, 4.0, 0.7, 0.7, 0.02);
    b.banner(0, 2, 3, c);
  },

  den: (b, c) => {
    b.ring(0, 0, 3, 3, 0, 1, (x, y, z) => (z === 3 && x === 2) ? null : (x === 3 && z === 1 && y === 1) ? 'glass' : mixCobble(x, y, z));
    b.door('oak_door', 2, 0, 2);
    b.fill('leaves', -0.5, 2, -0.5, 3.5, 2, 3.5);
    b.fill('leaves', 0.5, 3, 0.5, 2.5, 3, 2.5);
    b.p('leaves', 1, 4, 1, 1, 1, 1);
    b.banner(0, 0, 3.5, c);
  },
  redstonelab: (b, c) => {
    b.p('smooth_stone', 0, 0, 0, 4, 0.5, 4);
    b.fill('stonebrick', 0, 0.5, 0, 3, 2.5, 0).fill('stonebrick', 0, 0.5, 1, 0, 2.5, 3);
    b.p('redstone_lamp_on', 1, 1.5, 0.01).p('redstone_lamp_on', 0.01, 1.5, 2);
    b.p('piston', 2, 0.5, 1).p('piston', 1, 0.5, 2).p('tnt', 3, 0.5, 1).p('redstone_block', 1, 0.5, 1);
    for (let k = 0; k < 3; k++) b.p(glow('#d41a0a'), 1.4, 0.52, 2 + k * 0.6 + 0.4, 0.2, 0.02, 0.5);
    b.p(glow('#d41a0a'), 2.2, 0.52, 3.3, 1.4, 0.02, 0.2);
    b.redTorch(3, 0.5, 3);
    b.p('crafting_table', 3, 0.5, 2.9, 1, 1, 1);
    b.banner(0, 2.5, 3, c);
  },
  dispenser: (b, c) => {
    b.fill('cobble', 0, 0, 0, 1, 0, 1);
    b.fill('stonebrick', 0, 1, 0, 1, 1, 1);
    const t = new THREE.Group();
    const m = new THREE.Mesh(BOX, blockMat('dispenser'));
    t.add(m); t.position.set(1, 2.5, 1);
    b.extra(t, 'turret');
    b.redTorch(0, 2, 0);
    b.banner(1.6, 2, -0.2, c);
  },
  depot: (b, c) => {
    b.p('planks', 0, 0, 0, 6, 0.1, 6);
    b.p('rail', 0, 0.12, 3, 6, 0.02, 1).p('gold_rail', 0, 0.12, 4.5, 6, 0.02, 1);
    for (const [x, z] of [[0, 0], [5, 0], [0, 2], [5, 2]]) b.fill('spruce_log_b', x, 0, z, x, 2, z);
    b.p('spruce_planks', -0.2, 3, -0.2, 6.4, 0.5, 3.4);
    b.p('tnt', 1, 0, 0).p('tnt', 2, 0, 0).p('tnt', 1, 1, 0).p('tnt', 3, 0, 1).p('tnt', 4, 0, 0);
    // minecart with TNT on the rail
    b.p(cmat('#7d7f85'), 2.1, 0.15, 3.1, 1.4, 0.7, 0.8).p(BLACK, 2.25, 0.6, 3.25, 1.1, 0.3, 0.5).p('tnt', 2.4, 0.5, 3.15, 0.8, 0.8, 0.7);
    b.fence(5, 0.1, 5).fence(0, 0.1, 5);
    b.banner(5, 0.1, 3, c);
  },

  // ======================= Endermen =======================
  spire: (b, c) => {
    b.fill('purpur', 0, 0, 0, 5, 0, 5);
    b.ring(0, 0, 5, 5, 1, 1, (x, y, z) => ((x === 0 || x === 5) && (z === 0 || z === 5)) ? 'purpur_pillar_b' : (z === 5 && (x === 2 || x === 3)) ? null : 'purpur');
    b.p(BLACK, 2, 1, 5.01, 2, 1, 0.02);
    b.ring(1, 1, 4, 4, 2, 6, (x, y, z) => ((x === 1 || x === 4) && (z === 1 || z === 4)) ? 'purpur_pillar_b' : (y === 4 && (x === 4 || z === 4)) ? 'magenta_glass' : 'purpur');
    b.fill('purpur', 2, 2, 2, 3, 6, 3);
    b.fill('end_stone_bricks', 0, 7, 0, 5, 7, 5);
    b.slab('purpur', 1, 8, 1, 4, 4);
    for (const [x, z] of [[0, 0], [5, 0], [0, 5], [5, 5]]) b.p(glow('#f8f4ff'), x + 0.44, 8, z + 0.44, 0.12, 1, 0.12);
    b.banner(5, 8, 2, c);
  },
  portal: (b, c) => {
    b.p('netherrack', -0.2, 0, -0.2, 4.4, 0.15, 4.4);
    b.fill('obsidian', 0, 0, 1, 3, 0, 1).fill('obsidian', 0, 4, 1, 3, 4, 1);
    b.fill('obsidian', 0, 1, 1, 0, 3, 1).fill('obsidian', 3, 1, 1, 3, 3, 1);
    b.p('crying', 3, 2, 1).p('crying', 0, 4, 1);
    const pl = new THREE.Mesh(blockBoxGeo(2, 3, 0.25), blockMat('portal'));
    pl.position.set(2, 2.5, 1.5);
    b.extra(pl, 'portal');
    b.p(glow('#ff8a1a'), 0.2, 0.15, 3, 0.6, 0.5, 0.6).p(glow('#ffcc33'), 0.35, 0.65, 3.15, 0.3, 0.3, 0.3);
    b.banner(3.5, 0.15, 3, c);
  },
  chorus: (b, c) => {
    b.fill('endstone', 0, 0, 0, 3, 0, 3);
    const plant = (x, z, h, dir) => {
      b.p('chorus', x + 0.2, 1, z + 0.2, 0.6, h, 0.6);
      b.p('chorus', x + 0.2 + dir * 0.6, 1 + h * 0.55, z + 0.2, 0.6, 0.6, 0.6);
      b.p('chorus', x + 0.2 + dir * 1.2, 1 + h * 0.55, z + 0.2, 0.6, h * 0.5, 0.6);
      b.p(cmat('#e0c8f0'), x + 0.1, 1 + h, z + 0.1, 0.8, 0.7, 0.8);
      b.p(cmat('#e0c8f0'), x + 0.1 + dir * 1.2, 1 + h * 1.05, z + 0.1, 0.8, 0.7, 0.8);
    };
    plant(0.5, 0.5, 2.5, 1); plant(2.2, 2.4, 3.2, -1); plant(0.4, 2.6, 1.6, 1);
    b.banner(3, 1, 0, c);
  },
  pod: (b, c) => {
    b.ring(0, 0, 3, 3, 0, 1, (x, y, z) => ((x === 0 || x === 3) && (z === 0 || z === 3)) ? 'purpur_pillar_b' : (x === 3 && z === 1 && y === 1) ? 'magenta_glass' : 'purpur');
    b.fill('purpur', 1, 0, 1, 2, 1, 2);
    b.p(BLACK, 1.5, 0, 4.01, 1, 2, 0.02);
    b.slab('purpur', -0.25, 2, -0.25, 4.5, 4.5);
    b.p('shulker_box', 1, 2.5, 1);
    b.p(glow('#f8f4ff'), 2.94, 2.5, 2.94, 0.12, 1, 0.12);
    b.banner(0, 2.5, 3, c);
  },
  library: (b, c) => {
    b.fill('deepslate_tiles', 0, 0, 0, 3, 0, 3);
    b.each(0, 1, 0, 3, 2, 0, (x, y) => (x === 2 && y === 2) ? null : 'bookshelf');
    b.each(0, 1, 1, 0, 2, 3, (x, y, z) => (z === 2 && y === 1) ? null : 'bookshelf');
    b.p('enchanting_table', 1.5, 1, 1.5, 1, 0.75, 1);
    const book = new THREE.Mesh(BOX, [cmat('#5a2a2a'), cmat('#5a2a2a'), cmat('#e8e0c8'), cmat('#5a2a2a'), cmat('#5a2a2a'), cmat('#5a2a2a')]);
    book.scale.set(0.55, 0.08, 0.4); book.position.set(2, 2.2, 2);
    b.extra(book, 'spin');
    b.lantern(3, 1, 3);
    b.banner(3, 1, 0, c);
  },
  crystal: (b, c) => {
    b.fill('obsidian', 0, 0, 0, 1, 3, 1);
    b.p('bedrock', 0.5, 4, 0.5);
    const cr = new THREE.Group();
    const gl = new THREE.Mesh(BOX, blockMat('glass')); gl.scale.setScalar(0.9); gl.rotation.set(0.6, 0, 0.6); cr.add(gl);
    const core = new THREE.Mesh(BOX, glow('#ff6ad5')); core.scale.setScalar(0.5); cr.add(core);
    cr.position.set(1, 6, 1);
    b.extra(cr, 'spin');
    b.banner(1.6, 0, -0.3, c);
  },
  exitportal: (b, c) => {
    b.ring(0, 0, 5, 5, 0, 0, () => 'bedrock');
    b.p('end_portal', 1, 0, 1, 4, 0.75, 4);
    b.fill('bedrock', 2.5, 0, 2.5, 2.5, 3, 2.5);
    for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) b.torch(2.5 + dx * 0.7, 2.2, 2.5 + dz * 0.7);
    const egg = eggModel(); egg.scale.setScalar(2); egg.position.set(3, 4, 3);
    b.extra(egg);
    b.banner(5, 1, 0, c);
  },
};

const buildCache = new Map();
// The block a building's structure is drawn in, swapped for the chosen building block
function remapFor(type, mat) {
  const def = BUILDINGS[type];
  if (!def?.generic) return null;
  const to = MATERIALS[mat] ? MATERIALS[mat].block : MATERIALS[def.base].block;
  const from = def.modelBlock || MATERIALS[def.base].block;
  return from === to ? null : [from, to];
}
export function buildingModel(type, color, opts = {}) {
  const key = type + color + (opts.w || '') + 'x' + (opts.h || '') + (opts.noBanner ? 'nb' : '') + (opts.mat || '');
  let proto = buildCache.get(key);
  if (!proto) {
    const b = new Build();
    b.noBanner = !!opts.noBanner;
    b.remap = remapFor(type, opts.mat);
    BUILDERS[type](b, color, opts);
    proto = b.compile();
    buildCache.set(key, proto);
  }
  // share geometry/material; deep-clone only the scene graph
  return proto.clone(true);
}

// A building under construction: shows only the first k placed blocks.
export function buildingStaged(type, color, opts = {}) {
  const b = new Build();
  b.remap = remapFor(type, opts.mat);
  BUILDERS[type](b, color, opts);
  return b.compileStaged();
}
// Number of blocks each building is made of (used to tune BUILD_BLOCKS in data.js)
export function buildingBlockCount(type) {
  const b = new Build();
  BUILDERS[type](b, '#ffffff');
  return b.cells().length;
}

// Beacon: 9x9 / 7x7 / 5x5 / 3x3 pyramid of mineral blocks, beacon on top.
// Origin = centre of the beacon tile at ground level.
export function beaconModel() {
  const g = new THREE.Group();
  const layers = [];
  const mats = ['iron_block', 'iron_block', 'gold_block', 'diamond_block'];
  for (let k = 0; k < 4; k++) {
    const n = 9 - k * 2;
    const m = new THREE.Mesh(blockBoxGeo(n, 1, n), blockMat(mats[k]));
    m.scale.setScalar(BLOCK);
    m.position.y = (k + 0.5) * BLOCK;
    m.castShadow = m.receiveShadow = true;
    m.visible = false;
    g.add(m); layers.push(m);
  }
  const beacon = new THREE.Group();
  const shell = new THREE.Mesh(BOX, blockMat('glass')); shell.scale.setScalar(BLOCK);
  const core = new THREE.Mesh(BOX, glow('#bdf6f2')); core.scale.setScalar(BLOCK * 0.6);
  const base = new THREE.Mesh(BOX, blockMat('obsidian')); base.scale.set(BLOCK * 0.9, BLOCK * 0.2, BLOCK * 0.9); base.position.y = -BLOCK * 0.4;
  beacon.add(base, core, shell);
  g.add(beacon);
  const beamMat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.45, depthWrite: false, blending: THREE.AdditiveBlending });
  const beam = new THREE.Mesh(BOX, beamMat);
  beam.scale.set(0.2, 30, 0.2); beam.visible = false;
  g.add(beam);
  return { group: g, layers, beacon, beam };
}

// Huge red mushroom (Minecraft-style), origin at the stem base
export function bigMushroom() {
  const b = new Build();
  b.fill('mushroom_stem', 0, 0, 0, 0, 4, 0);
  b.fill('mushroom_cap', -2, 5, -2, 2, 5, 2);
  b.fill('mushroom_cap', -2, 4, -2, 2, 4, -2).fill('mushroom_cap', -2, 4, 2, 2, 4, 2);
  b.fill('mushroom_cap', -2, 4, -1, -2, 4, 1).fill('mushroom_cap', 2, 4, -1, 2, 4, 1);
  b.fill('mushroom_cap', -1, 6, -1, 1, 6, 1);
  return b.compile();
}

// Ruined nether portal across the given 3 tiles (a row along x or y)
export function portalModel(tiles, heightAt) {
  const xs = tiles.map(t => t.x), ys = tiles.map(t => t.y);
  const alongX = new Set(ys).size === 1;
  const x0 = Math.min(...xs), y0 = Math.min(...ys);
  const h = Math.min(...tiles.map(t => heightAt(t.x, t.y)));
  const b = new Build();
  // 6 wide x 8 tall frame, partly collapsed
  const missing = new Set(['5,7', '5,6', '4,7', '0,3']);
  b.each(0, 0, 0, 5, 7, 0, (x, y) => {
    const frame = x === 0 || x === 5 || y === 0 || y === 7;
    if (!frame || missing.has(x + ',' + y)) return null;
    return (x * 3 + y) % 5 === 0 ? 'crying' : 'obsidian';
  });
  b.p('obsidian', 6, 0, 0.5).p('crying', -1, 0, 0.3).p('obsidian', 2, 0, 1.2);
  b.p('netherrack', -1, 0, -1, 8, 0.25, 3);
  b.p('gold_block', 3.2, 0.25, 1.1, 0.8, 0.8, 0.8);
  b.p('magma', 1, 0.25, -0.8).p('magma', 4.5, 0.25, 1.4);
  const g = b.compile();
  const inner = new THREE.Group();
  inner.add(g);
  if (alongX) g.position.set(0, 0, 0.75 / 1);
  else { g.rotation.y = -Math.PI / 2; g.position.set(0.25, 0, 0); }
  inner.position.set(x0, h, y0);
  return inner;
}

// ---------------------------------------------------------------------------
// Village buildings (decoration: walls block the tiles they stand on)
// A house covers hs.w x hs.h tiles = 2w x 2h blocks. Origin: the house's tile corner.
// ---------------------------------------------------------------------------
const VSTYLE = {
  plains: { wall: 'planks', post: 'log', base: 'cobble', roof: 'wood_dark' },
  desert: { wall: 'sand', post: 'terracotta', base: 'sand', roof: 'terracotta' },
  snowy: { wall: 'planks', post: 'spruce_log', base: 'cobble', roof: 'snow' },
};
export function villageHouse(hs, style = 'plains') {
  const S = VSTYLE[style] || VSTYLE.plains;
  const b = new Build();
  const W = hs.w * 2, D = hs.h * 2, wallH = hs.kind === 'smithy' ? 3 : 4;
  // stone footing, then walls with log corner posts
  b.fill(S.base, 0, 0, 0, W - 1, 0, D - 1);
  for (let y = 1; y <= wallH; y++) {
    b.ring(0, 0, W - 1, D - 1, y, y, (x, yy, z) => {
      const corner = (x === 0 || x === W - 1) && (z === 0 || z === D - 1);
      if (corner) return S.post;
      // a door gap on the front (low z) and windows at eye height
      if (z === 0 && x === Math.floor(W / 2) && yy <= 2) return null;
      if (yy === 2 && (x === 0 || x === W - 1) && z === Math.floor(D / 2)) return 'glass';
      if (yy === 2 && z === D - 1 && x === Math.floor(W / 2)) return 'glass';
      return S.wall;
    });
  }
  b.door('wood_dark', Math.floor(W / 2), 1, -1);
  // stepped roof: each layer one block narrower, overhanging by one
  const layers = Math.ceil(D / 2) + 1;
  for (let k = 0; k < layers; k++) {
    const z0 = -1 + k, z1 = D - k;
    if (z0 > z1) break;
    b.fill(S.roof, -1, wallH + 1 + k, z0, W, wallH + 1 + k, z1);
  }
  if (hs.kind === 'smithy') {
    // the weaponsmith's lava pit and anvil out front
    b.p(cmat('#3a3a40'), W - 1.6, 0, -1.6, 1.2, 0.8, 0.8);
    b.p(glow('#ff7a1a'), 0.2, 0, -1.4, 1.2, 0.3, 1.2);
  }
  return b.compile();
}
export function villageWell(style = 'plains') {
  const S = VSTYLE[style] || VSTYLE.plains;
  const b = new Build();
  // 2x2 blocks: cobble ring, water inside, four fence posts and a little roof
  b.ring(-0.5, -0.5, 1.5, 1.5, 0, 0, () => S.base);
  b.p('water', 0, 0.2, 0, 1, 0.6, 1);
  for (const [x, z] of [[-0.5, -0.5], [1.5, -0.5], [-0.5, 1.5], [1.5, 1.5]]) b.fence(x, 1, z, 2, 'planks');
  b.fill(S.roof, -0.5, 3, -0.5, 1.5, 3, 1.5);
  return b.compile();
}
