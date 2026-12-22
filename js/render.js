// ============================================================================
// Isometric 3D renderer built on Three.js.
// ============================================================================
import * as THREE from 'three';
import { G, R, UNITS, BUILDINGS, OBJECTIVES, DAY_LENGTH, NIGHT_START, FACTIONS, BLOCK, CHUNK as D_CHUNK, DIMS, dimAt, CARRY_KEYS, POINT_KEYS } from './data.js';
import { blockMat, tex } from './textures.js';
import { BOX, unitModel, catModel, golemModel, chickenModel, buildingModel, buildingStaged, villageHouse, villageWell, eggModel, discModel, starModel, boatModel, sheepModel, cowModel, beaconModel, bigMushroom, cmat, blockBoxGeo, mergeGeos } from './models.js';

const TOP_KEY = { [G.GRASS]: 'grass', [G.SAND]: 'sand', [G.DIRT]: 'dirt', [G.MYCELIUM]: 'mycelium', [G.OBSIDIAN]: 'obsidian', [G.NETHERRACK]: 'netherrack', [G.GRAVEL]: 'gravel', [G.SNOW]: 'snow', [G.STONE]: 'stone', [G.PODZOL]: 'podzol', [G.RED_SAND]: 'red_sand', [G.SOUL_SAND]: 'soul_sand', [G.END_STONE]: 'endstone', [G.BLACKSTONE]: 'blackstone', [G.NETHER_BRICK]: 'nether_bricks', [G.STONE_BRICK]: 'stonebrick', [G.PATH]: 'path', [G.FARMLAND]: 'farmland', [G.WARPED_NYLIUM]: 'warped_nylium', [G.SWAMP]: 'swamp' };
const FILL_KEY = { grass: 'dirt', snow: 'dirt', mycelium: 'dirt', dirt: 'dirt', sand: 'sand', obsidian: 'stone', netherrack: 'netherrack', gravel: 'stone', stone: 'stone', podzol: 'dirt', red_sand: 'terracotta', soul_sand: 'netherrack', endstone: 'endstone', blackstone: 'blackstone', nether_bricks: 'netherrack', stonebrick: 'stone', path: 'dirt', farmland: 'dirt', warped_nylium: 'netherrack', swamp: 'dirt' };
const DEEP_KEY = { over: 'stone', nether: 'netherrack', end: 'endstone' };
const SKY = { nether: '#3a0e0a', end: '#0e0a18' };
const WATER_Y = 0.8;
const CARRY_MAT = { wheat: 'hay', lava_bucket: 'iron_block', water_bucket: 'iron_block', sand: 'sand', glass: 'glass', obsidian: 'obsidian', blaze_rod: 'glowstone', oak_log: 'log', cobblestone: 'cobble', stone: 'stone', raw_iron: 'iron_ore', coal: 'coal_ore', raw_gold: 'gold_ore', redstone: 'redstone_ore', diamond: 'diamond_ore', coal_ore: 'coal_ore', iron_ore: 'iron_ore', gold_ore: 'gold_ore', redstone_ore: 'redstone_ore', diamond_ore: 'diamond_ore' };
// one terrain slab = 2x2 blocks across, 1 block tall (1 x 0.5 x 1 world units)
const SLAB_GEO = blockBoxGeo(2, 1, 2); SLAB_GEO.scale(BLOCK, BLOCK, BLOCK);
const ORE_KEY = { [R.STONE]: 'stone', [R.IRON]: 'iron_ore', [R.COAL]: 'coal_ore', [R.GOLD]: 'gold_ore', [R.REDSTONE]: 'redstone_ore', [R.DIAMOND]: 'diamond_ore' };
const SHOT_STYLE = {
  arrow: { color: '#8a6a3a', size: [0.35, 0.05, 0.05], speed: 16, arc: 0.4 },
  trident: { color: '#4fd8d0', size: [0.45, 0.06, 0.06], speed: 14, arc: 0.6 },
  pellet: { color: '#3a3a3a', size: [0.14, 0.14, 0.14], speed: 10, arc: 1.2, trail: '#ff9a3a' },
  bullet: { color: '#f2f2d0', size: [0.16, 0.16, 0.16], speed: 7, arc: 0.2, trail: '#e0c0ff' },
  breath: { color: '#c060ff', size: [0.3, 0.3, 0.3], speed: 9, arc: -0.2, trail: '#d080ff' },
  tnt: { color: '#d23a2a', size: [0.42, 0.42, 0.42], speed: 6, arc: 2.2, trail: '#9a9a9a' },
};

export class Renderer {
  constructor(container, map, players, myId) {
    this.container = container;
    this.map = map;
    this.drawnGround = new Uint8Array(map.ground);   // the ground as drawn (to spot tiles that change)
    this.players = players;
    this.myId = myId;
    this.N = map.w;
    this.selected = new Set();
    this.units = new Map();
    this.buildings = new Map();
    this.shake = 0;
    this.time = 0;
    this.gameTime = 0;
    this.rain = false;

    const r = this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    // render resolution adapts to how fast the machine draws (see adaptQuality): it starts at the screen's
    // own sharpness (at most 2x) and steps down, then drops shadows, if frames run slow
    this.gfx = { cap: Math.min(window.devicePixelRatio || 1, 2), floor: 0.75, ratio: Math.min(window.devicePixelRatio || 1, 2), t: 0, n: 0, good: 0, shadows: true, frame: 0 };
    const forced = new URLSearchParams(location.search).get('gfx');   // ?gfx=low / ?gfx=high to pin it
    if (forced === 'low') { this.gfx.ratio = this.gfx.cap = 1; this.gfx.shadows = false; }
    this.gfx.fixed = !!forced;
    r.setPixelRatio(this.gfx.ratio);
    r.shadowMap.enabled = true;
    r.shadowMap.type = THREE.PCFShadowMap;   // (the soft variant costs a lot more for little difference from above)
    r.shadowMap.autoUpdate = false;          // redrawn every other frame instead (renderPasses)
    r.outputColorSpace = THREE.SRGBColorSpace;
    container.appendChild(r.domElement);
    this.canvas = r.domElement;

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color('#87b8ff');
    this.camera = new THREE.OrthographicCamera(-10, 10, 10, -10, 0.1, 400);
    this.camTarget = new THREE.Vector3(this.N / 2, 1, this.N / 2);
    this.camRot = Math.PI / 4;
    this.camRotTarget = this.camRot;
    this.viewSize = 10;

    this.hemi = new THREE.HemisphereLight(0xdfefff, 0x5a4a3a, 0.9);
    this.scene.add(this.hemi);
    this.sun = new THREE.DirectionalLight(0xfff4e0, 1.6);
    this.sun.castShadow = this.gfx.shadows;
    this.sun.shadow.mapSize.set(2048, 2048);
    const sc = this.sun.shadow.camera;
    sc.left = -46; sc.right = 46; sc.top = 46; sc.bottom = -46; sc.near = 1; sc.far = 200;
    this.sun.shadow.bias = -0.0006;
    this.sun.position.set(this.N / 2 + 30, 60, this.N / 2 + 10);
    this.sun.target.position.set(this.N / 2, 0, this.N / 2);
    this.scene.add(this.sun, this.sun.target);
    // Layers: 0 world, 1 my mobs, 2 other mobs, 3 overlays drawn with the mobs (hp bars,
    // flames, particles, rain). Mobs are drawn last so anything hiding them can show
    // their silhouette (see frame()).
    this.hemi.layers.enableAll(); this.sun.layers.enableAll(); this.sun.shadow.camera.layers.enableAll();
    this.silMats = [null, new THREE.MeshBasicMaterial({ color: 0x3d8bff, depthFunc: THREE.GreaterDepth, depthWrite: false }),
      new THREE.MeshBasicMaterial({ color: 0xff3d3d, depthFunc: THREE.GreaterDepth, depthWrite: false })];

    this.raycaster = new THREE.Raycaster();
    this.buildTerrain();
    this.buildFeatures();
    this.initParticles();
    this.initRain();
    this.projectiles = [];

    // placement ghost
    this.ghost = new THREE.Mesh(BOX, new THREE.MeshBasicMaterial({ color: 0x44ff44, transparent: true, opacity: 0.35, depthWrite: false }));
    this.ghost.visible = false;
    this.scene.add(this.ghost);
    // rally flag marker
    this.rallyMarker = new THREE.Group();
    const pole = new THREE.Mesh(BOX, cmat('#ddd')); pole.scale.set(0.05, 0.9, 0.05); pole.position.y = 0.45; this.rallyMarker.add(pole);
    this.rallyFlag = new THREE.Mesh(BOX, cmat('#fff')); this.rallyFlag.scale.set(0.35, 0.22, 0.03); this.rallyFlag.position.set(0.18, 0.78, 0); this.rallyMarker.add(this.rallyFlag);
    this.rallyMarker.visible = false;
    this.scene.add(this.rallyMarker);
    // move-order marker
    this.markers = [];

    this.resize();
    window.addEventListener('resize', () => this.resize());
  }

  // -------------------------------------------------------------------------
  heightAt(x, y) {
    if (x < 0 || y < 0 || x >= this.N || y >= this.N) return WATER_Y;
    const i = y * this.N + x;
    const g = this.map.ground[i];
    if (g === G.WATER) return WATER_Y;
    if (g === G.LAVA) return Math.max(0.5, this.map.height[i]);
    if (g === G.VOID) return 0;
    return this.map.height[i];
  }
  groundY(x, y) { return this.heightAt(Math.floor(x), Math.floor(y)); }

  // -------------------------------------------------------------------------
  // The world is far too big to draw at once, so it streams in 32x32-tile
  // regions around the camera (like Minecraft loading chunks) and far ones
  // are thrown away again.
  // -------------------------------------------------------------------------
  buildTerrain() {
    this.RS = 32;
    this.RN = Math.ceil(this.N / this.RS);
    this.regions = new Map();
    this.dirtyRegions = new Set();
    const lt = tex('lava').clone(); lt.needsUpdate = true; this.lavaTex = lt;
    this.lavaMat = new THREE.MeshBasicMaterial({ map: lt });
    this.initChunkOverlay();

    // water + sea floor
    const wt = tex('water').clone();
    wt.wrapS = wt.wrapT = THREE.RepeatWrapping;
    wt.needsUpdate = true;
    this.waterTex = wt;
    const OW = DIMS.over.w;
    wt.repeat.set(OW, OW);
    const water = new THREE.Mesh(new THREE.PlaneGeometry(OW, OW), new THREE.MeshLambertMaterial({ map: wt, transparent: true, opacity: 0.72, depthWrite: false }));
    water.rotation.x = -Math.PI / 2;
    water.position.set(OW / 2, WATER_Y, OW / 2);
    water.renderOrder = 2;
    this.scene.add(water);
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(OW, OW), new THREE.MeshLambertMaterial({ color: '#8a7f5a' }));
    floor.rotation.x = -Math.PI / 2;
    floor.position.set(OW / 2, -0.02, OW / 2);
    floor.receiveShadow = true;
    this.scene.add(floor);
  }

  // load what the camera can see (nearest first, a few per frame), drop what's far away
  updateRegions(force = false) {
    const RS = this.RS, RN = this.RN;
    const aspect = this.container.clientWidth / Math.max(1, this.container.clientHeight);
    const reach = this.viewSize * Math.max(aspect, 1.8) * 1.25 + RS * 0.75;
    const cx = this.camTarget.x, cz = this.camTarget.z;
    const want = [];
    const r0x = Math.max(0, Math.floor((cx - reach) / RS)), r1x = Math.min(RN - 1, Math.floor((cx + reach) / RS));
    const r0y = Math.max(0, Math.floor((cz - reach) / RS)), r1y = Math.min(RN - 1, Math.floor((cz + reach) / RS));
    for (let ry = r0y; ry <= r1y; ry++) for (let rx = r0x; rx <= r1x; rx++) {
      const d = Math.hypot((rx + 0.5) * RS - cx, (ry + 0.5) * RS - cz);
      if (d > reach + RS * 0.71) continue;
      want.push([d, ry * RN + rx]);
    }
    want.sort((a, b) => a[0] - b[0]);
    let budget = force ? 999 : 3;
    for (const [, key] of want) {
      if (this.regions.has(key)) {
        if (this.groundDirty?.has(key) && budget > 0) { this.groundDirty.delete(key); this.unloadRegion(key, this.regions.get(key)); this.loadRegion(key); budget--; }
        else if (this.dirtyRegions.has(key) && budget > 0) { this.rebuildRegionRes(key); budget--; }
        continue;
      }
      if (budget-- <= 0) break;
      this.loadRegion(key);
    }
    // unload regions well outside the view
    for (const [key, reg] of this.regions) {
      const rx = key % RN, ry = (key / RN) | 0;
      if (Math.hypot((rx + 0.5) * RS - cx, (ry + 0.5) * RS - cz) > reach + RS * 2.5) this.unloadRegion(key, reg);
    }
  }
  loadRegion(key) {
    const RS = this.RS, rx = key % this.RN, ry = (key / this.RN) | 0;
    const x0 = rx * RS, y0 = ry * RS, x1 = Math.min(this.N, x0 + RS), y1 = Math.min(this.N, y0 + RS);
    // nothing but void (the gaps between dimensions)? remember it as empty
    let any = false;
    for (let y = y0; y < y1 && !any; y += 2) for (let x = x0; x < x1; x += 2) if (this.map.ground[y * this.N + x] !== G.VOID) { any = true; break; }
    const reg = { group: new THREE.Group(), res: new THREE.Group(), x0, y0, x1, y1 };
    if (any) {
      this.terrainFor(reg);
      this.decorFor(reg);
      this.resourcesFor(reg);
    }
    reg.group.add(reg.res);
    this.scene.add(reg.group);
    this.regions.set(key, reg);
    this.dirtyRegions.delete(key);
  }
  unloadRegion(key, reg) {
    this.scene.remove(reg.group);
    reg.group.traverse(o => { if (o.geometry && o.geometry !== SLAB_GEO) o.geometry.dispose(); if (o.isInstancedMesh) o.dispose(); });
    this.regions.delete(key);
  }
  rebuildRegionRes(key) {
    const reg = this.regions.get(key);
    this.dirtyRegions.delete(key);
    if (!reg) return;
    for (const c of [...reg.res.children]) { reg.res.remove(c); c.geometry?.dispose(); }
    this.resourcesFor(reg);
  }

  terrainFor(reg) {
    const N = this.N, m = this.map;
    const lists = {};
    const add = (key, x, y, z) => { (lists[key] ||= []).push(x, y, z); };
    const H = (x, y) => { if (x < 0 || y < 0 || x >= N || y >= N) return 0; const g = m.ground[y * N + x]; return g === G.WATER || g === G.LAVA || g === G.VOID ? 0 : m.height[y * N + x]; };
    const lava = [];
    for (let y = reg.y0; y < reg.y1; y++) for (let x = reg.x0; x < reg.x1; x++) {
      const i = y * N + x;
      const g = m.ground[i];
      if (g === G.VOID) continue;
      if (g === G.WATER) {
        add((x * 7 + y * 13) % 5 === 0 ? 'gravel' : 'sand', x, -0.5, y);
        continue;
      }
      if (g === G.LAVA) { lava.push(x, y); continue; }
      const h = m.height[i];
      const deep = DEEP_KEY[dimAt(x, y)] || 'stone';
      const top = TOP_KEY[g];
      const minN = Math.min(H(x - 1, y), H(x + 1, y), H(x, y - 1), H(x, y + 1));
      for (let k = Math.max(0, minN - 1) * 2; k < h * 2; k++) {
        const depth = h * 2 - 1 - k; // in blocks below the surface
        const key = depth === 0 ? top : (top === 'snow' && h >= 5) ? 'stone' : (depth <= 3 ? FILL_KEY[top] : deep);
        add(key, x, k * 0.5, y);
      }
    }
    const mtx = new THREE.Matrix4();
    for (const key in lists) {
      const L = lists[key];
      const n = L.length / 3;
      const im = new THREE.InstancedMesh(SLAB_GEO, blockMat(key), n);
      for (let k = 0; k < n; k++) {
        mtx.makeTranslation(L[k * 3] + 0.5, L[k * 3 + 1] + 0.25, L[k * 3 + 2] + 0.5);
        im.setMatrixAt(k, mtx);
      }
      im.computeBoundingSphere();
      im.receiveShadow = true;
      im.castShadow = key !== 'sand' && key !== 'gravel';
      reg.group.add(im);
    }
    if (lava.length) {
      const im = new THREE.InstancedMesh(SLAB_GEO, this.lavaMat, lava.length / 2);
      for (let k = 0; k < lava.length / 2; k++) { const lx = lava[k * 2], ly = lava[k * 2 + 1]; mtx.makeTranslation(lx + 0.5, Math.max(0, m.height[ly * N + lx] - 0.25), ly + 0.5); im.setMatrixAt(k, mtx); }
      im.computeBoundingSphere();
      reg.group.add(im);
    }
  }

  // Grass, flowers, ferns, dead bushes, wheat (crossed planes) and cacti
  decorFor(reg) {
    const N = this.N, m = this.map;
    if (!m.decor) return;
    const KEYS = { 1: 'tall_grass', 2: 'poppy', 3: 'dandelion', 4: 'dead_bush', 6: 'fern', 7: 'wheat' };
    const lists = {};
    for (let y = reg.y0; y < reg.y1; y++) for (let x = reg.x0; x < reg.x1; x++) {
      const i = y * N + x, d = m.decor[i];
      if (!d || m.ground[i] === G.WATER) continue;
      const h = m.height[i];
      const r = ((x * 73856093) ^ (y * 19349663)) >>> 0;
      if (d === 5) {
        const tall = 2 + (r % 2);
        const g = blockBoxGeo(0.85, tall, 0.85);
        g.translate(0.5, tall / 2, 0.5); g.scale(BLOCK * 1.6, BLOCK, BLOCK * 1.6); g.translate(x + 0.5 - 0.68, h, y + 0.5 - 0.68);
        (lists.cactus ||= []).push(g);
        continue;
      }
      const key = KEYS[d];
      if (d === 7) {
        // wheat: a 2x2 patch of crop crosses per tile
        for (const [ox, oz] of [[0.25, 0.25], [0.75, 0.25], [0.25, 0.75], [0.75, 0.75]]) for (const rot of [Math.PI / 4, -Math.PI / 4]) {
          const g = new THREE.PlaneGeometry(BLOCK * 0.9, BLOCK * 0.9);
          g.rotateY(rot); g.translate(x + ox, h + BLOCK * 0.45, y + oz);
          (lists[key] ||= []).push(g);
        }
        continue;
      }
      const px = x + 0.25 + (r % 5) * 0.1, pz = y + 0.25 + ((r >> 4) % 5) * 0.1;
      for (const rot of [Math.PI / 4, -Math.PI / 4]) {
        const g = new THREE.PlaneGeometry(BLOCK * 0.9, BLOCK * 0.9);
        g.rotateY(rot); g.translate(px, h + BLOCK * 0.45, pz);
        (lists[key] ||= []).push(g);
      }
    }
    for (const key in lists) {
      const geos = lists[key].map(g => g.index ? g : g.toNonIndexed());
      const mesh = new THREE.Mesh(mergeGeos(geos), blockMat(key));
      mesh.receiveShadow = true; mesh.castShadow = key === 'cactus';
      reg.group.add(mesh);
      geos.forEach(g => g.dispose());
    }
  }

  // Chunk borders draped over the terrain, with a "% mined" label per chunk.
  // Only the chunks around the camera get lines and labels.
  initChunkOverlay() {
    this.chunkLines = new THREE.LineSegments(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ color: 0xffee55, transparent: true, opacity: 0.8, depthTest: false }));
    this.chunkLines.renderOrder = 20;
    this.chunkLines.visible = false;
    this.scene.add(this.chunkLines);
    this.chunkLabels = [];
    for (let k = 0; k < 81; k++) {
      const canvas = document.createElement('canvas');
      canvas.width = 128; canvas.height = 48;
      const t = new THREE.CanvasTexture(canvas);
      t.magFilter = THREE.NearestFilter;
      const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: t, depthTest: false, transparent: true }));
      sp.scale.set(2.4, 0.9, 1);
      sp.renderOrder = 21; sp.visible = false;
      sp.userData = { canvas, last: -1, ci: -1 };
      this.scene.add(sp);
      this.chunkLabels.push(sp);
    }
    this.chunkCenter = -1;
    this.chunkPct = null;
  }
  setChunks(ch) { this.chunkPct = ch; }
  updateChunkOverlay() {
    const show = !!(this.showChunks || this.chunkToggle) && this.dim === 'over';
    this.chunkLines.visible = show;
    if (!show) { for (const sp of this.chunkLabels) sp.visible = false; return; }
    const C = D_CHUNK, OW = DIMS.over.w, MCN = this.N / C;
    const ccx = Math.floor(this.camTarget.x / C), ccy = Math.floor(this.camTarget.z / C);
    const key = ccy * MCN + ccx;
    if (key !== this.chunkCenter) {
      this.chunkCenter = key;
      const R = 4;
      const x0 = Math.max(0, (ccx - R) * C), x1 = Math.min(OW, (ccx + R + 1) * C), y0 = Math.max(0, (ccy - R) * C), y1 = Math.min(OW, (ccy + R + 1) * C);
      const hAt = (x, y) => Math.max(this.heightAt(Math.min(OW - 1, x), Math.min(OW - 1, y)), this.heightAt(Math.max(0, x - 1), Math.min(OW - 1, y)), this.heightAt(Math.min(OW - 1, x), Math.max(0, y - 1)), this.heightAt(Math.max(0, x - 1), Math.max(0, y - 1))) + 0.04;
      const pts = [];
      for (let k = x0; k <= x1; k += C) for (let t = y0; t < y1; t++) pts.push(k, hAt(k, t), t, k, hAt(k, t + 1), t + 1);
      for (let k = y0; k <= y1; k += C) for (let t = x0; t < x1; t++) pts.push(t, hAt(t, k), k, t + 1, hAt(t + 1, k), k);
      this.chunkLines.geometry.dispose();
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
      this.chunkLines.geometry = geo;
      let n = 0;
      for (let cy = ccy - R; cy <= ccy + R; cy++) for (let cx = ccx - R; cx <= ccx + R; cx++) {
        const sp = this.chunkLabels[n++];
        if (cx < 0 || cy < 0 || (cx + 1) * C > OW || (cy + 1) * C > OW) { sp.userData.ci = -1; continue; }
        sp.userData.ci = cy * MCN + cx; sp.userData.last = -1;
        const x = cx * C + C / 2, y = cy * C + C / 2;
        sp.position.set(x, this.heightAt(Math.floor(x), Math.floor(y)) + 1.2, y);
      }
    }
    for (const sp of this.chunkLabels) {
      const ci = sp.userData.ci;
      sp.visible = ci >= 0;
      if (ci < 0 || !this.chunkPct) continue;
      const v = this.chunkPct[ci];
      if (sp.userData.last === v) continue;
      sp.userData.last = v;
      const g = sp.userData.canvas.getContext('2d');
      g.clearRect(0, 0, 128, 48);
      g.fillStyle = 'rgba(0,0,0,0.6)'; g.fillRect(8, 4, 112, 40);
      g.fillStyle = v >= 100 ? '#ff6a5a' : v >= 50 ? '#ffb84a' : '#ffffff';
      g.font = 'bold 26px monospace'; g.textAlign = 'center'; g.textBaseline = 'middle';
      g.fillText(v >= 100 ? 'MINED' : `${v}%`, 64, 25);
      sp.material.map.needsUpdate = true;
    }
  }

  resourcesFor(reg) {
    const N = this.N, m = this.map;
    const lists = {}, planes = {};
    // boxes in block units (1 block = BLOCK world units), origin at tile corner
    const add = (key, x, y, z, bx, by, bz, sx = 1, sy = 1, sz = 1) => {
      const g = blockBoxGeo(sx, sy, sz);
      g.translate(bx + sx / 2, by + sy / 2, bz + sz / 2);
      g.scale(BLOCK, BLOCK, BLOCK);
      g.translate(x, y, z);
      (lists[key] ||= []).push(g);
    };
    const hash = (x, y) => ((x * 73856093) ^ (y * 19349663)) >>> 0;
    for (let y = reg.y0; y < reg.y1; y++) for (let x = reg.x0; x < reg.x1; x++) {
      const i = y * N + x;
      const t = m.res[i];
      if (!t) continue;
      const h = m.height[i];
      const hs = hash(x, y);
      if (t === R.SAPLING) {
        // a little oak sapling: a stick of trunk and a tuft of leaves
        add('log', x, h, y, 0.85, 0, 0.85, 0.3, 0.6, 0.3);
        add('leaves', x, h, y, 0.6, 0.6, 0.6, 0.8, 0.7, 0.8);
        continue;
      }
      if (t === R.CROP || t === R.WHEAT) {
        // a 2x2 patch of crop crosses: green while it grows, golden when it's ripe
        const key = t === R.WHEAT ? 'wheat' : 'tall_grass', s = t === R.WHEAT ? 0.9 : 0.5;
        for (const [ox, oz] of [[0.25, 0.25], [0.75, 0.25], [0.25, 0.75], [0.75, 0.75]]) for (const rot of [Math.PI / 4, -Math.PI / 4]) {
          const g = new THREE.PlaneGeometry(BLOCK * 0.9, BLOCK * s);
          g.rotateY(rot); g.translate(x + ox, h + BLOCK * s / 2, y + oz);
          (planes[key] ||= []).push(g);
        }
        continue;
      }
      if (t === R.TREE) {
        const kind = m.tree ? m.tree[i] : 0;
        const ox = (hs >> 3) % 2 ? 0.5 : 0.25, oz = (hs >> 5) % 2 ? 0.5 : 0.25;
        const bx = ox * 2, bz = oz * 2;
        if (kind === 3) {
          // huge warped fungus: a teal-streaked stem under a wide wart cap, a shroomlight tucked beneath
          const th = 4 + (hs % 2);
          add('warped_stem', x, h, y, bx, 0, bz, 1, th, 1);
          add('warped_wart', x, h, y, bx - 1, th, bz - 1, 3, 1, 3);
          add('warped_wart', x, h, y, bx - 0.5, th + 1, bz - 0.5, 2, 1, 2);
          add('warped_wart', x, h, y, bx - 1, th - 1, bz - 1, 1, 1, 1);
          add('shroomlight', x, h, y, bx + 1, th - 1, bz + 1, 1, 1, 1);
        } else if (kind === 2) {
          // spruce: tall trunk, stacked shrinking leaf layers
          const th = 5 + (hs % 2);
          add('spruce_log', x, h, y, bx, 0, bz, 1, th, 1);
          add('spruce_leaves', x, h, y, bx - 1, 2, bz - 1, 3, 1, 3);
          add('spruce_leaves', x, h, y, bx - 0.5, 3, bz - 0.5, 2, 1, 2);
          add('spruce_leaves', x, h, y, bx - 1, 4, bz - 1, 3, 1, 3);
          add('spruce_leaves', x, h, y, bx - 0.5, 5, bz - 0.5, 2, 1, 2);
          add('spruce_leaves', x, h, y, bx, th, bz, 1, 1, 1);
        } else {
          // half-scale oak / birch: 1-block trunk, 3x3 canopy with a plus on top
          const th = (kind === 1 ? 4 : 3) + (hs % 2);
          const leaf = kind === 1 ? 'birch_leaves' : 'leaves';
          add(kind === 1 ? 'birch_log' : 'log', x, h, y, bx, 0, bz, 1, th, 1);
          add(leaf, x, h, y, bx - 1, th - 1, bz - 1, 3, 2, 3);
          add(leaf, x, h, y, bx, th + 1, bz - 1, 1, 1, 3);
          add(leaf, x, h, y, bx - 1, th + 1, bz, 3, 1, 1);
        }
      } else if (t === R.SAND) {
        // a low mound of sand blocks
        for (let bz = 0; bz < 2; bz++) for (let bx = 0; bx < 2; bx++) if (((hs >> (bx + bz * 2)) & 3) !== 0) add(m.ground[i] === G.RED_SAND ? 'red_sand' : 'sand', x, h, y, bx, 0, bz);
        add(m.ground[i] === G.RED_SAND ? 'red_sand' : 'sand', x, h, y, 0.5, 0, 0.5);
      } else if (t === R.CHEST) {
        // a village chest (multi-face material, so it's its own mesh)
        const c = new THREE.Mesh(blockBoxGeo(1, 1, 1), blockMat('chest'));
        c.scale.setScalar(BLOCK * 0.9); c.position.set(x + 0.5, h + BLOCK * 0.45, y + 0.5);
        c.rotation.y = (hs % 4) * Math.PI / 2;
        c.castShadow = true;
        reg.res.add(c);
      } else if (t === R.BLAZE) {
        // a blaze spawner cage on a nether-brick plinth
        add('nether_bricks', x, h, y, 0, 0, 0, 2, 1, 2);
        add('spawner', x, h, y, 0.25, 1, 0.25, 1.5, 1.5, 1.5);
      } else if (ORE_KEY[t]) {
        const key = ORE_KEY[t];
        const base = t === R.STONE || t === R.IRON ? key : 'stone';
        // a 2x2x2-block boulder with the ore showing through, plus a loose block or two on top
        const ore = (bx, by, bz) => add((t === R.STONE || (bx + by + bz + hs) % 3 !== 0) ? key : base, x, h, y, bx, by, bz);
        for (let bz = 0; bz < 2; bz++) for (let bx = 0; bx < 2; bx++) {
          ore(bx, 0, bz);
          if (((hs >> (bx + bz * 2)) & 3) !== 0) ore(bx, 1, bz);
        }
        if (hs % 3 === 0) add(t === R.STONE ? 'cobble' : key, x, h, y, (hs >> 4) % 2, 2, (hs >> 6) % 2);
      }
    }
    for (const key in lists) {
      const geo = mergeGeos(lists[key]);
      lists[key].forEach(g => g.dispose());
      const mesh = new THREE.Mesh(geo, blockMat(key));
      mesh.castShadow = true; mesh.receiveShadow = true;
      reg.res.add(mesh);
    }
    for (const key in planes) {
      const mesh = new THREE.Mesh(mergeGeos(planes[key]), blockMat(key));
      mesh.receiveShadow = true;
      reg.res.add(mesh);
      planes[key].forEach(g => g.dispose());
    }
  }

  buildFeatures() {
    const F = this.map.features, m = this.map, N = this.N;
    // island decor
    const mush = bigMushroom();
    mush.position.set(F.island.x + 1.25, 1, F.island.y - 0.75);
    this.scene.add(mush);
    this.cows = [];
    for (let k = 0; k < 2; k++) {
      const c = cowModel();
      c.root.position.set(F.island.x + 0.5 - 1 + k * 1.5, 1, F.island.y + 0.5 + 1);
      c.home = { x: F.island.x + 0.5, y: F.island.y + 0.5 };
      c.phase = k * 3;
      this.scene.add(c.root);
      this.cows.push(c);
    }
    // villages: houses, a smithy, the well
    for (const v of F.villages || []) {
      for (const hs of v.houses) {
        const g = villageHouse(hs, v.style);
        g.position.set(hs.x, m.height[hs.y * N + hs.x], hs.y);
        this.scene.add(g);
      }
      const w = villageWell(v.style);
      w.position.set(v.well.x, m.height[v.well.y * N + v.well.x], v.well.y);
      this.scene.add(w);
    }
    // structures: fortress fences, bastion walls, end pillars, portals
    const lists = {};
    const add = (key, x, y, z, bx, by, bz, sx = 1, sy = 1, sz = 1) => {
      const g = blockBoxGeo(sx, sy, sz);
      g.translate(bx + sx / 2, by + sy / 2, bz + sz / 2); g.scale(BLOCK, BLOCK, BLOCK); g.translate(x, y, z);
      (lists[key] ||= []).push(g);
    };
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
      const b = m.block[y * N + x], h = m.height[y * N + x];
      if (b === 7) { add('nether_bricks', x, h, y, 0.5, 0, 0.5, 1, 3, 1); add('nether_bricks', x, h, y, 0, 3, 0, 2, 1, 2); }
      else if (b === 8) { add('blackstone', x, h, y, 0, 0, 0, 2, 4, 2); if ((x + y) % 3 === 0) add('gold_block', x, h, y, 0.5, 4, 0.5, 1, 1, 1); }
      else if (b === 5) {
        // End exit portal: bedrock rim, black portal pool, central pillar
        const cx = F.endExit.x, cy = F.endExit.y;
        if (x === cx && y === cy) { add('bedrock', x, h, y, 0, 0, 0, 2, 1, 2); add('bedrock', x, h, y, 0.5, 1, 0.5, 1, 3, 1); }
        else add('bedrock', x, h, y, 0, 0, 0, 2, 0.6, 2);
      } else if (b === 6) {
        // stronghold portal room floor with the end portal frame ring (3x3 tiles = 6x6 blocks)
        const ox = x - (F.stronghold.x - 1), oy = y - (F.stronghold.y - 1);
        add('stonebrick', x, h, y, 0, 0, 0, 2, 0.5, 2);
        for (let bz = 0; bz < 2; bz++) for (let bx = 0; bx < 2; bx++) {
          const gx = ox * 2 + bx, gy = oy * 2 + bz;
          const ring = (gx === 0 || gx === 5 || gy === 0 || gy === 5) && !((gx === 0 || gx === 5) && (gy === 0 || gy === 5));
          if (ring) add('portal_frame', x, h, y, bx, 0.5, bz, 1, 0.8, 1);
        }
      }
    }
    for (const pl of F.pillars || []) add('obsidian', pl.x, m.height[pl.y * N + pl.x], pl.y, 0, 0, 0, 2, pl.h * 2, 2);
    for (const key in lists) {
      const geo = mergeGeos(lists[key]); lists[key].forEach(g => g.dispose());
      const mesh = new THREE.Mesh(geo, blockMat(key)); mesh.castShadow = true; mesh.receiveShadow = true;
      this.scene.add(mesh);
    }
    // end crystals on the pillars
    this.crystals = [];
    for (const pl of F.pillars || []) {
      const c = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.5, 0.5), new THREE.MeshBasicMaterial({ color: '#ff9af0', transparent: true, opacity: 0.85 }));
      c.position.set(pl.x + 0.5, m.height[pl.y * N + pl.x] + pl.h + 0.6, pl.y + 0.5);
      this.scene.add(c); this.crystals.push(c);
    }
    // portal surfaces: exit portal (always open) and the stronghold (open once lit)
    const pmat = () => { const t = tex('end_portal').clone(); t.needsUpdate = true; return new THREE.MeshBasicMaterial({ map: t }); };
    const exitP = new THREE.Mesh(new THREE.PlaneGeometry(2.6, 2.6), pmat());
    exitP.rotation.x = -Math.PI / 2;
    exitP.position.set(F.endExit.x + 0.5, m.height[F.endExit.y * N + F.endExit.x] + 0.32, F.endExit.y + 0.5);
    this.scene.add(exitP);
    this.strongholdPortal = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), pmat());
    this.strongholdPortal.rotation.x = -Math.PI / 2;
    this.strongholdPortal.position.set(F.stronghold.x + 0.5, m.height[F.stronghold.y * N + F.stronghold.x] + 0.6, F.stronghold.y + 0.5);
    this.strongholdPortal.visible = false;
    this.scene.add(this.strongholdPortal);
    // eyes of ender in the frame (shown once lit)
    this.eyes = new THREE.Group();
    for (let k = 0; k < 12; k++) {
      const side = Math.floor(k / 3), j = k % 3;
      const a = [[-1.1, -0.5 + j * 0.5], [1.1, -0.5 + j * 0.5], [-0.5 + j * 0.5, -1.1], [-0.5 + j * 0.5, 1.1]][side];
      const e = new THREE.Mesh(BOX, new THREE.MeshBasicMaterial({ color: '#2fae7a' }));
      e.scale.set(0.18, 0.1, 0.18); e.position.set(F.stronghold.x + 0.5 + a[0], m.height[F.stronghold.y * N + F.stronghold.x] + 0.95, F.stronghold.y + 0.5 + a[1]);
      this.eyes.add(e);
    }
    this.eyes.visible = false;
    this.scene.add(this.eyes);
    // objectives
    this.obj = {
      egg: { g: eggModel() }, disc: { g: discModel() }, sheep: { m: sheepModel() }, star: { g: starModel() },
    };
    this.obj.sheep.g = this.obj.sheep.m.root;
    for (const k of CARRY_KEYS) {
      const o = this.obj[k];
      o.x = F[k].x + 0.5; o.y = F[k].y + 0.5;
      this.scene.add(o.g);
      o.ring = this.makeRing(0.45, 0.55, '#ffffff');
      this.scene.add(o.ring);
    }
    // capture ring (island)
    this.capRings = {};
    for (const k of POINT_KEYS) {
      const r = OBJECTIVES[k].radius;
      const p = F[k];
      const base = this.makeRing(r - 0.12, r, '#ffffff', 0.35);
      base.position.set(p.x + 0.5, this.heightAt(p.x, p.y) + 0.03, p.y + 0.5);
      this.scene.add(base);
      this.capRings[k] = { base, arc: null, last: -1, lastColor: '', pos: base.position.clone(), r };
    }
    this.dim = 'over';
  }

  blueprintOf(e) {
    this._blueMat ||= new THREE.MeshBasicMaterial({ color: 0x3d8bff, transparent: true, opacity: 0.3, depthWrite: false });
    this._blueEdge ||= new THREE.LineBasicMaterial({ color: 0x8fc4ff, transparent: true, opacity: 0.7 });
    const g = e.root.clone(true);
    g.visible = true;
    const meshes = [];
    g.traverse(o => { if (o.isMesh || o.isInstancedMesh) meshes.push(o); else if (o.isSprite || o.isLine || o.isPoints) o.visible = false; });
    for (const o of meshes) {
      o.material = this._blueMat; o.castShadow = false; o.receiveShadow = false;
      // outline each part so the blueprint reads as a schematic
      if (o.geometry && !o.isInstancedMesh && o.geometry.attributes.position.count < 20000) {
        const edges = new THREE.LineSegments(new THREE.EdgesGeometry(o.geometry, 30), this._blueEdge);
        o.add(edges);
      }
    }
    return g;
  }

  // a see-through copy of a finished roof (shown while the mouse is over it)
  fadedOf(e) {
    this._fadeMat ||= new THREE.MeshLambertMaterial({ color: 0xb08850, transparent: true, opacity: 0.18, depthWrite: false });
    const g = e.root.clone(true);
    g.visible = true;
    g.traverse(o => { if (o.isMesh || o.isInstancedMesh) { o.material = this._fadeMat; o.castShadow = false; } else if (o.isSprite) o.visible = false; });
    return g;
  }
  // the finished roof under the mouse, if any (its see-through copy counts too, so it doesn't flicker)
  roofUnder(mx, my) {
    const rect = this.canvas.getBoundingClientRect();
    const ndc = new THREE.Vector2(((mx - rect.left) / rect.width) * 2 - 1, -((my - rect.top) / rect.height) * 2 + 1);
    this.raycaster.setFromCamera(ndc, this.camera);
    const groups = [];
    for (const b of this.buildings.values()) if (BUILDINGS[b.type].roof && b.d[7] >= 1) groups.push(b.fade?.parent ? b.fade : b.root);
    if (!groups.length) return 0;
    for (const h of this.raycaster.intersectObjects(groups, true)) {
      let o = h.object;
      while (o && o.userData.bid === undefined) o = o.parent;
      if (o) return o.userData.bid;
    }
    return 0;
  }

  // a little cluster of flame blocks (unit-sized; scaled per mob)
  makeFlame() {
    const g = new THREE.Group();
    this._flameMats ||= ['#ff5a1a', '#ff9a1a', '#ffcc33'].map(c => new THREE.MeshBasicMaterial({ color: c }));
    const spots = [[0.32, 0, 0.1, 0.5], [-0.3, 0.1, 0.12, 0.45], [0, 0.05, 0.33, 0.55], [0.05, 0.1, -0.32, 0.5], [0.22, 0.4, 0.22, 0.35], [-0.2, 0.45, -0.2, 0.35], [0, 0.75, 0, 0.3]];
    spots.forEach(([x, y, z, h], i) => {
      const f = new THREE.Mesh(BOX, this._flameMats[i % 3]);
      f.scale.set(0.16, h, 0.16); f.position.set(x, y + h / 2, z);
      f.userData = { h, y };
      g.add(f);
    });
    g.traverse(o => o.layers.set(3));
    this.markBatched(g);
    return g;
  }

  // ---- mob batching. A mob is a dozen boxes; drawn one by one, a few hundred mobs meant thousands of
  // draw calls per pass. Each mob keeps its model as an invisible skeleton (animated as before), and every
  // frame each visible part's world matrix is copied into one InstancedMesh per geometry + material + layer,
  // so a whole army draws in a few dozen calls.
  get skel() { return this._skel ||= new THREE.Group(); }   // mob skeletons: posed every frame, never rendered themselves
  markBatched(root) {
    root.traverse(o => {
      if (!o.isMesh || (!Array.isArray(o.material) && o.material.transparent)) return;   // (see-through parts stay as they are)
      o.userData.inst = true; o.userData.cs = o.castShadow; o.userData.lay = o.layers.mask;
      o.castShadow = false; o.layers.set(6);   // (layer 6 is never drawn)
    });
  }
  sharedRing(r0, r1, color, opacity) {
    const key = [r0, r1, color, opacity].join('|');
    this._rings ||= new Map();
    if (!this._rings.has(key)) this._rings.set(key, this.makeRing(r0, r1, color, opacity));
    const proto = this._rings.get(key);
    const m = new THREE.Mesh(proto.geometry, proto.material);
    m.renderOrder = proto.renderOrder; m.userData.inst = true; m.userData.lay = m.layers.mask; m.layers.set(6);
    return m;
  }
  batchUnits() {
    const B = this.batches ||= new Map();
    for (const b of B.values()) b.n = 0;
    this.skel.updateMatrixWorld();
    const add = o => {
      const u = o.userData;
      if (u.bm !== o.material) { u.bm = o.material; u.bk = o.geometry.uuid + (Array.isArray(o.material) ? o.material.map(m => m.uuid).join() : o.material.uuid) + '|' + u.lay; }
      let b = B.get(u.bk);
      if (!b || b.n >= b.cap) b = this.growBatch(u.bk, o, b);
      b.mesh.setMatrixAt(b.n++, o.matrixWorld);
    };
    for (const e of this.units.values()) {
      if (!e.m.root.visible) continue;
      e.m.root.traverseVisible(o => { if (o.userData.inst) add(o); });
      if (e.ring.visible) add(e.ring);
      if (e.sel.visible) add(e.sel);
      if (e.flame?.parent && e.flame.visible) e.flame.traverseVisible(o => { if (o.userData.inst) add(o); });
    }
    for (const b of B.values()) { b.mesh.count = b.n; b.mesh.visible = b.n > 0; if (b.n) b.mesh.instanceMatrix.needsUpdate = true; }
    // hp bars: camera-facing quads, all in two instanced meshes (background, coloured bar)
    if (!this.hpBars) {
      const mk = (order, cap) => { const m = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ depthTest: false }), cap); m.renderOrder = order; m.layers.set(3); m.frustumCulled = false; m.matrixAutoUpdate = false; this.scene.add(m); return m; };
      this.hpBars = { cap: 512, mk };
      this.hpBars.bg = mk(10, 512); this.hpBars.fg = mk(11, 512);
      this.hpBars.bg.setColorAt(0, new THREE.Color(0x111111));
    }
    const H = this.hpBars, q = this.camera.quaternion, M = this._hpM ||= new THREE.Matrix4(), S = this._hpS ||= new THREE.Vector3(), P = this._hpP ||= new THREE.Vector3(), Rt = this._hpR ||= new THREE.Vector3();
    Rt.set(1, 0, 0).applyQuaternion(q);
    let n = 0;
    for (const e of this.units.values()) if (e.hpBg.visible) n++;
    if (n > H.cap) {
      H.cap = n * 2;
      for (const k of ['bg', 'fg']) { this.scene.remove(H[k]); H[k].dispose(); H[k] = H.mk(k === 'bg' ? 10 : 11, H.cap); }
    }
    let i = 0;
    for (const e of this.units.values()) {
      if (!e.hpBg.visible) continue;
      S.set(e.hpBg.scale.x, e.hpBg.scale.y, 1);
      H.bg.setMatrixAt(i, M.compose(e.hpBg.position, q, S));
      H.bg.setColorAt(i, H.dark ||= new THREE.Color(0x111111));
      const w = e.hpFg.scale.x;
      P.copy(e.hpFg.position).addScaledVector(Rt, w / 2);   // (the bar grows from its left end)
      S.set(Math.max(1e-4, w), e.hpFg.scale.y, 1);
      H.fg.setMatrixAt(i, M.compose(P, q, S));
      H.fg.setColorAt(i, e.hpFg.material.color);
      i++;
    }
    for (const k of ['bg', 'fg']) { const m = H[k]; m.count = i; m.visible = i > 0; if (i) { m.instanceMatrix.needsUpdate = true; m.instanceColor.needsUpdate = true; } }
  }
  growBatch(key, o, old) {
    const cap = old ? old.cap * 2 : 64;
    const mesh = new THREE.InstancedMesh(o.geometry, o.material, cap);
    mesh.layers.mask = o.userData.lay;
    mesh.castShadow = !!o.userData.cs; mesh.renderOrder = o.renderOrder;
    mesh.frustumCulled = false; mesh.matrixAutoUpdate = false;
    const b = { mesh, cap, n: 0 };
    if (old) { mesh.instanceMatrix.array.set(old.mesh.instanceMatrix.array); b.n = old.n; this.scene.remove(old.mesh); old.mesh.dispose(); }
    this.scene.add(mesh);
    this.batches.set(key, b);
    return b;
  }

  makeRing(r0, r1, color, opacity = 0.9, theta = Math.PI * 2) {
    const geo = new THREE.RingGeometry(r0, r1, 40, 1, 0, theta);
    geo.rotateX(-Math.PI / 2);
    const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color, transparent: true, opacity, depthWrite: false, side: THREE.DoubleSide }));
    m.renderOrder = 3;
    return m;
  }

  // -------------------------------------------------------------------------
  // Particles
  // -------------------------------------------------------------------------
  initParticles() {
    this.maxParticles = 2000;
    this.particles = [];
    const m = new THREE.MeshBasicMaterial({ color: 0xffffff });
    this.pmesh = new THREE.InstancedMesh(BOX, m, this.maxParticles);
    this.pmesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.pmesh.setColorAt(0, new THREE.Color());
    this.pmesh.count = 0;
    this.pmesh.frustumCulled = false;
    this.pmesh.layers.set(3);
    this.scene.add(this.pmesh);
    this._c = new THREE.Color();
    this._m = new THREE.Matrix4();
  }
  emit(x, y, z, n, opts = {}) {
    const { color = '#ffffff', speed = 2, up = 2, life = 0.8, size = 0.1, grav = -6, spread = 0.2, colors = null } = opts;
    for (let i = 0; i < n && this.particles.length < this.maxParticles; i++) {
      const a = Math.random() * Math.PI * 2, s = Math.random() * speed;
      this.particles.push({
        x: x + (Math.random() - 0.5) * spread, y: y + (Math.random() - 0.5) * spread, z: z + (Math.random() - 0.5) * spread,
        vx: Math.cos(a) * s, vy: Math.random() * up, vz: Math.sin(a) * s,
        life: life * (0.6 + Math.random() * 0.6), max: life, size: size * (0.6 + Math.random() * 0.8), grav,
        color: colors ? colors[(Math.random() * colors.length) | 0] : color,
      });
    }
  }
  updateParticles(dt) {
    const P = this.particles;
    let n = 0;
    for (let i = P.length - 1; i >= 0; i--) {
      const p = P[i];
      p.life -= dt;
      if (p.life <= 0) { P[i] = P[P.length - 1]; P.pop(); continue; }
      p.vy += p.grav * dt;
      p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
      const fl = this.heightAt(Math.floor(p.x), Math.floor(p.z));
      if (p.y < fl) { p.y = fl; p.vy *= -0.3; p.vx *= 0.7; p.vz *= 0.7; }
    }
    for (const p of P) {
      const s = p.size * Math.min(1, p.life / p.max * 2);
      this._m.makeScale(s, s, s);
      this._m.setPosition(p.x, p.y, p.z);
      this.pmesh.setMatrixAt(n, this._m);
      this.pmesh.setColorAt(n, this._c.set(p.color));
      n++;
    }
    this.pmesh.count = n;
    this.pmesh.instanceMatrix.needsUpdate = true;
    if (this.pmesh.instanceColor) this.pmesh.instanceColor.needsUpdate = true;
  }

  initRain() {
    const n = 900;
    const pos = new Float32Array(n * 6);
    this.rainDrops = [];
    for (let i = 0; i < n; i++) this.rainDrops.push({ x: (Math.random() - 0.5) * 60, y: Math.random() * 20, z: (Math.random() - 0.5) * 60 });
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    this.rainMesh = new THREE.LineSegments(geo, new THREE.LineBasicMaterial({ color: 0x9ab4ff, transparent: true, opacity: 0.55 }));
    this.rainMesh.frustumCulled = false;
    this.rainMesh.visible = false;
    this.rainMesh.layers.set(3);
    this.scene.add(this.rainMesh);
  }
  updateRain(dt) {
    this.rainMesh.visible = this.rain && this.dim === 'over';
    if (!this.rainMesh.visible) return;
    const pos = this.rainMesh.geometry.attributes.position.array;
    const cx = this.camTarget.x, cz = this.camTarget.z;
    this.rainDrops.forEach((d, i) => {
      d.y -= dt * 22;
      if (d.y < 0) { d.y = 18 + Math.random() * 4; d.x = (Math.random() - 0.5) * 60; d.z = (Math.random() - 0.5) * 60; }
      pos.set([cx + d.x, d.y, cz + d.z, cx + d.x + 0.1, d.y + 0.6, cz + d.z], i * 6);
    });
    this.rainMesh.geometry.attributes.position.needsUpdate = true;
  }

  // -------------------------------------------------------------------------
  // Camera
  // -------------------------------------------------------------------------
  resize() {
    const w = this.container.clientWidth, h = this.container.clientHeight;
    this.renderer.setSize(w, h);
    this.aspect = w / h;
    this.updateCamera();
  }
  updateCamera() {
    const cam = this.camera;
    const hs = this.viewSize;
    cam.left = -hs * this.aspect; cam.right = hs * this.aspect; cam.top = hs; cam.bottom = -hs;
    cam.updateProjectionMatrix();
    const elev = Math.atan(1 / Math.SQRT2) * 1.1;
    const d = 80;
    const t = this.camTarget;
    let sx = 0, sy = 0;
    if (this.shake > 0) { sx = (Math.random() - 0.5) * this.shake; sy = (Math.random() - 0.5) * this.shake; }
    cam.position.set(t.x + Math.cos(elev) * Math.sin(this.camRot) * d + sx, t.y + Math.sin(elev) * d + sy, t.z + Math.cos(elev) * Math.cos(this.camRot) * d);
    cam.lookAt(t.x + sx, t.y + sy, t.z);
  }
  pan(dxScreen, dyScreen) {
    // move target in the camera's ground-projected axes
    const k = this.viewSize * 2 / this.container.clientHeight;
    const right = new THREE.Vector3(Math.cos(this.camRot), 0, -Math.sin(this.camRot));
    const fwd = new THREE.Vector3(-Math.sin(this.camRot), 0, -Math.cos(this.camRot));
    const elevK = 1 / Math.sin(Math.atan(1 / Math.SQRT2) * 1.1);
    this.camTarget.addScaledVector(right, -dxScreen * k);
    this.camTarget.addScaledVector(fwd, dyScreen * k * elevK);
    this.clampCam();
  }
  panWorld(dx, dz) { this.camTarget.x += dx; this.camTarget.z += dz; this.clampCam(); }
  panDir(rx, fy, amount) {
    const right = new THREE.Vector3(Math.cos(this.camRot), 0, -Math.sin(this.camRot));
    const fwd = new THREE.Vector3(-Math.sin(this.camRot), 0, -Math.cos(this.camRot));
    this.camTarget.addScaledVector(right, rx * amount);
    this.camTarget.addScaledVector(fwd, fy * amount);
    this.clampCam();
  }
  // the camera roams over all three boards (they sit side by side in one world): it may stray up to
  // EDGE tiles off a board, which bridges the gaps between them, and the view takes on the dimension
  // of the board under it (sky, light, minimap)
  clampCam() {
    const EDGE = 12, t = this.camTarget;
    let best = null, bd = Infinity;
    for (const D of Object.values(DIMS)) {
      const x = Math.max(D.x0 - EDGE, Math.min(D.x0 + D.w + EDGE, t.x)), z = Math.max(D.y0 - EDGE, Math.min(D.y0 + D.h + EDGE, t.z));
      const d = (x - t.x) ** 2 + (z - t.z) ** 2;
      if (d < bd) { bd = d; best = { x, z }; }
    }
    t.x = best.x; t.z = best.z;
    let dim = this.dim || 'over', dd = Infinity;
    for (const [k, D] of Object.entries(DIMS)) {
      const dx = Math.max(D.x0 - t.x, 0, t.x - D.x0 - D.w), dz = Math.max(D.y0 - t.z, 0, t.z - D.y0 - D.h);
      const d = dx * dx + dz * dz;
      if (d < dd) { dd = d; dim = k; }
    }
    if (dim !== this.dim) { this.dim = dim; this.onDimChange?.(dim); }
  }
  // jumping the camera somewhere also switches dimension
  lookAt(x, y) { this.camTarget.x = x; this.camTarget.z = y; this.clampCam(); }
  viewDim(d) { const D = DIMS[d]; this.lookAt(D.x0 + D.w / 2, D.y0 + D.h / 2); }
  zoom(delta) { this.viewSize = Math.max(5, Math.min(48, this.viewSize * (delta > 0 ? 1.1 : 0.9))); this.updateCamera(); }
  rotate(dir) { this.camRotTarget += dir * Math.PI / 2; }

  // screen pixel -> tile-space float coords via heightfield ray march
  pick(mx, my) {
    const rect = this.canvas.getBoundingClientRect();
    const ndc = new THREE.Vector2(((mx - rect.left) / rect.width) * 2 - 1, -((my - rect.top) / rect.height) * 2 + 1);
    this.raycaster.setFromCamera(ndc, this.camera);
    const o = this.raycaster.ray.origin, d = this.raycaster.ray.direction;
    let t = (5 - o.y) / d.y;
    for (let i = 0; i < 2000; i++, t += 0.04) {
      const x = o.x + d.x * t, y = o.y + d.y * t, z = o.z + d.z * t;
      const h = this.heightAt(Math.floor(x), Math.floor(z));
      if (y <= h) return { x, y: z };
      if (y < -1) break;
    }
    const tp = (WATER_Y - o.y) / d.y;
    return { x: o.x + d.x * tp, y: o.z + d.z * tp };
  }
  // The tree under the cursor, leaves included: march the ray down from above the
  // treetops and return the first tree whose trunk-and-canopy box it passes through.
  pickTree(mx, my) {
    const rect = this.canvas.getBoundingClientRect();
    const ndc = new THREE.Vector2(((mx - rect.left) / rect.width) * 2 - 1, -((my - rect.top) / rect.height) * 2 + 1);
    this.raycaster.setFromCamera(ndc, this.camera);
    const o = this.raycaster.ray.origin, d = this.raycaster.ray.direction;
    const N = this.N, m = this.map;
    for (let t = (9 - o.y) / d.y, i = 0; i < 1200; i++, t += 0.03) {
      const x = o.x + d.x * t, y = o.y + d.y * t, z = o.z + d.z * t;
      const gx = Math.floor(x), gz = Math.floor(z);
      if (y < this.heightAt(gx, gz) - 0.05) return null;      // hit the ground first
      for (let ty = gz - 1; ty <= gz + 1; ty++) for (let tx = gx - 1; tx <= gx + 1; tx++) {
        if (tx < 0 || ty < 0 || tx >= N || ty >= N || m.res[ty * N + tx] !== R.TREE) continue;
        const h = this.heightAt(tx, ty);
        if (Math.abs(x - (tx + 0.5)) < 0.8 && Math.abs(z - (ty + 0.5)) < 0.8 && y >= h && y <= h + 3.7) return { x: tx, y: ty };
      }
    }
    return null;
  }
  pickBuilding(mx, my) {
    const rect = this.canvas.getBoundingClientRect();
    const ndc = new THREE.Vector2(((mx - rect.left) / rect.width) * 2 - 1, -((my - rect.top) / rect.height) * 2 + 1);
    this.raycaster.setFromCamera(ndc, this.camera);
    // finished models, and the blueprints / half-built blocks of sites under construction
    const groups = [];
    for (const b of this.buildings.values()) {
      if (b.root.visible) groups.push(b.root);
      if (b.blue?.parent) groups.push(b.blue);
      if (b.fade?.parent) groups.push(b.fade);
    }
    const hits = this.raycaster.intersectObjects(groups, true);
    for (const h of hits) {
      let o = h.object;
      while (o && o.userData.bid === undefined) o = o.parent;
      if (o) return o.userData.bid;
    }
    return null;
  }
  toScreen(x, y, h) {
    const v = new THREE.Vector3(x, h, y).project(this.camera);
    const rect = this.canvas.getBoundingClientRect();
    return { x: rect.left + (v.x + 1) / 2 * rect.width, y: rect.top + (1 - v.y) / 2 * rect.height };
  }

  // -------------------------------------------------------------------------
  // Snapshot sync
  // -------------------------------------------------------------------------
  applyMapChanges(mc) {
    this.groundDirty ||= new Set();
    for (const [i, r, g] of mc) {
      this.map.res[i] = r;
      const x = i % this.N, y = (i / this.N) | 0;
      const key = Math.floor(y / this.RS) * this.RN + Math.floor(x / this.RS);
      // the ground itself changed (tilled into farmland, lava cooled to stone): the terrain needs redrawing too
      // (compared with what was drawn: offline, the sim and the renderer share one map)
      this.drawnGround ||= new Uint8Array(this.map.ground);
      if (g !== undefined) { this.map.ground[i] = g; if (this.drawnGround[i] !== g) { this.drawnGround[i] = g; this.groundDirty.add(key); } }
      this.dirtyRegions.add(key);
    }
  }

  syncUnits(list, visible) {
    const seen = new Set();
    for (const d of list) {
      const [id, type, owner, x, y] = d;
      seen.add(id);
      let e = this.units.get(id);
      // research changes the look: husks, charged creepers, chicken jockeys
      const fl = d[7];
      const mk = (type === 'zombie' && (fl & 2048)) ? 'husk' : (type === 'creeper' && (fl & 4096)) ? 'charged' : type;
      const jockey = !!(fl & 1024);
      if (e && (e.mk !== mk || e.jockey !== jockey)) { this.dropUnit(e); e = null; }
      if (!e) {
        const m = unitModel(mk);
        if (jockey) { const ch = chickenModel(); m.root.add(ch); m.body.position.y += 0.3; m.height += 0.3; }
        const lay = owner === this.myId ? 1 : 2;
        m.root.traverse(o => o.layers.set(lay));
        this.markBatched(m.root);
        const color = this.players[owner].color;
        const ring = this.sharedRing(UNITS[type].big ? 0.55 : 0.28, UNITS[type].big ? 0.68 : 0.36, color, 0.85);
        const sel = this.sharedRing(UNITS[type].big ? 0.7 : 0.4, UNITS[type].big ? 0.8 : 0.48, '#ffffff', 0.95);
        sel.visible = false;
        const hpBg = new THREE.Sprite(new THREE.SpriteMaterial({ color: 0x111111, depthTest: false }));
        const hpFg = new THREE.Sprite(new THREE.SpriteMaterial({ color: 0x44dd44, depthTest: false }));
        hpBg.renderOrder = 10; hpFg.renderOrder = 11;
        hpFg.center.set(0, 0.5);
        hpBg.layers.set(3); hpFg.layers.set(3);
        this.skel.add(m.root, ring, sel);   // (skeletons only: batchUnits draws them, and the hp bars, all at once)
        e = { id, type, owner, mk, jockey, lay, m, ring, sel, hpBg, hpFg, x, y, tx: x, ty: y, face: d[9], phase: Math.random() * 6, dy: this.groundY(x, y), flash: 0 };
        this.units.set(id, e);
      }
      e.d = d;
      e.tx = x; e.ty = y;
      if (Math.hypot(e.x - x, e.y - y) > 3) {
        e.x = x; e.y = y;
      }
      e.vis = visible(d);
    }
    for (const [id, e] of this.units) {
      if (!seen.has(id)) { this.dropUnit(e); this.selected.delete(id); }
    }
  }

  dropUnit(e) {
    this.skel.remove(e.m.root, e.ring, e.sel);
    if (e.boat) this.scene.remove(e.boat);
    if (e.flame) this.skel.remove(e.flame);
    this.units.delete(e.id);
  }

  // village cats: just wander (the sim moves them)
  // what creeper blasts left lying on the ground: a little heap of item blocks, bigger the more there is
  syncPiles(list) {
    this.piles ||= new Map();
    const seen = new Set();
    for (const [id, x, y, item, n] of list) {
      seen.add(id);
      let e = this.piles.get(id);
      if (!e || e.item !== item) {
        if (e) this.scene.remove(e.g);
        const g = new THREE.Group(), mat = blockMat(CARRY_MAT[item] || 'cobble');
        for (const [ox, oy, oz] of [[0, 0, 0], [0.22, 0, 0.12], [-0.15, 0, 0.2], [0.05, 0.2, 0.08], [-0.2, 0, -0.15]]) {
          const c = new THREE.Mesh(BOX, mat); c.scale.setScalar(0.22); c.position.set(ox, oy + 0.11, oz); c.castShadow = true; g.add(c);
        }
        this.scene.add(g);
        e = { g, item };
        this.piles.set(id, e);
      }
      e.g.position.set(x, this.groundY(x, y), y);
      e.g.children.forEach((c, k) => { c.visible = k < Math.min(5, 1 + Math.ceil(n / 4)); });
    }
    for (const [id, e] of this.piles) if (!seen.has(id)) { this.scene.remove(e.g); this.piles.delete(id); }
  }

  // village Iron Golems (neutral: they fight anyone in their village)
  syncGolems(list) {
    this.golems ||= new Map();
    const seen = new Set();
    for (const [id, x, y, face, hp, maxHp, atk, moving] of list) {
      seen.add(id);
      let g = this.golems.get(id);
      if (!g) {
        g = golemModel();
        const bg = new THREE.Mesh(new THREE.PlaneGeometry(1, 0.12), new THREE.MeshBasicMaterial({ color: '#222', depthTest: false }));
        const fg = new THREE.Mesh(new THREE.PlaneGeometry(1, 0.12), new THREE.MeshBasicMaterial({ color: '#e0e0e0', depthTest: false }));
        bg.renderOrder = 998; fg.renderOrder = 999;
        g.bar = new THREE.Group(); g.bar.add(bg, fg); g.fg = fg; g.bar.visible = false;
        this.scene.add(g.root, g.bar);
        g.x = x; g.y = y; g.id = id;
        this.golems.set(id, g);
      }
      g.tx = x; g.ty = y; g.face = face; g.atk = atk; g.moving = moving; g.hp = hp; g.maxHp = maxHp;
      if (Math.hypot(g.x - x, g.y - y) > 3) { g.x = x; g.y = y; }
    }
    for (const [id, g] of this.golems) if (!seen.has(id)) { this.scene.remove(g.root, g.bar); this.golems.delete(id); }
  }

  syncCats(list) {
    this.cats ||= [];
    while (this.cats.length < list.length) { const c = catModel(); this.scene.add(c.root); this.cats.push(c); }
    this.cats.forEach((c, i) => {
      const d = list[i];
      c.root.visible = !!d;
      if (!d) return;
      const gy = this.groundY(d[0], d[1]);
      c.tx = d[0]; c.ty = d[1]; c.moving = d[3]; c.id = d[5];
      const own = d[4] >= 0 && this.players[d[4]];
      c.collar.visible = !!own;
      if (own) c.collar.material.color.set(own.color);
      if (c.x === undefined || Math.hypot(c.x - d[0], c.y - d[1]) > 3) { c.x = d[0]; c.y = d[1]; }
      c.gy = gy; c.face = d[2];
    });
  }

  syncBuildings(list) {
    const seen = new Set();
    for (const d of list) {
      const [id, type, owner, x, y, hp, maxHp, prog] = d;
      seen.add(id);
      let e = this.buildings.get(id);
      if (!e) {
        const def = BUILDINGS[type];
        let root, beacon = null;
        if (def.beacon) { beacon = beaconModel(); root = beacon.group; root.position.x += 1.5; root.position.z += 1.5; const wrap = new THREE.Group(); wrap.add(root); root = wrap; }
        const W = d[20] || def.size, H = d[21] || def.size, S = Math.max(W, H);
        if (!def.beacon) root = buildingModel(type, this.players[owner].color, def.rect ? { w: W, h: H, mat: d[22] || null } : { mat: d[22] || null });
        root.userData.bid = id;
        let h = 0;
        for (let yy = y; yy < y + H; yy++) for (let xx = x; xx < x + W; xx++) h = Math.max(h, this.heightAt(xx, yy));
        root.position.set(x, h, y);
        const sel = this.makeRing(S * 0.72, S * 0.72 + 0.12, '#ffffff', 0.95);
        sel.position.set(x + W / 2, h + 0.04, y + H / 2);
        sel.visible = false;
        const foot = new THREE.Mesh(BOX, new THREE.MeshBasicMaterial({ color: this.players[owner].color, transparent: true, opacity: 0.25, depthWrite: false }));
        foot.scale.set(W + 0.1, 0.04, H + 0.1);
        if (def.roof) foot.visible = false;
        foot.position.set(x + W / 2, h + 0.02, y + H / 2);
        const hpBg = new THREE.Sprite(new THREE.SpriteMaterial({ color: 0x111111, depthTest: false }));
        const hpFg = new THREE.Sprite(new THREE.SpriteMaterial({ color: 0x44dd44, depthTest: false }));
        hpBg.renderOrder = 10; hpFg.renderOrder = 11; hpFg.center.set(0, 0.5);
        // scaffolding
        const scaffold = new THREE.Group();
        for (const [sx, sz] of [[0, 0], [W - 0.1, 0], [0, H - 0.1], [W - 0.1, H - 0.1]]) {
          const p = new THREE.Mesh(BOX, blockMat('planks')); p.scale.set(0.1, 1.6, 0.1); p.position.set(x + sx + 0.05, h + 0.8, y + sz + 0.05); scaffold.add(p);
        }
        this.scene.add(root, sel, foot, hpBg, hpFg, scaffold);
        e = { id, type, owner, root, sel, foot, hpBg, hpFg, scaffold, x, y, h, size: S, w: W, hh: H, spin: [], turret: null, beacon };
        root.traverse(o => { if (o.name === 'spin' || o.name === 'spin_x' || o.name === 'pulse' || o.name === 'portal') e.spin.push(o); if (o.name === 'turret') e.turret = o; });
        this.buildings.set(id, e);
      }
      e.d = d;
    }
    for (const [id, e] of this.buildings) {
      if (!seen.has(id)) {
        this.scene.remove(e.root, e.sel, e.foot, e.hpBg, e.hpFg, e.scaffold);
        if (e.fade) this.scene.remove(e.fade);
        if (e.staged) this.scene.remove(e.staged.group);
        if (e.blue) this.scene.remove(e.blue);
        this.buildings.delete(id);
        this.selected.delete(id);
      }
    }
  }

  applySnapshot(snap, visibleFn) {
    this.gameTime = snap.time;
    this.rain = !!snap.rain;
    if (snap.mc?.length) this.applyMapChanges(snap.mc);
    this.syncUnits(snap.u, visibleFn);
    if (snap.cats) this.syncCats(snap.cats);
    this.syncGolems(snap.golems || []);
    this.syncPiles(snap.piles || []);
    this.syncBuildings(snap.b);
    this.objState = snap.o;
    this.gates = snap.gates;
    for (const f of snap.fx || []) this.playFx(f);
  }

  playFx(f) {
    const k = f[0];
    const H = (x, y) => this.groundY(x, y);
    if (k === 'shot') {
      const [, kind, x0, y0, x1, y1] = f;
      const st = SHOT_STYLE[kind] || SHOT_STYLE.arrow;
      const mesh = new THREE.Mesh(BOX, cmat(st.color, kind === 'breath' || kind === 'bullet' ? { basic: true } : {}));
      mesh.scale.set(...st.size);
      this.scene.add(mesh);
      const d = Math.hypot(x1 - x0, y1 - y0);
      this.projectiles.push({ mesh, x0, y0, x1, y1, h0: H(x0, y0) + 0.7, h1: H(x1, y1) + 0.5, t: 0, dur: Math.max(0.12, d / st.speed), arc: st.arc * d * 0.25, trail: st.trail, kind });
    } else if (k === 'boom') {
      const [, x, y, r] = f;
      const h = H(x, y);
      this.emit(x, h + 0.4, y, 40 + r * 25, { colors: ['#ffffff', '#dddddd', '#aaaaaa', '#ffcc66', '#ff8833'], speed: r * 2.2, up: r * 2, life: 0.9, size: 0.22, grav: -3, spread: r * 0.6 });
      this.emit(x, h + 0.4, y, 20, { colors: ['#555', '#333', '#777'], speed: r * 1.2, up: 4, life: 1.6, size: 0.3, grav: -1, spread: r * 0.5 });
      const dd = Math.hypot(x - this.camTarget.x, y - this.camTarget.z);
      if (dd < this.viewSize * 1.5) this.shake = Math.min(0.8, this.shake + 0.2 * r);
      this.sound?.('boom', r);
    } else if (k === 'block') {
      // a shield stopping a hit: a spray of wood and iron sparks
      const [, x, y] = f;
      this.emit(x, H(x, y) + 0.4, y, 6, { colors: ['#c8c8d0', '#9c7a48', '#fff'], speed: 1.2, up: 1, life: 0.35, size: 0.06, grav: 1, spread: 0.2 });
    } else if (k === 'blink') {
      const [, x0, y0, x1, y1] = f;
      this.emit(x0, H(x0, y0) + 0.8, y0, 16, { colors: ['#c45cff', '#8a2be2', '#e8b0ff'], speed: 1, up: 1.5, life: 0.8, size: 0.08, grav: 0.5, spread: 0.6 });
      this.emit(x1, H(x1, y1) + 0.8, y1, 16, { colors: ['#c45cff', '#8a2be2', '#e8b0ff'], speed: 1, up: 1.5, life: 0.8, size: 0.08, grav: 0.5, spread: 0.6 });
      this.sound?.('blink');
    } else if (k === 'death') {
      const [, x, y] = f;
      this.emit(x, H(x, y) + 0.4, y, 14, { colors: ['#ffffff', '#e8e8e8', '#cfcfcf'], speed: 1.2, up: 1.6, life: 0.7, size: 0.12, grav: 1.5, spread: 0.5 });
    } else if (k === 'spawn') {
      const [, x, y] = f;
      this.emit(x, H(x, y) + 0.1, y, 8, { colors: ['#bbbbbb', '#dddddd'], speed: 0.8, up: 1, life: 0.5, size: 0.07, grav: 0, spread: 0.6 });
    } else if (k === 'infect') {
      const [, x, y] = f;
      this.emit(x, H(x, y) + 0.4, y, 18, { colors: ['#4f8a3a', '#7fd65a', '#2e5d1f'], speed: 1, up: 2.5, life: 0.9, size: 0.1, grav: -2, spread: 0.4 });
    } else if (k === 'heal') {
      const [, x, y] = f;
      this.emit(x, H(x, y) + 0.8, y, 3, { colors: ['#ff6ad5', '#ffa0e8'], speed: 0.2, up: 1, life: 0.8, size: 0.08, grav: 0.5 });
    } else if (k === 'totem') {
      const [, x, y] = f;
      this.emit(x, H(x, y) + 0.8, y, 40, { colors: ['#ffd84a', '#7fe05a', '#fff3a0', '#3fbf3f'], speed: 2, up: 3, life: 1.4, size: 0.1, grav: -1.5, spread: 0.6 });
    } else if (k === 'steam') {
      const [, x, y] = f;
      this.emit(x, H(x, y) + 0.3, y, 14, { colors: ['#ffffff', '#dde4ee', '#bfc8d4'], speed: 0.5, up: 2.2, life: 1.0, size: 0.14, grav: 1, spread: 0.4 });
    } else if (k === 'build') {
      const [, x, y] = f;
      this.emit(x, H(x, y) + 0.2, y, 20, { colors: ['#9b7653', '#866043', '#aaa'], speed: 1.5, up: 1.5, life: 0.7, size: 0.1, spread: 1 });
    }
  }

  // -------------------------------------------------------------------------
  // Per-frame update
  // -------------------------------------------------------------------------
  frame(dt) {
    this.time += dt;
    this.adaptQuality(dt);
    this.updateRegions();
    if (this.chunkLines) this.updateChunkOverlay();
    // smooth camera rotation
    this.camRot += (this.camRotTarget - this.camRot) * Math.min(1, dt * 8);
    this.shake = Math.max(0, this.shake - dt * 1.5);
    this.updateCamera();
    this.updateLighting();
    this.waterTex.offset.x = (this.time * 0.01) % 1;
    this.waterTex.offset.y = (this.time * 0.006) % 1;
    if (this.lavaTex) this.lavaTex.offset.y = (this.time * 0.02) % 1;

    const camQ = this.camera.quaternion;
    const k = 1 - Math.exp(-dt * 14);
    const hpScale = this.viewSize / 13;

    for (const e of this.units.values()) {
      const d = e.d;
      const def = UNITS[e.type];
      const flags = d[7];
      e.x += (e.tx - e.x) * k;
      e.y += (e.ty - e.y) * k;
      const gy = def.flying ? Math.max(this.groundY(e.x, e.y), WATER_Y) + 1.7 + Math.sin(this.time * 2 + e.phase) * 0.12 : this.groundY(e.x, e.y);
      e.dy += (gy - e.dy) * Math.min(1, dt * 12);
      const root = e.m.root;
      root.visible = e.vis;
      e.ring.visible = e.vis;
      root.position.set(e.x, e.dy, e.y);
      // facing
      const targetRot = -d[9];
      let diff = targetRot - root.rotation.y;
      diff = Math.atan2(Math.sin(diff), Math.cos(diff));
      root.rotation.y += diff * Math.min(1, dt * 10);
      // rowing a boat
      const onWater = this.map.ground[Math.floor(e.y) * this.N + Math.floor(e.x)] === G.WATER;
      if ((flags & 512) && onWater) {
        if (!e.boat) { e.boat = boatModel(); e.boat.traverse(o => o.layers.set(e.lay)); this.scene.add(e.boat); }
        e.boat.visible = root.visible;
        e.boat.position.set(e.x, WATER_Y - 0.12, e.y);
        e.boat.rotation.y = root.rotation.y;
        root.position.y = WATER_Y - 0.05;
      } else if (e.boat) e.boat.visible = false;
      // animation
      const moving = flags & 1, attacking = flags & 2;
      if (moving) e.phase += dt * def.speed * 5;
      const sw = moving ? Math.sin(e.phase) * 0.7 : 0;
      const m = e.m;
      if (m.legs.length === 2) { m.legs[0].rotation.z = sw; m.legs[1].rotation.z = -sw; }
      else if (m.legs.length === 4) { m.legs[0].rotation.z = sw; m.legs[3].rotation.z = sw; m.legs[1].rotation.z = -sw; m.legs[2].rotation.z = -sw; }
      if (m.arms.length === 2) {
        const base = m.armsForward ? Math.PI / 2 : 0;
        const atk = attacking ? Math.sin(this.time * 18) * 0.5 : 0;
        m.arms[0].rotation.z = base + (m.armsForward ? atk : -sw * 0.8 + atk);
        m.arms[1].rotation.z = base + (m.armsForward ? -atk : sw * 0.8 + atk);
      }
      if (m.segs) m.segs.forEach((s, i) => { s.position.z = Math.sin(this.time * 10 + i) * 0.03 * (moving ? 1 : 0.3); });
      if (m.wings) m.wings.forEach(w => { w.g.rotation.x = w.s * Math.sin(this.time * 6 + e.phase) * 0.6; });
      if (m.shulker) m.lid.position.y = (attacking ? 0.45 : 0.31) ;
      if (m.wheels) m.wheels.forEach(w => (w.rotation.z -= moving ? dt * 8 : 0));
      if (m.aura) { m.aura.rotation.y += dt * 2; m.aura.material.opacity = 0.2 + Math.sin(this.time * 9) * 0.1; }
      // fusing creeper: swell + flash
      if (flags & 4) {
        const s = 1 + (Math.sin(this.time * 30) * 0.5 + 0.5) * 0.18;
        m.body.scale.set(s, s, s);
        if (Math.random() < 0.2) this.emit(e.x, e.dy + m.height, e.y, 1, { color: '#ffffff', speed: 0.3, up: 1, life: 0.4, size: 0.08 });
      } else m.body.scale.set(1, 1, 1);
      // carried resource
      const carry = d[8];
      if (carry) { m.carry.visible = true; m.carry.material = blockMat(CARRY_MAT[carry] || 'cobble'); }
      else m.carry.visible = false;
      // environmental effects
      // burning: a flickering fire on the mob (always shown while it burns) plus sparks
      if (flags & 64) {
        if (!e.flame) e.flame = this.makeFlame();
        if (!e.flame.parent) this.skel.add(e.flame);
        e.flame.visible = e.vis;
        e.flame.position.set(e.x, e.dy, e.y);
        e.flame.scale.set(m.height * 1.25, m.height * 1.1, m.height * 1.25);
        e.flame.children.forEach((f, i) => { const t = this.time * 9 + i * 1.7 + e.phase; f.scale.y = f.userData.h * (0.7 + 0.4 * Math.abs(Math.sin(t))); f.position.y = f.userData.y + f.scale.y / 2; });
        if (Math.random() < dt * 10 && e.vis) this.emit(e.x, e.dy + m.height * 0.9, e.y, 1, { colors: ['#ff9a1a', '#ffcc33', '#ff5a1a'], speed: 0.25, up: 1.8, life: 0.5, size: 0.08, grav: 1 });
      } else if (e.flame && e.flame.parent) this.skel.remove(e.flame);
      if ((flags & 4096) && Math.random() < dt * 3 && e.vis) this.emit(e.x, e.dy + m.height * 0.6, e.y, 1, { colors: ['#8ad8ff', '#d8f4ff'], speed: 0.6, up: 0.4, life: 0.3, size: 0.05, grav: 0 });
      if ((flags & 128) && Math.random() < dt * 6 && e.vis) this.emit(e.x, e.dy + m.height * 0.7, e.y, 1, { colors: ['#c45cff', '#8a2be2'], speed: 0.3, up: 0.5, life: 0.6, size: 0.06, grav: -2 });
      if ((flags & 32) && Math.random() < dt * 4 && e.vis) this.emit(e.x, e.dy + 0.1, e.y, 1, { color: '#f2f2d0', speed: 0.1, up: 1, life: 0.6, size: 0.05, grav: 1 });
      // rings & hp
      const ringY = def.flying ? this.groundY(e.x, e.y) + 0.04 : e.dy + 0.04;
      e.ring.position.set(e.x, ringY, e.y);
      const isSel = this.selected.has(e.id);
      e.sel.visible = isSel && e.vis;
      e.sel.position.set(e.x, ringY + 0.01, e.y);
      const hp = d[5], maxHp = d[6];
      const showHp = e.vis && (isSel || hp < maxHp);
      e.hpBg.visible = e.hpFg.visible = showHp;
      if (showHp) {
        const w = (def.big ? 1.1 : 0.6) * hpScale;
        const top = e.dy + m.height + 0.25 * hpScale;
        e.hpBg.position.set(e.x, top, e.y);
        e.hpBg.scale.set(w + 0.05 * hpScale, 0.1 * hpScale, 1);
        const frac = Math.max(0, hp / maxHp);
        e.hpFg.scale.set(w * frac, 0.07 * hpScale, 1);
        // offset the left-anchored sprite so it starts at the bar's left edge in screen space
        const right = new THREE.Vector3(1, 0, 0).applyQuaternion(camQ);
        e.hpFg.position.set(e.x - right.x * w / 2, top, e.y - right.z * w / 2);
        e.hpFg.material.color.set(frac > 0.5 ? 0x44dd44 : frac > 0.25 ? 0xeecc22 : 0xee3322);
      }
    }

    for (const e of this.buildings.values()) {
      const d = e.d;
      const prog = d[7];
      const done = prog >= 1 && !d[17];
      // under construction (or being taken apart): show exactly the blocks in place
      if (!done) {
        if (!e.staged) {
          e.staged = buildingStaged(e.type, this.players[e.owner].color, BUILDINGS[e.type].rect ? { w: e.w, h: e.hh, mat: d[22] || null } : { mat: d[22] || null });
          e.staged.group.position.copy(e.root.position);
          e.staged.group.traverse(o => { o.userData.bid = e.id; });
          this.scene.add(e.staged.group);
        }
        const k = Math.round(prog * e.staged.total);
        if (k !== e.shown) { e.staged.show(k); e.shown = k; }
        e.root.visible = false;
        // a blue see-through blueprint of the whole building while it goes up
        if (!d[17]) {
          if (!e.blue) e.blue = this.blueprintOf(e);
          if (!e.blue.parent) this.scene.add(e.blue);
        } else if (e.blue?.parent) this.scene.remove(e.blue);
      } else if (e.staged) {
        this.scene.remove(e.staged.group); e.staged = null; e.shown = -1;
        e.root.visible = true;
      }
      if (done && e.blue?.parent) this.scene.remove(e.blue);
      // a finished roof goes see-through while the mouse is over it
      if (BUILDINGS[e.type].roof && done) {
        const fade = this.hoverRoof === e.id;
        if (fade && !e.fade) e.fade = this.fadedOf(e);
        if (fade && !e.fade.parent) this.scene.add(e.fade);
        if (!fade && e.fade?.parent) this.scene.remove(e.fade);
        e.root.visible = !fade;
      }
      e.scaffold.visible = !done;
      for (const s of e.spin) {
        if (s.name === 'spin') { s.rotation.y += dt * 1.5; s.position.y += Math.sin(this.time * 2) * 0.002; }
        else if (s.name === 'spin_x') s.rotation.x += dt * 1.2;
        else if (s.name === 'pulse') { const p = 1 + Math.max(0, Math.sin(this.time * 3)) * 0.05; s.scale.set(0.8 * p, 0.8 * p, 0.8 * p); }
        else if (s.name === 'portal') s.material.opacity = 0.6 + Math.sin(this.time * 3) * 0.2;
      }
      if (e.turret && e.turret.userData.face !== undefined) {
        e.turret.rotation.y += (e.turret.userData.face - e.turret.rotation.y) * Math.min(1, dt * 8);
      }
      const isSel = this.selected.has(e.id);
      e.sel.visible = isSel;
      const hp = d[5], maxHp = d[6];
      const show = isSel || hp < maxHp;
      e.hpBg.visible = e.hpFg.visible = show;
      if (show) {
        const w = Math.min(e.size, 8) * 0.8 * hpScale;
        const top = e.h + (BUILDINGS[e.type].roof ? 4.4 : e.size === 1 ? 2.1 : e.size === 2 ? 2.6 : 4.2) * (done ? 1 : 0.5);
        const cx = e.x + (e.w || e.size) / 2, cz = e.y + (e.hh || e.size) / 2;
        e.hpBg.position.set(cx, top, cz);
        e.hpBg.scale.set(w + 0.06 * hpScale, 0.13 * hpScale, 1);
        const frac = Math.max(0, hp / maxHp);
        const right = new THREE.Vector3(1, 0, 0).applyQuaternion(camQ);
        e.hpFg.position.set(cx - right.x * w / 2, top, cz - right.z * w / 2);
        e.hpFg.scale.set(w * frac, 0.09 * hpScale, 1);
        e.hpFg.material.color.set(done ? (frac > 0.5 ? 0x44dd44 : frac > 0.25 ? 0xeecc22 : 0xee3322) : 0x55aaff);
      }
    }

    this.updateObjectives(dt);
    this.updateProjectiles(dt);
    this.updateParticles(dt);
    this.updateRain(dt);
    for (const c of this.cows) {
      c.phase += dt * 0.3;
      const x = c.home.x + Math.cos(c.phase) * 1.4, z = c.home.y + Math.sin(c.phase * 1.3) * 1.2;
      const dx = x - c.root.position.x, dz = z - c.root.position.z;
      c.root.rotation.y = -Math.atan2(dz, dx);
      c.root.position.set(x, 1, z);
      const sw = Math.sin(this.time * 4) * 0.4;
      c.legs[0].rotation.z = sw; c.legs[3].rotation.z = sw; c.legs[1].rotation.z = -sw; c.legs[2].rotation.z = -sw;
    }
    for (let i = this.markers.length - 1; i >= 0; i--) {
      const mk = this.markers[i];
      mk.t -= dt;
      mk.mesh.scale.setScalar(Math.max(0.01, mk.t * 1.5));
      mk.mesh.material.opacity = Math.min(1, mk.t * 2);
      if (mk.t <= 0) { this.scene.remove(mk.mesh); this.markers.splice(i, 1); }
    }
    // golems
    for (const g of (this.golems || new Map()).values()) {
      g.x += (g.tx - g.x) * k; g.y += (g.ty - g.y) * k;
      const gy = this.groundY(g.x, g.y);
      g.root.position.set(g.x, gy, g.y);
      g.root.rotation.y = -g.face;
      const sw = g.moving ? Math.sin(this.time * 6) * 0.5 : 0;
      g.legs[0].rotation.z = sw; g.legs[1].rotation.z = -sw;
      const lift = g.atk ? -1.6 : 0;
      g.arms[0].rotation.z = -sw * 0.6 + lift; g.arms[1].rotation.z = sw * 0.6 + lift;
      g.bar.visible = g.hp < g.maxHp;
      if (g.bar.visible) {
        g.bar.position.set(g.x, gy + 2.6, g.y); g.bar.quaternion.copy(this.camera.quaternion);
        const f = Math.max(0, g.hp / g.maxHp); g.fg.scale.x = f; g.fg.position.x = -(1 - f) / 2;
      }
    }
    // cats
    for (const c of this.cats || []) {
      if (!c.root.visible) continue;
      c.x += (c.tx - c.x) * k; c.y += (c.ty - c.y) * k;
      c.root.position.set(c.x, c.gy, c.y);
      c.root.rotation.y = -c.face;
      const sw = c.moving ? Math.sin(this.time * 12) * 0.6 : 0;
      c.legs[0].rotation.z = sw; c.legs[3].rotation.z = sw; c.legs[1].rotation.z = -sw; c.legs[2].rotation.z = -sw;
    }
    this.batchUnits();
    this.renderPasses();
  }

  // 1) the world; 2) mob silhouettes wherever the world hides them (blue: mine, red:
  // everyone else's): they only draw where something is in front; 3) the mobs
  // themselves on top of their silhouettes, plus overlays.
  renderPasses() {
    const r = this.renderer, cam = this.camera, sc = this.scene;
    const bg = sc.background;
    cam.layers.set(0);
    r.shadowMap.needsUpdate = !!this.shadowNow;
    r.render(sc, cam);
    r.autoClear = false;
    sc.background = null;
    sc.matrixWorldAutoUpdate = false;   // (already updated by the first pass)
    for (const lay of [1, 2]) {
      cam.layers.set(lay);
      sc.overrideMaterial = this.silMats[lay];
      r.render(sc, cam);
    }
    sc.overrideMaterial = null;
    cam.layers.set(1); cam.layers.enable(2); cam.layers.enable(3);
    r.render(sc, cam);
    cam.layers.set(0);
    sc.background = bg;
    sc.matrixWorldAutoUpdate = true;
    r.autoClear = true;
  }

  orderMarker(x, y, color = '#44ff44') {
    const m = this.makeRing(0.25, 0.4, color, 1);
    m.position.set(x, this.groundY(x, y) + 0.05, y);
    this.scene.add(m);
    this.markers.push({ mesh: m, t: 0.6 });
  }

  updateObjectives(dt) {
    const S = this.objState;
    if (!S) return;
    const k = 1 - Math.exp(-dt * 12);
    for (const key of CARRY_KEYS) {
      const o = this.obj[key], s = S[key];
      if (s.u) { o.g.visible = false; o.ring.visible = false; continue; }
      let tx = s.x, ty = s.y, h;
      let holderOwner = -1;
      const holder = s.h ? this.units.get(s.h) : null;
      if (holder && key !== 'sheep') {
        tx = holder.x; ty = holder.y;
        h = holder.dy + holder.m.height + 0.35;
        holderOwner = holder.owner;
        o.g.visible = holder.vis;
      } else {
        o.g.visible = true;
        h = this.groundY(tx, ty);
        if (this.map.block[Math.floor(ty) * this.N + Math.floor(tx)]) h += 2;   // up on a pedestal (the egg on the exit portal)
        if (s.s >= 0 && key !== 'sheep') h += 4.4;
        if (holder) holderOwner = holder.owner;
        if (s.s >= 0) holderOwner = s.s;
      }
      if (Math.hypot(o.x - tx, o.y - ty) > 4) { o.x = tx; o.y = ty; }
      const pmx = o.x, pmy = o.y;
      o.x += (tx - o.x) * k; o.y += (ty - o.y) * k;
      if (key === 'sheep') {
        const m = this.obj.sheep.m;
        const moving = Math.hypot(o.x - pmx, o.y - pmy) > 0.002;
        if (moving) { o.face = Math.atan2(o.y - pmy, o.x - pmx); }
        o.g.rotation.y = -(o.face || 0);
        const sw = moving ? Math.sin(this.time * 10) * 0.6 : 0;
        m.legs[0].rotation.z = sw; m.legs[3].rotation.z = sw; m.legs[1].rotation.z = -sw; m.legs[2].rotation.z = -sw;
        o.g.position.set(o.x, this.groundY(o.x, o.y), o.y);
      } else {
        const bob = Math.sin(this.time * 2.5) * 0.08;
        o.g.position.set(o.x, h + (holder ? 0 : 0.25 + bob), o.y);
        const sc = s.s >= 0 ? 2.2 : holder ? 1.2 : 1.5;
        o.g.scale.setScalar(o.g.scale.x + (sc - o.g.scale.x) * k);
        o.g.rotation.y += dt * (key === 'disc' ? 2 : 0.6);
        if (!holder && Math.random() < dt * 3) this.emit(o.x, h + 0.5, o.y, 1, { colors: key === 'egg' ? ['#b04ae0', '#e0a0ff'] : key === 'star' ? ['#ffffff', '#fff6a0'] : ['#ffcc33', '#ff6a2a'], speed: 0.3, up: 0.6, life: 0.9, size: 0.05, grav: 0.3 });
      }
      o.ring.visible = holderOwner >= 0 || !holder;
      o.ring.material.color.set(holderOwner >= 0 ? this.players[holderOwner].color : '#ffffff');
      o.ring.position.set(o.x, (key === 'sheep' || !holder ? this.groundY(o.x, o.y) : holder.dy) + 0.05, o.y);
      o.ring.rotation.y += dt;
    }
    // capture points
    for (const key of POINT_KEYS) {
      const s = S[key], cr = this.capRings[key];
      const owner = s.o;
      cr.base.material.color.set(owner >= 0 ? this.players[owner].color : '#ffffff');
      cr.base.material.opacity = s.ct ? 0.35 + Math.sin(this.time * 10) * 0.3 : 0.45;
      // progress arc: capture progress (capturer) or decay/hold progress (owner)
      let frac = 0, color = '#ffffff';
      if (s.c >= 0 && s.cp > 0) { frac = s.cp / 100; color = this.players[s.c].color; }
      else if (owner >= 0) { frac = s.p / 100; color = this.players[owner].color; }
      const key2 = Math.round(frac * 60) + color;
      if (key2 !== cr.last) {
        if (cr.arc) { this.scene.remove(cr.arc); cr.arc.geometry.dispose(); }
        cr.arc = null;
        if (frac > 0.01) {
          cr.arc = this.makeRing(cr.r - 0.45, cr.r - 0.15, color, 0.8, frac * Math.PI * 2);
          cr.arc.position.copy(cr.pos); cr.arc.position.y += 0.01;
          this.scene.add(cr.arc);
        }
        cr.last = key2;
      }
    }
    // beacon building: pyramid layers and beam
    for (const e of this.buildings.values()) {
      if (!e.beacon) continue;
      const t = e.d[16] || 0, done = e.d[7] >= 1;
      e.beacon.layers.forEach((l, i) => (l.visible = i < t));
      e.beacon.beacon.position.y = (t + 0.5) * BLOCK;
      e.beacon.beacon.visible = done;
      const full = t >= 4 && done;
      e.beacon.beam.visible = full;
      if (full) {
        e.beacon.beam.material.color.set(this.players[e.owner].color);
        e.beacon.beam.position.y = 15 + t * BLOCK;
        e.beacon.beam.material.opacity = 0.35 + Math.sin(this.time * 3) * 0.1;
      }
    }
    // world portals
    const lit = !!this.gates?.stronghold;
    this.strongholdPortal.visible = lit; this.eyes.visible = lit;
    for (const c of this.crystals) { c.rotation.y += dt * 1.5; c.rotation.x += dt; }
  }

  updateProjectiles(dt) {
    for (let i = this.projectiles.length - 1; i >= 0; i--) {
      const p = this.projectiles[i];
      p.t += dt;
      const f = Math.min(1, p.t / p.dur);
      const x = p.x0 + (p.x1 - p.x0) * f, z = p.y0 + (p.y1 - p.y0) * f;
      const y = p.h0 + (p.h1 - p.h0) * f + Math.sin(f * Math.PI) * p.arc;
      p.mesh.position.set(x, y, z);
      p.mesh.rotation.y = -Math.atan2(p.y1 - p.y0, p.x1 - p.x0);
      if (p.trail && Math.random() < 0.6) this.emit(x, y, z, 1, { color: p.trail, speed: 0.1, up: 0.2, life: 0.3, size: 0.06, grav: 0 });
      if (f >= 1) {
        this.scene.remove(p.mesh);
        this.projectiles.splice(i, 1);
        if (p.kind === 'breath') this.emit(x, y, z, 14, { colors: ['#c060ff', '#e0a0ff', '#8030c0'], speed: 1.5, up: 1, life: 0.6, size: 0.1, spread: 0.8 });
        else this.emit(x, y, z, 3, { color: '#ffffff', speed: 0.5, up: 0.5, life: 0.25, size: 0.05 });
      }
    }
  }

  updateLighting() {
    const t = this.gameTime % DAY_LENGTH;
    let day;
    if (t < 12) day = 0.25 + 0.75 * (t / 12);
    else if (t < NIGHT_START - 12) day = 1;
    else if (t < NIGHT_START) day = 1 - 0.75 * ((t - (NIGHT_START - 12)) / 12);
    else if (t > DAY_LENGTH - 6) day = 0.25;
    else day = 0.25;
    if (this.rain) day *= 0.7;
    this.daylight = day;
    this.sun.intensity = 0.25 + 1.5 * day;
    this.hemi.intensity = 0.45 + 0.55 * day;
    const dayC = this.rain ? new THREE.Color('#7f8fa6') : new THREE.Color('#87b8ff');
    const nightC = new THREE.Color('#0d1230');
    this.scene.background.copy(nightC).lerp(dayC, (day - 0.25) / 0.75);
    this.sun.color.set(day < 0.6 ? '#9fb0ff' : '#fff4e0');
    // no day, night or weather in the Nether and the End
    if (this.dim && this.dim !== 'over') {
      this.scene.background.set(SKY[this.dim]);
      this.sun.intensity = this.dim === 'nether' ? 0.9 : 0.6;
      this.hemi.intensity = this.dim === 'nether' ? 0.9 : 0.7;
      this.sun.color.set(this.dim === 'nether' ? '#ffb08a' : '#d8c8ff');
    }
    // keep the shadow camera on whatever we're looking at, sized to the view. Only on frames where the
    // shadow map is redrawn (every other one), so the shadows never slide against the map they were drawn in
    this.shadowNow = this.gfx.frame++ % 2 === 0;
    if (this.shadowNow && this.sun.castShadow) {
      this.sun.position.set(this.camTarget.x + 30, 60, this.camTarget.z + 10);
      this.sun.target.position.set(this.camTarget.x, 0, this.camTarget.z);
      const ext = Math.min(46, Math.max(14, this.viewSize * Math.max(1, this.aspect || 1) * 1.25 + 6)), c = this.sun.shadow.camera;
      if (Math.abs(c.right - ext) > 0.5) { c.left = -ext; c.right = ext; c.top = ext; c.bottom = -ext; c.updateProjectionMatrix(); }
    }
  }

  // Watch the frame rate and trade sharpness (then shadows) for speed when the machine can't keep up
  adaptQuality(dt) {
    const q = this.gfx;
    if (q.fixed) return;
    q.t += dt; q.n++;
    if (q.t < 2) return;
    const fps = q.n / q.t; q.t = 0; q.n = 0;
    if (fps < 48) {
      q.good = 0;
      if (q.ratio > q.floor) this.setRatio(Math.max(q.floor, q.ratio - 0.25));
      else if (this.sun.castShadow) { this.sun.castShadow = false; q.shadows = false; console.log('Graphics: shadows off to keep the frame rate up'); }
    } else if (fps > 57 && ++q.good >= 3) {
      q.good = 0;
      if (!this.sun.castShadow && q.ratio >= q.cap) { this.sun.castShadow = true; q.shadows = true; }
      else if (q.ratio < q.cap) this.setRatio(Math.min(q.cap, q.ratio + 0.25));
    }
  }
  setRatio(v) { this.gfx.ratio = v; this.renderer.setPixelRatio(v); this.resize(); console.log('Graphics: render scale', v); }

  // w / h: the dragged size of a Roof or a line of wall (defaults to the building's own size)
  setGhost(type, tx, ty, ok, w, hh) {
    if (!type) { this.ghost.visible = false; return; }
    const s = BUILDINGS[type].size;
    w ||= s; hh ||= s;
    let h = 0;
    for (let yy = ty; yy < ty + hh; yy++) for (let xx = tx; xx < tx + w; xx++) h = Math.max(h, this.heightAt(xx, yy));
    this.ghost.visible = true;
    if (BUILDINGS[type].roof) { this.ghost.scale.set(w, 0.25, hh); this.ghost.position.set(tx + w / 2, h + 3.6, ty + hh / 2); }
    else if (BUILDINGS[type].wall) { this.ghost.scale.set(w, 0.9, hh); this.ghost.position.set(tx + w / 2, h + 0.45, ty + hh / 2); }
    else { this.ghost.scale.set(s, 1.2, s); this.ghost.position.set(tx + s / 2, h + 0.6, ty + s / 2); }
    this.ghost.material.color.set(ok ? 0x44ff44 : 0xff4444);
  }
  // a flat outline of an area being dragged (Plant)
  setAreaGhost(x, y, w, h, color) {
    let hh = 0;
    for (let yy = y; yy < y + h; yy++) for (let xx = x; xx < x + w; xx++) hh = Math.max(hh, this.heightAt(xx, yy));
    this.ghost.visible = true;
    this.ghost.scale.set(w, 0.08, h); this.ghost.position.set(x + w / 2, hh + 0.05, y + h / 2);
    this.ghost.material.color.set(color);
  }
  // A small picture of a building's blueprint (for the build bar), drawn once per type
  // A small picture of the finished building, textured and lit, for the build bar
  buildingIcon(type, mat = null) {
    this._icons ||= new Map();
    const key = type + (mat || '');
    if (this._icons.has(key)) return this._icons.get(key);
    const def = BUILDINGS[type];
    if (!this._iconR) {
      this._iconR = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
      this._iconR.setSize(96, 96); this._iconR.setClearColor(0x000000, 0);
      this._iconR.outputColorSpace = this.renderer?.outputColorSpace ?? this._iconR.outputColorSpace;
      this._iconScene = new THREE.Scene();
      this._iconScene.add(new THREE.HemisphereLight(0xffffff, 0x8a8070, 1.25));
      const sun = new THREE.DirectionalLight(0xffffff, 1.6); sun.position.set(6, 10, 3); this._iconScene.add(sun);
      this._iconCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 200);
    }
    let root;
    if (def.beacon) { const bm = beaconModel(); bm.layers.forEach(l => { l.visible = true; }); bm.beam.parent?.remove(bm.beam); root = bm.group; }   // the full pyramid, without the tall light beam
    else root = buildingModel(type, '#3d8bff', def.rect ? { w: 8, h: 8, noBanner: true, mat } : { noBanner: true, mat });
    this._iconScene.add(root);
    root.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(root), c = box.getCenter(new THREE.Vector3()), sz = box.getSize(new THREE.Vector3());
    const r = Math.max(sz.x, sz.y, sz.z) * 0.78 + 0.15;
    const cam = this._iconCam;
    cam.left = -r; cam.right = r; cam.top = r; cam.bottom = -r; cam.updateProjectionMatrix();
    cam.position.set(c.x + 20, c.y + 16, c.z + 20); cam.lookAt(c);
    this._iconR.render(this._iconScene, cam);
    const url = this._iconR.domElement.toDataURL();
    this._iconScene.remove(root);
    this._icons.set(key, url);
    return url;
  }
  setRally(p) {
    if (!p) { this.rallyMarker.visible = false; return; }
    this.rallyMarker.visible = true;
    this.rallyMarker.position.set(p[0], this.groundY(p[0], p[1]), p[1]);
  }
  setTurretFace(bid, angle) {
    const e = this.buildings.get(bid);
    if (e && e.turret) e.turret.userData.face = -angle;
  }
}
