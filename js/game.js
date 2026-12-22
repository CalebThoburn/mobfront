// ============================================================================
// Client-side game: renderer + HUD + input. Works identically for the host
// (fed local snapshots) and for remote clients (fed network snapshots).
// ============================================================================
import * as D from './data.js';
import { Renderer } from './render.js';
import { villageMask } from './map.js';
import { iconURL, headURL, picURL } from './textures.js';

const { UNITS, BUILDINGS, RESEARCH, FACTIONS, OBJECTIVES, G } = D;

// Pictures instead of emoji: "item:<item or block>", "head:<mob>" (head:faction = your own mob), "bld:<building>"
let RENDER = null, MY_FAC = 'zombie';
const FAC_HEAD = { zombie: 'zombie', creeper: 'creeper', ender: 'enderman' };
export function pic(spec, cls = 'pic') {
  if (!spec) return '';
  let [k, n] = String(spec).split(':');
  if (k === 'head' && n === 'faction') n = FAC_HEAD[MY_FAC] || 'zombie';
  const src = k === 'bld' ? RENDER?.buildingIcon(n) : picURL(k + ':' + n);
  return src ? `<img class="${cls}${k === 'head' ? ' hd' : ''}" src="${src}" alt="">` : '';
}
// the picture for a mob, building or research by its id
export function iconOf(t) {
  if (UNITS[t]) return pic('head:' + t);
  if (BUILDINGS[t]) return pic('bld:' + t);
  return pic(RESEARCH[t]?.icon || 'item:enchanted_book');
}
export const ICONS = new Proxy({}, { get: (_, t) => iconOf(t) });

const ico = item => `<img class="ico" src="${iconURL(item)}" alt="">`;
// cost with item icons, e.g. [planks icon] 16  [cobble icon] 8
export function costHTML(cost, have) {
  return Object.entries(cost || {}).map(([k, v]) =>
    `<span class="cost${have && (have[k] || 0) < v ? ' short' : ''}" title="${D.ITEMS[k].name}">${ico(k)}${v}</span>`).join(' ');
}
const QUEUE_CMDS = new Set(['move', 'attack', 'gather', 'work', 'build', 'assist', 'pickup', 'travel', 'pour', 'plant', 'haul']);
const CARD_KEYS = ['R', 'T', 'Y', 'U', 'Z', 'X', 'C', 'V', 'B', 'N', 'M', 'G', 'J', 'L', 'O', 'P'];
const FARM_DROPS = new Set(['bone', 'arrow', 'string', 'spider_eye', 'glowstone_dust', 'sugar', 'glass_bottle', 'stick']);
const SMELT_STATUS = { iron: 'smelting iron', gold: 'smelting gold', stone: 'smelting stone', idle: 'idle (nothing to smelt)', nofuel: 'out of fuel!', off: 'off' };
const MINI_COLORS = {
  [G.GRASS]: '#5fa83a', [G.SAND]: '#dccf9b', [G.WATER]: '#3a63c9', [G.DIRT]: '#866043', [G.MYCELIUM]: '#7a6a78',
  [G.OBSIDIAN]: '#2a1d40', [G.NETHERRACK]: '#7a2a2a', [G.GRAVEL]: '#8a8480', [G.SNOW]: '#eef4f8', [G.STONE]: '#8d8d8d', [G.PODZOL]: '#6a4a24', [G.RED_SAND]: '#c46a2a',
  [G.VOID]: '#05040a', [G.LAVA]: '#e8661a', [G.SOUL_SAND]: '#5a4232', [G.WARPED_NYLIUM]: '#1f6e66', [G.SWAMP]: '#4a5e2a', [G.END_STONE]: '#dbdea0', [G.BLACKSTONE]: '#2a2528', [G.NETHER_BRICK]: '#4a1e22', [G.STONE_BRICK]: '#7a7a7a', [G.PATH]: '#9a7a46', [G.FARMLAND]: '#5a3a1e',
};

function fmtN(n) { return n >= 10000 ? (n / 1000).toFixed(n >= 100000 ? 0 : 1) + 'k' : String(n); }

export class Game {
  constructor({ container, map, players, myId, send, chat, isHost }) {
    this.map = map;
    this.villageAt = villageMask(map.features, map.N || D.MAP_SIZE);
    this.players = players;
    this.myId = myId;
    // while Shift is held for an order, it goes on the end of each mob's task queue
    this.send = cmd => send(this.queueMod && QUEUE_CMDS.has(cmd.c) ? { ...cmd, queue: true } : cmd);
    this.sendChat = chat;
    this.isHost = isHost;
    this.N = map.w;
    this.me = players[myId];
    this.fac = FACTIONS[this.me.faction];
    this.selection = [];
    this.groups = {};
    this.mode = null;
    this.uById = new Map();
    this.bById = new Map();
    this.occ = new Int32Array(this.N * this.N);
    this.keys = new Set();
    this.codes = new Set();   // physical keys (WASD pans the camera)
    this.mouse = { x: 0, y: 0, inside: false };
    this.lastClick = 0;
    this.over = false;
    this.renderer = new Renderer(container, map, players, myId);
    RENDER = this.renderer; MY_FAC = players[myId]?.faction || 'zombie';
    this.renderer.sound = (k, r) => this.sfx(k, r);
    const s = map.starts[players[myId].slot];
    this.renderer.lookAt(s.x + 0.5, s.y + 0.5);
    this.$ = id => document.getElementById(id);
    this.buildMinimapBase();
    this.bindInput();
    this.cardSig = '';
    this.selSig = '';
    this.uiTimer = 0;
    document.body.classList.add('in-game');
    this.invTab = 'all';
    this.initInventory();
    this.$('hud').style.setProperty('--team', this.me.color);
  }

  // -------------------------------------------------------------------------
  // Snapshots
  // -------------------------------------------------------------------------
  onSnapshot(snap) {
    // miners underground aren't on the map: keep them out of selection and rendering
    // (copy: on the host this same snapshot object is broadcast to the other players)
    this.underground = snap.u.filter(u => u[7] & 256);
    snap = { ...snap, u: snap.u.filter(u => !(u[7] & 256)) };
    this.snap = snap;
    // chunk mined %: a full list now and then, changes in between
    this.chunkPct ||= new Uint8Array(this.map.chunks.length);
    if (snap.ch) this.chunkPct.set(snap.ch);
    for (const [ci, v] of snap.chd || []) this.chunkPct[ci] = v;
    this.renderer.setChunks(this.chunkPct);
    this.uById.clear();
    for (const u of snap.u) this.uById.set(u[0], u);
    // miners underground can still be selected and ordered (from the Your Mobs panel); they climb out
    for (const u of this.underground) this.uById.set(u[0], u);
    this.bById.clear();
    // clear only last snapshot's footprints (the map is too big to wipe 20 times a second)
    for (const i of this.occTiles || []) this.occ[i] = 0;
    this.occTiles = [];
    for (const b of snap.b) {
      this.bById.set(b[0], b);
      const s = (b[20] || BUILDINGS[b[1]].size);
      if (BUILDINGS[b[1]].noOcc) continue;      // roofs: mobs walk under them
      for (let y = b[4]; y < b[4] + s; y++) for (let x = b[3]; x < b[3] + s; x++) { const i = y * this.N + x; this.occ[i] = b[0]; this.occTiles.push(i); }
    }
    // stealth: my units/buildings as observers
    const myPts = [];
    for (const u of snap.u) if (u[2] === this.myId) myPts.push([u[3], u[4]]);
    for (const b of snap.b) if (b[2] === this.myId) { const s = (b[20] || BUILDINGS[b[1]].size); myPts.push([b[3] + s / 2, b[4] + s / 2, s / 2]); }
    const visible = d => {
      if (d[2] === this.myId || this.players[d[2]].faction !== 'creeper' || (d[7] & 8)) return true;
      if (this.spectator) return true;
      const range = snap.p[d[2]].rd.includes('camo') ? 3 : 6;
      for (const p of myPts) if (Math.hypot(p[0] - d[3], p[1] - d[4]) <= range + (p[2] || 0)) return true;
      return false;
    };
    this.visibleFn = visible;
    if (snap.mc?.length) for (const [i] of snap.mc) (this.miniChanged ||= []).push(i);
    this.renderer.applySnapshot(snap, visible);
    for (const ev of snap.ev || []) {
      if (ev.v && ev.p !== this.myId) continue;
      this.pushEvent(ev.t, ev.p);
    }
    // prune dead selection
    this.selection = this.selection.filter(id => this.uById.has(id) || this.bById.has(id));
    this.renderer.selected = new Set(this.selection);
    if (snap.win !== null && snap.win !== undefined && !this.over) this.showGameOver(snap.win, snap.wr);
    if (!snap.p[this.myId].alive && !this.spectator) { this.spectator = true; this.pushEvent('You have been eliminated. You are now spectating.', this.myId); }
  }

  // -------------------------------------------------------------------------
  // Frame
  // -------------------------------------------------------------------------
  frame(dt) {
    if (!this.snap) return;
    this.handleCameraKeys(dt);
    if (this.lastDim !== this.renderer.dim) {
      this.lastDim = this.renderer.dim;
      for (const d of ['over', 'nether', 'end']) this.$('btn-dim-' + d).classList.toggle('on', d === this.lastDim);
    }
    // chunk overlay: while a Mine is selected or being placed (K toggles it on permanently)
    this.renderer.showChunks = (this.mode?.kind === 'build' && BUILDINGS[this.mode.type].mine) ||
      this.selection.some(id => { const b = this.bById.get(id); return b && BUILDINGS[b[1]].mine; });
    this.renderer.frame(dt);
    this.uiTimer -= dt;
    this.updateTopBar();
    if (this.uiTimer <= 0) {
      this.uiTimer = 0.15;
      this.updateTroops();
      this.updateSelectionPanel();
      this.updateCommandCard();
      this.drawMinimap();
      if (this.techOpen) this.renderTech();
    }
    this.updateEvents(dt);
    // placement ghost
    if (this.mode?.kind === 'build' && this.mouse.inside) {
      const p = this.renderer.pick(this.mouse.x, this.mouse.y);
      const def = BUILDINGS[this.mode.type], s = def.size;
      let tx = Math.floor(p.x - s / 2 + 0.5), ty = Math.floor(p.y - s / 2 + 0.5);
      if (def.rect || def.wall) { tx = Math.floor(p.x); ty = Math.floor(p.y); }
      this.mode.tx = tx; this.mode.ty = ty;
      const r = this.dragRect();
      if (r && def.rect) this.renderer.setGhost(this.mode.type, r.x, r.y, this.canPlace(this.mode.type, r.x, r.y, r.w, r.h), r.w, r.h);
      else if (r && def.wall) this.renderer.setGhost(this.mode.type, r.x, r.y, r.tiles.length > 0, r.w, r.h);
      else if (def.rect) this.renderer.setGhost(this.mode.type, tx, ty, true, 1, 1);
      else this.renderer.setGhost(this.mode.type, tx, ty, this.canPlace(this.mode.type, tx, ty));
      if (r && def.rect) this.setHint(`Roof ${r.w}×${r.h}: ${costHTML(D.buildCost(this.mode.type, this.matOf(this.mode.type), r.w, r.h))}. Release to place.`);
      else if (r && def.wall) this.setHint(`Wall: ${r.tiles.length} tiles, ${costHTML(D.buildCost(this.mode.type, this.matOf(this.mode.type), r.tiles.length, 1))}. Release to place.`);
    } else if (this.mode?.kind === 'plant' && this.mouse.inside) {
      const p = this.renderer.pick(this.mouse.x, this.mouse.y);
      const r = this.plantRect() || { x: Math.floor(p.x), y: Math.floor(p.y), w: 1, h: 1 };
      this.renderer.setAreaGhost(r.x, r.y, r.w, r.h, 0x6ad04a);
    } else this.renderer.setGhost(null);
    // a finished roof goes see-through under the mouse
    this.renderer.hoverRoof = this.mouse.inside && !this.panning ? this.renderer.roofUnder(this.mouse.x, this.mouse.y) : 0;
    // rally marker for selected building
    const sb = this.selection.length === 1 && this.bById.get(this.selection[0]);
    this.renderer.setRally(sb && sb[2] === this.myId && sb[10] ? sb[10] : null);
  }

  handleCameraKeys(dt) {
    const sp = this.renderer.viewSize * 1.6 * dt;
    let rx = 0, fy = 0;
    if (this.keys.has('ArrowLeft') || this.codes.has('KeyA')) rx -= 1;
    if (this.keys.has('ArrowRight') || this.codes.has('KeyD')) rx += 1;
    if (this.keys.has('ArrowUp') || this.codes.has('KeyW')) fy += 1;
    if (this.keys.has('ArrowDown') || this.codes.has('KeyS')) fy -= 1;
    if (this.mouse.inside && this.mouse.moved && !this.dragging && document.hasFocus() && this.edgeScroll) {
      const m = 6, w = window.innerWidth, h = window.innerHeight;
      if (this.mouse.x < m) rx -= 1; if (this.mouse.x > w - m) rx += 1;
      if (this.mouse.y < m) fy += 1; if (this.mouse.y > h - m) fy -= 1;
    }
    if (rx || fy) this.renderer.panDir(rx, fy, sp);
  }

  // -------------------------------------------------------------------------
  // Rules mirrored on the client for UI feedback
  // -------------------------------------------------------------------------
  myP() { return this.snap.p[this.myId]; }
  has(r) { return this.myP().rd.includes(r); }
  afford(cost) { const r = this.myP().res; for (const k in cost) if ((r[k] || 0) < cost[k]) return false; return true; }
  // The rectangle being dragged out for a Roof, or the straight line of a wall
  dragRect() {
    const a = this.rectDrag, m = this.mode;
    if (!a || !m) return null;
    const def = BUILDINGS[m.type];
    if (def.rect) {
      const x0 = Math.min(a.x, m.tx), y0 = Math.min(a.y, m.ty);
      const w = Math.min(def.maxSize, Math.abs(m.tx - a.x) + 1), h = Math.min(def.maxSize, Math.abs(m.ty - a.y) + 1);
      return { x: m.tx < a.x ? a.x - w + 1 : x0, y: m.ty < a.y ? a.y - h + 1 : y0, w, h };
    }
    const dx = m.tx - a.x, dy = m.ty - a.y, n = Math.max(Math.abs(dx), Math.abs(dy));
    const horiz = Math.abs(dx) >= Math.abs(dy);
    const tiles = [];
    for (let k = 0; k <= n; k++) {
      const x = horiz ? a.x + Math.sign(dx) * k : a.x, y = horiz ? a.y : a.y + Math.sign(dy) * k;
      if (this.canPlace(m.type, x, y)) tiles.push([x, y]);
    }
    return horiz ? { x: Math.min(a.x, m.tx), y: a.y, w: Math.abs(dx) + 1, h: 1, tiles } : { x: a.x, y: Math.min(a.y, m.ty), w: 1, h: Math.abs(dy) + 1, tiles };
  }
  canPlace(type, tx, ty, w, h) {
    const def = BUILDINGS[type], s = def.size, m = this.map, N = this.N;
    const dim = D.dimAt(tx, ty);
    if (!dim) return false;
    if (def.roof) {
      w ||= s; h ||= s;
      if (w < def.minSize || h < def.minSize || w > def.maxSize || h > def.maxSize) return false;
      for (const b of this.snap.b) {
        if (!BUILDINGS[b[1]].roof) continue;
        const bw = b[20] || 8, bh = b[21] || 8;
        if (tx < b[3] + bw && b[3] < tx + w && ty < b[4] + bh && b[4] < ty + h) return false;
      }
      let land = 0;
      for (let y = ty; y < ty + h; y++) for (let x = tx; x < tx + w; x++) {
        if (x < 0 || y < 0 || x >= N || y >= N || D.dimAt(x, y) !== 'over') return false;
        const g = m.ground[y * N + x];
        if (g !== G.WATER && g !== G.LAVA && g !== G.VOID) land++;
      }
      return land * 2 >= w * h;
    }
    if (def.over && dim !== 'over') return false;
    if (def.village) { for (let y = ty; y < ty + s; y++) for (let x = tx; x < tx + s; x++) if (x < 0 || y < 0 || x >= N || y >= N || !this.villageAt[y * N + x]) return false; }
    if (def.warped) { let k = 0; for (let y = ty; y < ty + s; y++) for (let x = tx; x < tx + s; x++) if (x >= 0 && y >= 0 && x < N && y < N && m.ground[y * N + x] === G.WARPED_NYLIUM) k++; if (k * 2 <= s * s) return false; }
    if (def.swamp) { let k = 0; for (let y = ty; y < ty + s; y++) for (let x = tx; x < tx + s; x++) if (x >= 0 && y >= 0 && x < N && y < N && m.ground[y * N + x] === G.SWAMP) k++; if (k * 2 <= s * s) return false; }
    if (def.portal && dim === 'end') return false;
    if (def.needsStar && this.snap.o.star?.s !== this.myId) return false;
    for (let y = ty; y < ty + s; y++) for (let x = tx; x < tx + s; x++) {
      if (x < 0 || y < 0 || x >= N || y >= N || D.dimAt(x, y) !== dim) return false;
      const i = y * N + x, g = m.ground[i];
      if (g === G.WATER || g === G.LAVA || g === G.VOID || g === G.MYCELIUM || g === G.OBSIDIAN || g === G.STONE_BRICK) return false;
      if (m.res[i] || m.block[i] || this.occ[i]) return false;
    }
    for (const k of ['egg', 'island', 'disc', 'star']) {
      const o = this.snap.o[k];
      if (!o || o.h || o.s >= 0 || o.u) continue;
      if (Math.hypot(tx + s / 2 - o.x, ty + s / 2 - o.y) < 4 + s / 2) return false;
    }
    for (const g of [m.features.stronghold, m.features.endExit]) if (Math.hypot(tx + s / 2 - (g.x + 0.5), ty + s / 2 - (g.y + 0.5)) < 3 + s / 2) return false;
    if (this.me.faction === 'ender') {
      let ok = false;
      for (const b of this.snap.b) {
        if (b[2] !== this.myId || b[7] < 1) continue;
        const bs = (b[20] || BUILDINGS[b[1]].size);
        if (Math.hypot(b[3] + bs / 2 - (tx + s / 2), b[4] + bs / 2 - (ty + s / 2)) <= 12) { ok = true; break; }
      }
      if (!ok) for (const u of this.snap.u) if (u[2] === this.myId && Math.hypot(u[3] - (tx + s / 2), u[4] - (ty + s / 2)) <= 8) { ok = true; break; }
      if (!ok) return false;
    }
    return true;
  }

  // -------------------------------------------------------------------------
  // Input
  // -------------------------------------------------------------------------
  bindInput() {
    const cv = this.renderer.canvas;
    this.edgeScroll = localStorage.getItem('edgeScroll') !== '0';
    cv.addEventListener('contextmenu', e => e.preventDefault());
    cv.addEventListener('mousedown', e => this.onMouseDown(e));
    window.addEventListener('mousemove', e => this.onMouseMove(e));
    window.addEventListener('mouseup', e => this.onMouseUp(e));
    cv.addEventListener('mouseenter', () => (this.mouse.inside = true));
    document.addEventListener('mouseleave', () => (this.mouse.inside = false));
    cv.addEventListener('wheel', e => { e.preventDefault(); this.renderer.zoom(e.deltaY); }, { passive: false });
    window.addEventListener('keydown', e => this.onKeyDown(e));
    window.addEventListener('keyup', e => { this.keys.delete(e.key); this.codes.delete(e.code); });
    window.addEventListener('blur', () => { this.keys.clear(); this.codes.clear(); });
    const mm = this.$('minimap');
    const mmMove = e => {
      const p = this.minimapToWorld(e);
      if (e.buttons & 1) this.renderer.lookAt(p.x, p.y);
    };
    mm.addEventListener('mousedown', e => {
      e.preventDefault();
      const p = this.minimapToWorld(e);
      if (e.button === 0) this.renderer.lookAt(p.x, p.y);
      else if (e.button === 2) this.issueMove(p.x, p.y, false);
    });
    mm.addEventListener('mousemove', mmMove);
    mm.addEventListener('contextmenu', e => e.preventDefault());
    this.$('cmd-card').addEventListener('mousemove', e => {
      const btn = e.target.closest('.cmd');
      if (btn && btn.dataset.tip) this.showTip(btn.dataset.tip, e);
      else this.hideTip();
    });
    this.$('cmd-card').addEventListener('mouseleave', () => this.hideTip());
    this.$('cmd-card').addEventListener('click', e => {
      const btn = e.target.closest('.cmd');
      if (!btn) return;
      const b = this.cardButtons?.[+btn.dataset.idx];
      if (b && !b.disabled) { this.sfx('click'); b.action(); }
      else if (b) this.sfx('error');
    });
    // right-click a card: some have a second use (Plant: choose what to plant)
    this.$('cmd-card').addEventListener('contextmenu', e => {
      e.preventDefault();
      const btn = e.target.closest('.cmd');
      const b = btn && this.cardButtons?.[+btn.dataset.idx];
      if (b?.rc) { this.sfx('click'); b.rc(e); }
    });
    document.addEventListener('mousedown', e => { if (!e.target.closest('#plant-pick')) this.closePlantPicker(); }, true);
    const chat = this.$('chat-input');
    chat.addEventListener('keydown', e => {
      e.stopPropagation();
      if (e.key === 'Enter') { const t = chat.value.trim(); if (t) this.sendChat(t); chat.value = ''; chat.blur(); chat.classList.remove('open'); }
      if (e.key === 'Escape') { chat.value = ''; chat.blur(); chat.classList.remove('open'); }
    });
    for (const d of ['over', 'nether', 'end']) this.$('btn-dim-' + d).onclick = () => { this.renderer.viewDim(d); this.minimapDirty = true; };
    // panning onto another board switches the minimap to it (the buttons follow in frame())
    this.renderer.onDimChange = () => { this.minimapDirty = true; };
    this.$('tech-close').onclick = () => this.toggleTech(false);
    this.$('tech').addEventListener('click', e => {
      if (e.target.id === 'tech') { this.toggleTech(false); return; }
      const n = e.target.closest('.tnode');
      if (n) this.clickTech(n.dataset.k);
    });
    this.$('tech').addEventListener('mouseover', e => {
      const n = e.target.closest('.tnode');
      if (n && n.dataset.k !== this.techHover) { this.techHover = n.dataset.k; this.renderTech(); }
    });
    this.$('troop-list').addEventListener('click', e => {
      if (this.suppressTroopClick) return;
      const t = e.target.closest('[data-act]');
      if (!t) return;
      if (t.dataset.act === 'unit') {
        const id = +t.dataset.id, u = this.uById.get(id);
        if (!u) return;
        if (e.shiftKey) this.select(this.selection.includes(id) ? this.selection.filter(x => x !== id) : [...this.selection, id]);
        else { this.select([id]); this.renderer.lookAt(u[3], u[4]); }
      } else if (t.dataset.act === 'job') {
        const ids = [...this.snap.u, ...this.underground].filter(u => u[2] === this.myId && (u[11] || 'i') === t.dataset.job).map(u => u[0]);
        this.select(ids);
      }
      this.updateTroops();
    });
    this.initTroopDrag();
    this.$('build-tabs').addEventListener('click', e => {
      const t = e.target.closest('.btab');
      if (!t) return;
      this.buildTab = t.dataset.tab; this.sfx('click'); this.updateCommandCard();
    });
  }

  // Drag a box over the mob heads in the Your Mobs panel to select them (Shift adds)
  initTroopDrag() {
    const list = this.$('troop-list'), box = this.$('troop-box');
    let start = null;
    list.addEventListener('mousedown', e => {
      if (e.button !== 0) return;
      start = { x: e.clientX, y: e.clientY, shift: e.shiftKey, moved: false };
      e.preventDefault();
    });
    window.addEventListener('mousemove', e => {
      if (!start) return;
      const x0 = Math.min(start.x, e.clientX), y0 = Math.min(start.y, e.clientY), x1 = Math.max(start.x, e.clientX), y1 = Math.max(start.y, e.clientY);
      if (x1 - x0 + y1 - y0 < 6 && !start.moved) return;
      start.moved = true;
      Object.assign(box.style, { display: 'block', left: x0 + 'px', top: y0 + 'px', width: (x1 - x0) + 'px', height: (y1 - y0) + 'px' });
      start.rect = { x0, y0, x1, y1 };
    });
    window.addEventListener('mouseup', () => {
      if (!start) return;
      const s = start; start = null;
      box.style.display = 'none';
      if (!s.moved || !s.rect) return;           // a plain click: handled by the click listener
      const r = s.rect, ids = [];
      for (const h of list.querySelectorAll('.head')) {
        const b = h.getBoundingClientRect();
        if (b.right >= r.x0 && b.left <= r.x1 && b.bottom >= r.y0 && b.top <= r.y1) ids.push(+h.dataset.id);
      }
      this.suppressTroopClick = true;
      setTimeout(() => (this.suppressTroopClick = false), 0);
      if (!ids.length && !s.shift) return;
      this.select(s.shift ? [...new Set([...this.selection, ...ids])] : ids);
      this.updateTroops();
    });
  }

  onKeyDown(e) {
    if (document.activeElement && document.activeElement.tagName === 'INPUT') return;
    const k = e.key;
    this.keys.add(k);
    if (!e.ctrlKey && !e.metaKey && ['KeyW', 'KeyA', 'KeyS', 'KeyD'].includes(e.code)) { this.codes.add(e.code); return; }
    if (!e.ctrlKey && !e.metaKey && e.code === 'KeyQ') { this.renderer.rotate(-1); return; }
    if (!e.ctrlKey && !e.metaKey && e.code === 'KeyE') { this.renderer.rotate(1); return; }
    if (e.code === 'KeyK') { this.renderer.chunkToggle = !this.renderer.chunkToggle; return; }
    if (k === 'Enter') { const c = this.$('chat-input'); c.classList.add('open'); c.focus(); e.preventDefault(); return; }
    if (k === 'Escape') { this.mode = null; this.rectDrag = null; this.plantDrag = null; this.closePlantPicker(); this.$('help').classList.remove('show'); this.toggleTech(false); this.setHint(''); return; }
    if (k === 'Tab') { e.preventDefault(); this.toggleTech(); return; }
    if (k === ',' || k === '<') { this.renderer.rotate(-1); return; }
    if (k === '.' || k === '>') { this.renderer.rotate(1); return; }
    if (k === 'F1' || k === '?') { e.preventDefault(); this.$('help').classList.toggle('show'); return; }
    if (k === ' ') { e.preventDefault(); this.centerOnSelection(); return; }
    if (/^[0-9]$/.test(k)) {
      if (e.ctrlKey || e.metaKey) { e.preventDefault(); this.groups[k] = [...this.selection]; this.pushEvent(`Group ${k} set.`, -1); }
      else if (this.groups[k]) {
        const g = this.groups[k].filter(id => this.uById.has(id) || this.bById.has(id));
        if (g.length) { const now = performance.now(); if (this.lastGroup === k && now - this.lastGroupT < 400) this.centerOnSelection(); this.lastGroup = k; this.lastGroupT = now; this.select(g); }
      }
      return;
    }
    if (e.ctrlKey || e.metaKey) return;
    const K = k.toUpperCase();
    // command card hotkeys first
    if (this.cardButtons) {
      const b = this.cardButtons.find(b => b && b.key === K);
      if (b) { if (!b.disabled) { this.sfx('click'); b.action(); } else this.sfx('error'); return; }
    }
    if (K === 'H') {
      const hq = this.bById.get(this.snap.p[this.myId].hq);
      if (hq) { this.select([hq[0]]); this.centerOnSelection(); }
    }
    if (K === 'I') {
      const idle = this.snap.u.filter(u => u[2] === this.myId && UNITS[u[1]].worker && !(u[7] & 3) && !u[8]);
      if (idle.length) { this.idleIdx = ((this.idleIdx || 0) + 1) % idle.length; this.select([idle[this.idleIdx][0]]); this.centerOnSelection(); }
    }
    if (K === 'F') {
      const army = this.snap.u.filter(u => u[2] === this.myId).map(u => u[0]);
      if (army.length) this.select(army);
    }
  }

  setHint(t) { const el = this.$('mode-hint'); el.textContent = t; el.style.display = t ? 'block' : 'none'; }

  onMouseDown(e) {
    this.mouse.x = e.clientX; this.mouse.y = e.clientY;
    this.ensureAudio();
    if (e.button === 1) { e.preventDefault(); this.panning = { x: e.clientX, y: e.clientY }; return; }
    if (e.button === 2) {
      if (this.mode) { this.mode = null; this.setHint(''); return; }
      this.rightClick(e);
      return;
    }
    if (e.button !== 0) return;
    if (this.mode?.kind === 'build') {
      const m = this.mode;
      if (BUILDINGS[m.type].wall || BUILDINGS[m.type].rect) { this.rectDrag = { x: m.tx, y: m.ty, shift: e.shiftKey }; return; }   // placed on mouse-up
      if (!this.canPlace(m.type, m.tx, m.ty)) { this.sfx('error'); this.pushEvent('Cannot build there.', this.myId); return; }
      this.placeBlueprints(m.type, [[m.tx, m.ty]], e.shiftKey);
      if (!e.shiftKey) { this.mode = null; this.setHint(''); }
      return;
    }
    if (this.mode?.kind === 'plant') {
      const p = this.renderer.pick(e.clientX, e.clientY);
      this.plantDrag = { x: Math.floor(p.x), y: Math.floor(p.y), shift: e.shiftKey };
      return;
    }
    if (this.mode?.kind === 'obsidian') {
      const p = this.renderer.pick(e.clientX, e.clientY), tx = Math.floor(p.x), ty = Math.floor(p.y);
      const workers = this.myUnitsSelected().filter(id => UNITS[this.uById.get(id)[1]].worker);
      if (tx < 0 || ty < 0 || tx >= this.N || ty >= this.N || this.map.ground[ty * this.N + tx] !== G.LAVA) { this.sfx('error'); this.pushEvent('Pick a lava tile.', this.myId); return; }
      this.queueMod = e.shiftKey;
      this.send({ c: 'pour', what: 'obsidian', ids: workers, x: tx, y: ty });
      this.queueMod = false;
      this.renderer.orderMarker(tx + 0.5, ty + 0.5, '#7a4aff'); this.sfx('order');
      if (!e.shiftKey) { this.mode = null; this.setHint(''); }
      return;
    }
    if (this.mode?.kind === 'attack') {
      const ids = this.myUnitsSelected();
      const t = this.entityAt(e.clientX, e.clientY);
      if (t && t.owner !== this.myId && t.kind !== 'o') this.send({ c: 'attack', ids, target: t.id });
      else { const p = this.renderer.pick(e.clientX, e.clientY); this.issueMove(p.x, p.y, true); }
      if (!e.shiftKey) { this.mode = null; this.setHint(''); }
      return;
    }
    this.dragging = { x0: e.clientX, y0: e.clientY, x1: e.clientX, y1: e.clientY, shift: e.shiftKey };
  }

  onMouseMove(e) {
    this.mouse.x = e.clientX; this.mouse.y = e.clientY;
    this.mouse.moved = true;
    if (this.panning) {
      this.renderer.pan(e.clientX - this.panning.x, e.clientY - this.panning.y);
      this.panning = { x: e.clientX, y: e.clientY };
    }
    if (this.dragging) {
      this.dragging.x1 = e.clientX; this.dragging.y1 = e.clientY;
      const d = this.dragging, box = this.$('selbox');
      const w = Math.abs(d.x1 - d.x0), h = Math.abs(d.y1 - d.y0);
      if (w > 4 || h > 4) {
        box.style.display = 'block';
        box.style.left = Math.min(d.x0, d.x1) + 'px'; box.style.top = Math.min(d.y0, d.y1) + 'px';
        box.style.width = w + 'px'; box.style.height = h + 'px';
      }
    }
  }

  // The little menu over the Plant button: saplings or wheat
  openPlantPicker(e) {
    this.closePlantPicker();
    const el = document.createElement('div');
    el.id = 'plant-pick';
    el.innerHTML = Object.entries(D.PLANTS).map(([k, p]) => `<div class="pp ${k === (this.plantKind || 'sapling') ? 'on' : ''}" data-k="${k}">${pic(p.icon)} ${p.name}</div>`).join('');
    document.body.appendChild(el);
    const r = e.target.closest('.cmd').getBoundingClientRect();
    el.style.left = r.left + 'px';
    el.style.top = (r.top - el.offsetHeight - 6) + 'px';
    el.addEventListener('click', ev => {
      const p = ev.target.closest('.pp');
      if (!p) return;
      this.plantKind = p.dataset.k; this.sfx('click');
      this.closePlantPicker(); this.cardSig = ''; this.updateCommandCard();
      if (this.mode?.kind === 'plant') this.setHint(`Plant ${D.PLANTS[this.plantKind].name}: drag over an area. Right-click/Esc to cancel.`);
    });
  }
  closePlantPicker() { document.getElementById('plant-pick')?.remove(); }
  // The building block for a build: the player's pick, or its usual block
  matOf(type) { const def = BUILDINGS[type]; return def.generic ? (this.buildMat || def.base) : null; }
  // The menu over a build card: which building block to build it from
  openMatPicker(e, type) {
    this.closePlantPicker();
    const el = document.createElement('div');
    el.id = 'plant-pick';
    const cur = this.matOf(type);
    el.innerHTML = `<div class="pp-head">Building block</div>` + Object.entries(D.MATERIALS).map(([k, m]) => `<div class="pp ${k === cur ? 'on' : ''}" data-k="${k}"><img src="${iconURL(m.item)}"> ${m.name} <span class="pp-sub">${m.hp}× health${m.blast < 1 ? ', ½ blast damage' : ''}</span></div>`).join('');
    document.body.appendChild(el);
    const r = e.target.closest('.cmd').getBoundingClientRect();
    el.style.left = r.left + 'px';
    el.style.top = (r.top - el.offsetHeight - 6) + 'px';
    el.addEventListener('click', ev => {
      const p = ev.target.closest('.pp');
      if (!p) return;
      this.buildMat = p.dataset.k; this.sfx('click');
      this.closePlantPicker(); this.cardSig = ''; this.updateCommandCard();
    });
  }
  plantRect() {
    const a = this.plantDrag;
    if (!a) return null;
    const p = this.renderer.pick(this.mouse.x, this.mouse.y), bx = Math.floor(p.x), by = Math.floor(p.y);
    return { x: Math.min(a.x, bx), y: Math.min(a.y, by), w: Math.min(24, Math.abs(bx - a.x) + 1), h: Math.min(24, Math.abs(by - a.y) + 1) };
  }

  // Place blueprints. Selected mobs start on the first; with Shift, mobs that are busy
  // add it to their task queue (and every extra wall segment queues behind the first).
  placeBlueprints(type, tiles, shift) {
    const workers = this.myUnitsSelected().filter(id => UNITS[this.uById.get(id)[1]].worker);
    tiles.forEach(([x, y], i) => {
      this.queueMod = shift || i > 0;
      this.send({ c: 'build', type, x, y, ids: workers, mat: this.matOf(type) });
    });
    this.queueMod = false;
    if (!workers.length && !this.toldBlueprint) { this.toldBlueprint = true; this.pushEvent('Blueprint placed. Select mobs and right-click it to build it.', -1); }
    this.sfx('build');
  }

  onMouseUp(e) {
    if (e.button === 1) { this.panning = null; return; }
    if (e.button === 0 && this.plantDrag && this.mode?.kind === 'plant') {
      const r = this.plantRect(), a = this.plantDrag;
      this.plantDrag = null;
      const workers = this.myUnitsSelected().filter(id => UNITS[this.uById.get(id)[1]].worker);
      if (!workers.length) { this.sfx('error'); this.pushEvent('Select mobs to plant with.', this.myId); return; }
      this.queueMod = a.shift;
      this.send({ c: 'plant', ids: workers, kind: this.plantKind || 'sapling', x: r.x, y: r.y, w: r.w, h: r.h });
      this.queueMod = false;
      this.renderer.orderMarker(r.x + r.w / 2, r.y + r.h / 2, '#6ad04a'); this.sfx('order');
      if (!e.shiftKey) { this.mode = null; this.setHint(''); }
      return;
    }
    if (e.button === 0 && this.rectDrag && this.mode?.kind === 'build' && BUILDINGS[this.mode.type].rect) {
      // a Roof the size of the dragged rectangle (a plain click gives the default 8x8)
      const r = this.dragRect(), a = this.rectDrag, m = this.mode, def = BUILDINGS[m.type];
      this.rectDrag = null; this.setHint('');
      let { x, y, w, h } = r;
      if (w < def.minSize && h < def.minSize) { w = h = def.size; x = a.x - w / 2; y = a.y - h / 2; }
      if (!this.canPlace(m.type, x, y, w, h)) { this.sfx('error'); this.pushEvent(`A Roof must be ${def.minSize}-${def.maxSize} tiles a side, mostly over land, not over another roof.`, this.myId); return; }
      const need = D.buildCost(m.type, this.matOf(m.type), w, h);
      if (!this.afford(need)) { this.sfx('error'); this.pushEvent(`Not enough: a ${w}×${h} roof needs ${costHTML(need)}.`, this.myId); return; }
      const workers = this.myUnitsSelected().filter(id => UNITS[this.uById.get(id)[1]].worker);
      this.queueMod = a.shift;
      this.send({ c: 'build', type: m.type, x, y, w, h, ids: workers, mat: this.matOf(m.type) });
      this.queueMod = false;
      this.sfx('build');
      if (!e.shiftKey) { this.mode = null; this.setHint(''); }
      return;
    }
    if (e.button === 0 && this.rectDrag && this.mode?.kind === 'build') {
      // a straight line of wall from where the drag started to here (along the longer axis)
      const r = this.dragRect(), m = this.mode, a = this.rectDrag;
      this.rectDrag = null; this.setHint('');
      const tiles = r.tiles;
      const one = D.buildCost(m.type, this.matOf(m.type)), res = this.myP().res;
      const afford = Math.min(...Object.entries(one).map(([k, v]) => Math.floor((res[k] || 0) / v)));
      if (!tiles.length) { this.sfx('error'); this.pushEvent('Cannot build there.', this.myId); return; }
      if (afford < tiles.length) this.pushEvent(`Only enough for ${afford} of ${tiles.length} wall tiles.`, this.myId);
      this.placeBlueprints(m.type, tiles.slice(0, afford), a.shift);
      if (!e.shiftKey) { this.mode = null; this.setHint(''); }
      return;
    }
    if (e.button !== 0 || !this.dragging) return;
    const d = this.dragging;
    this.dragging = null;
    this.$('selbox').style.display = 'none';
    const w = Math.abs(d.x1 - d.x0), h = Math.abs(d.y1 - d.y0);
    if (w > 6 || h > 6) {
      const x0 = Math.min(d.x0, d.x1), x1 = Math.max(d.x0, d.x1), y0 = Math.min(d.y0, d.y1), y1 = Math.max(d.y0, d.y1);
      let ids = [];
      for (const e2 of this.renderer.units.values()) {
        if (e2.owner !== this.myId || !e2.vis) continue;
        const s = this.renderer.toScreen(e2.x, e2.y, e2.dy + e2.m.height * 0.5);
        if (s.x >= x0 && s.x <= x1 && s.y >= y0 && s.y <= y1) ids.push(e2.id);
      }
      // prefer army over workers
      const army = ids.filter(id => !UNITS[this.uById.get(id)?.[1]]?.worker);
      if (army.length && army.length < ids.length) ids = army;
      if (d.shift) ids = [...new Set([...this.selection.filter(id => this.uById.has(id)), ...ids])];
      if (ids.length) this.select(ids); else if (!d.shift) this.select([]);
      return;
    }
    // click select
    const t = this.entityAt(e.clientX, e.clientY);
    const now = performance.now();
    const dbl = now - this.lastClick < 350;
    this.lastClick = now;
    if (!t) { if (!d.shift) this.select([]); return; }
    if (t.kind === 'o') { this.select([]); this.selectedObj = t.key; this.renderer.lookAt(this.snap.o[t.key].x, this.snap.o[t.key].y); return; }
    if (t.kind === 'u' && t.owner === this.myId && dbl) {
      // select all of this type on screen
      const type = this.uById.get(t.id)[1];
      const ids = [];
      for (const e2 of this.renderer.units.values()) {
        if (e2.owner !== this.myId || e2.type !== type) continue;
        const s = this.renderer.toScreen(e2.x, e2.y, e2.dy);
        if (s.x >= 0 && s.y >= 0 && s.x <= window.innerWidth && s.y <= window.innerHeight) ids.push(e2.id);
      }
      this.select(ids);
      return;
    }
    if (d.shift && t.kind === 'u' && t.owner === this.myId) {
      const sel = this.selection.filter(id => this.uById.get(id)?.[2] === this.myId);
      const i = sel.indexOf(t.id);
      if (i >= 0) sel.splice(i, 1); else sel.push(t.id);
      this.select(sel);
      return;
    }
    this.select([t.id]);
  }

  select(ids) {
    this.selection = ids;
    this.selectedObj = null;
    this.renderer.selected = new Set(ids);
    if (ids.length) this.sfx('select');
    this.uiTimer = 0;
    if (this.snap) this.cardButtons = this.commandButtons();
  }

  myUnitsSelected() {
    return this.selection.filter(id => this.uById.get(id)?.[2] === this.myId);
  }

  // find what is under the cursor: units (screen-space), objectives, buildings (raycast)
  entityAt(mx, my, roofsClear = false) {
    let best = null, bd = Infinity;
    for (const e of this.renderer.units.values()) {
      if (!e.vis) continue;
      const big = UNITS[e.type].big;
      const s = this.renderer.toScreen(e.x, e.y, e.dy + e.m.height * 0.5);
      const zoomK = 13 / this.renderer.viewSize;
      const r = (big ? 34 : 18) * zoomK + 6;
      const d = Math.hypot(s.x - mx, s.y - my);
      if (d < r && d < bd) { bd = d; best = { kind: 'u', id: e.id, owner: e.owner }; }
    }
    if (best) return best;
    for (const k of D.CARRY_KEYS) {
      const o = this.renderer.obj[k];
      if (!o.g.visible) continue;
      const p = o.g.position;
      const s = this.renderer.toScreen(p.x, p.z, p.y + 0.25);
      if (Math.hypot(s.x - mx, s.y - my) < 22) return { kind: 'o', key: k };
    }
    const bid = this.renderer.pickBuilding(mx, my);
    const isRoof = id => this.bById.has(id) && BUILDINGS[this.bById.get(id)[1]].roof;
    if (bid && this.bById.has(bid) && !isRoof(bid)) return { kind: 'b', id: bid, owner: this.bById.get(bid)[2] };
    // fall back to footprint under the ground point (this also finds buildings under a roof)
    const p = this.renderer.pick(mx, my);
    const tx = Math.floor(p.x), ty = Math.floor(p.y);
    if (tx >= 0 && ty >= 0 && tx < this.N && ty < this.N) {
      const id = this.occ[ty * this.N + tx];
      if (id && this.bById.has(id)) return { kind: 'b', id, owner: this.bById.get(id)[2] };
    }
    // a roof itself: selectable, but a finished one is see-through for orders
    if (bid && isRoof(bid) && !(roofsClear && this.bById.get(bid)[7] >= 1)) return { kind: 'b', id: bid, owner: this.bById.get(bid)[2] };
    // a roof blueprint (no blocks up yet, so there's nothing to hit): the ground inside its outline
    if (tx >= 0 && ty >= 0 && tx < this.N && ty < this.N) for (const b of this.snap.b) {
      if (!BUILDINGS[b[1]].roof || (roofsClear && b[7] >= 1)) continue;
      if (tx >= b[3] && tx < b[3] + (b[20] || 8) && ty >= b[4] && ty < b[4] + (b[21] || 8)) return { kind: 'b', id: b[0], owner: b[2] };
    }
    return null;
  }

  // a village cat or Iron Golem under the cursor (they aren't anyone's units)
  critterAt(mx, my) {
    const R = this.renderer, zoomK = 13 / R.viewSize;
    let best = null, bd = Infinity;
    for (const g of (R.golems || new Map()).values()) {
      const s = R.toScreen(g.x, g.y, R.groundY(g.x, g.y) + 1.2), d = Math.hypot(s.x - mx, s.y - my);
      if (d < 36 * zoomK + 8 && d < bd) { bd = d; best = { kind: 'golem', id: g.id, x: g.x, y: g.y }; }
    }
    for (const c of R.cats || []) {
      if (!c.root.visible || c.id === undefined) continue;
      const s = R.toScreen(c.x, c.y, c.gy + 0.25), d = Math.hypot(s.x - mx, s.y - my);
      if (d < 16 * zoomK + 8 && d < bd) { bd = d; best = { kind: 'cat', id: c.id, x: c.x, y: c.y }; }
    }
    return best;
  }

  rightClick(e) {
    this.queueMod = !!e.shiftKey;
    try { this.rightClickInner(e); } finally { this.queueMod = false; }
  }
  rightClickInner(e) {
    if (this.spectator) return;
    const ids = this.myUnitsSelected();
    const t = this.entityAt(e.clientX, e.clientY, true);
    const p = this.renderer.pick(e.clientX, e.clientY);
    if (!ids.length) {
      // rally point for selected own production building
      const b = this.selection.length === 1 && this.bById.get(this.selection[0]);
      if (b && b[2] === this.myId) {
        const tr = this.renderer.pickTree(e.clientX, e.clientY);
        const rx = tr ? tr.x + 0.5 : p.x, ry = tr ? tr.y + 0.5 : p.y;
        this.send({ c: 'rally', bid: b[0], x: rx, y: ry }); this.renderer.orderMarker(rx, ry, '#ffffff');
      }
      return;
    }
    const cr = (!t || t.kind === 'b') && this.critterAt(e.clientX, e.clientY);
    if (cr) {
      if (cr.kind === 'cat') { this.send({ c: 'tame', ids, cat: cr.id }); this.renderer.orderMarker(cr.x, cr.y, '#7ed957'); this.sfx('order'); }
      else { this.send({ c: 'attack', ids, target: cr.id }); this.renderer.orderMarker(cr.x, cr.y, '#ff4444'); this.sfx('attack'); }
      return;
    }
    if (t?.kind === 'o') {
      this.send({ c: 'pickup', ids, obj: t.key });
      this.renderer.orderMarker(this.snap.o[t.key].x, this.snap.o[t.key].y, '#ffd84a');
      this.sfx('order');
      return;
    }
    if (t && t.owner !== this.myId && (t.kind === 'u' || t.kind === 'b')) {
      this.send({ c: 'attack', ids, target: t.id });
      const ent = t.kind === 'u' ? this.uById.get(t.id) : this.bById.get(t.id);
      if (ent) this.renderer.orderMarker(t.kind === 'u' ? ent[3] : ent[3] + BUILDINGS[ent[1]].size / 2, t.kind === 'u' ? ent[4] : ent[4] + BUILDINGS[ent[1]].size / 2, '#ff4444');
      this.sfx('attack');
      return;
    }
    // portals: anyone's Nether Portal, the stronghold's End portal, the End's exit portal
    if (t?.kind === 'b' && BUILDINGS[this.bById.get(t.id)[1]].portal && this.bById.get(t.id)[7] >= 1) {
      this.send({ c: 'travel', ids, bid: t.id }); this.sfx('order');
      const b = this.bById.get(t.id); this.renderer.orderMarker(b[3] + 1, b[4] + 1, '#c45cff');
      return;
    }
    {
      const gx = Math.floor(p.x), gy = Math.floor(p.y);
      const blk = gx >= 0 && gy >= 0 && gx < this.N && gy < this.N ? this.map.block[gy * this.N + gx] : 0;
      if (blk === 6 || blk === 5) {
        const gate = blk === 6 ? 'stronghold' : 'exit';
        if (gate === 'stronghold' && !this.snap.gates?.stronghold) this.pushEvent(`The End portal needs 12 Eyes of Ender (${D.costText(D.EYES_COST)}). Your units will fill it if you can afford it.`, -1);
        this.send({ c: 'travel', ids, gate }); this.sfx('order');
        this.renderer.orderMarker(p.x, p.y, '#c45cff');
        return;
      }
    }
    const workers = ids.filter(id => UNITS[this.uById.get(id)[1]].worker);
    if (t?.kind === 'b' && t.owner === this.myId) {
      const b = this.bById.get(t.id);
      if (b[7] < 1 && workers.length) { this.send({ c: 'assist', ids: workers, target: t.id }); this.sfx('order'); return; }
      const bd = BUILDINGS[b[1]];
      if ((bd.mine || bd.cobblegen) && workers.length) {
        this.send({ c: 'work', ids: workers, bid: b[0] });
        this.renderer.orderMarker(b[3] + bd.size / 2, b[4] + bd.size / 2, '#ffd84a');
        this.sfx('order');
        return;
      }
    }
    // a tree: clicking its leaves (or trunk) sends the workers to chop it all down
    const tree = workers.length ? this.renderer.pickTree(e.clientX, e.clientY) : null;
    if (tree) {
      this.send({ c: 'gather', ids: workers, x: tree.x, y: tree.y });
      const others = ids.filter(id => !workers.includes(id));
      if (others.length) this.send({ c: 'move', ids: others, x: tree.x + 0.5, y: tree.y + 0.5 });
      this.renderer.orderMarker(tree.x + 0.5, tree.y + 0.5, '#ffd84a');
      this.sfx('order');
      return;
    }
    const tx = Math.floor(p.x), ty = Math.floor(p.y);
    if (workers.length && tx >= 0 && ty >= 0 && tx < this.N && ty < this.N && this.map.ground[ty * this.N + tx] === G.LAVA) {
      if (!this.has('buckets')) { this.sfx('error'); this.pushEvent('Research Buckets (Tools & Armor) to fill lava buckets.', this.myId); return; }
      this.send({ c: 'pour', what: 'lava', ids: workers, x: tx, y: ty });
      this.renderer.orderMarker(tx + 0.5, ty + 0.5, '#ff8a2a');
      this.sfx('order');
      return;
    }
    // any water (the ocean too), and nobody selected is in a boat: fill water buckets at the nearest shore
    if (workers.length && tx >= 0 && ty >= 0 && tx < this.N && ty < this.N && this.map.ground[ty * this.N + tx] === G.WATER
        && !workers.some(id => this.uById.get(id)[7] & 512)) {
      if (!this.has('buckets')) { this.sfx('error'); this.pushEvent('Research Buckets (Tools & Armor) to fill water buckets.', this.myId); return; }
      this.send({ c: 'pour', what: 'water', ids: workers, x: tx, y: ty });
      this.renderer.orderMarker(tx + 0.5, ty + 0.5, '#4aa8ff');
      this.sfx('order');
      return;
    }
    // items a blast left on the ground: carry them home
    const pile = workers.length && (this.snap.piles || []).find(q => Math.hypot(q[1] - p.x, q[2] - p.y) < 0.9);
    if (pile) {
      this.send({ c: 'haul', ids: workers, x: Math.floor(pile[1]), y: Math.floor(pile[2]) });
      this.renderer.orderMarker(pile[1], pile[2], '#ffd84a'); this.sfx('order');
      return;
    }
    if (workers.length && tx >= 0 && ty >= 0 && tx < this.N && ty < this.N && D.NODES[this.map.res[ty * this.N + tx]]) {
      this.send({ c: 'gather', ids: workers, x: tx, y: ty });
      const others = ids.filter(id => !workers.includes(id));
      if (others.length) this.send({ c: 'move', ids: others, x: p.x, y: p.y });
      this.renderer.orderMarker(tx + 0.5, ty + 0.5, '#ffd84a');
      this.sfx('order');
      return;
    }
    this.issueMove(p.x, p.y, false);
  }

  issueMove(x, y, attack) {
    const ids = this.myUnitsSelected();
    if (!ids.length) return;
    this.send({ c: 'move', ids, x, y, attack });
    this.renderer.orderMarker(x, y, attack ? '#ff6644' : '#44ff44');
    this.sfx('order');
  }

  centerOnSelection() {
    let x = 0, y = 0, n = 0;
    for (const id of this.selection) {
      const u = this.uById.get(id);
      if (u) { x += u[3]; y += u[4]; n++; continue; }
      const b = this.bById.get(id);
      if (b) { const s = (b[20] || BUILDINGS[b[1]].size); x += b[3] + s / 2; y += b[4] + s / 2; n++; }
    }
    if (!n) {
      const hq = this.bById.get(this.snap.p[this.myId].hq);
      if (hq) { x = hq[3] + 0.5; y = hq[4] + 0.5; n = 1; }
    }
    if (n) this.renderer.lookAt(x / n, y / n);
  }

  // -------------------------------------------------------------------------
  // HUD
  // -------------------------------------------------------------------------
  setText(id, v) { const el = this.$(id); const s = String(v); if (el.textContent !== s) el.textContent = s; }

  initInventory() {
    const el = this.$('inventory');
    el.querySelectorAll('.inv-tab').forEach(t => t.addEventListener('click', () => {
      this.invTab = t.dataset.tab;
      el.querySelectorAll('.inv-tab').forEach(x => x.classList.toggle('on', x === t));
      this.invSig = '';
      this.updateInventory();
    }));
  }

  updateInventory() {
    const p = this.myP();
    const r = p.res || {};
    let items = D.ITEM_ORDER.filter(k => !D.ITEMS[k].faction || D.ITEMS[k].faction === this.me.faction || (r[k] || 0) > 0);
    if (this.invTab !== 'all') items = items.filter(k => (r[k] || 0) > 0 || !FARM_DROPS.has(k));
    if (this.invTab === 'all') items = items.filter(k => (r[k] || 0) > 0).sort((a, b) => (r[b] || 0) - (r[a] || 0));
    else items = items.filter(k => D.ITEMS[k].cat === this.invTab);
    const sig = this.invTab + items.map(k => k + (r[k] || 0)).join(',') + '|' + Math.floor(p.fuel || 0);
    if (sig === this.invSig) return;
    this.invSig = sig;
    this.setHTML('inv-list', items.map(k => `<div class="inv-row${(r[k] || 0) === 0 ? ' zero' : ''}" title="${D.ITEMS[k].name}${D.ITEMS[k].desc ? ' — ' + D.ITEMS[k].desc : ''}">
      ${ico(k)}<span class="inv-n">${fmtN(r[k] || 0)}</span><span class="inv-name">${D.ITEMS[k].name}</span></div>`).join('') || '<div class="inv-empty">Empty</div>');
    this.setHTML('inv-fuel', `${pic('item:coal')} Fuel: ${Math.floor(p.fuel || 0)} smelts`);
  }

  updateTopBar() {
    this.updateInventory();
    const p = this.myP();
    this.setHTML('weather', this.snap.rain ? pic('item:water_bucket') + ' Rain' : '');
    const gt = Math.floor(this.snap.time);
    this.setText('gametime', `${Math.floor(gt / 60)}:${String(gt % 60).padStart(2, '0')}`);
  }

  holderOf(key) {
    const o = this.snap.o[key];
    if (OBJECTIVES[key].kind === 'carry') {
      if (o.h) { const u = this.uById.get(o.h); return u ? u[2] : -1; }
      return o.s;
    }
    if (key === 'beacon') return o.t >= 4 && o.done ? o.o : -1;
    return o.o;
  }

  updateVP() {
    const S = this.snap;
    let html = '';
    for (const k of D.OBJ_ORDER) {
      const def = OBJECTIVES[k], o = S.o[k];
      const h = this.holderOf(k);
      let status = '';
      if (def.kind === 'build') { /* handled below */ }
      else if (def.kind === 'carry') {
        if (o.h) { const u = this.uById.get(o.h); status = u ? `carried by <b style="color:${this.players[u[2]].color}">${esc(this.players[u[2]].name)}</b>` : 'carried'; }
        else if (o.s >= 0) status = `stored at <b style="color:${this.players[o.s].color}">${esc(this.players[o.s].name)}</b>'s home`;
        else status = '<i>unclaimed</i>';
      } else {
        const own = o.o >= 0 ? `<b style="color:${this.players[o.o].color}">${esc(this.players[o.o].name)}</b>` : '<i>neutral</i>';
        status = own;
        if (o.c >= 0 && o.cp > 0) status += ` · <span style="color:${this.players[o.c].color}">capturing ${Math.floor(o.cp)}%</span>`;
        if (o.ct) status += ' · <span class="contested">contested</span>';
      }
      if (k === 'beacon') {
        status = o.b ? `built by <b style="color:${this.players[o.o].color}">${esc(this.players[o.o].name)}</b> · Lv ${o.t}/4${o.done ? '' : ' (building)'}` : '<i>not built</i>';
        const st = S.o.star;
        status += st.u ? '' : st.s >= 0 ? ` · ${pic('item:nether_star')} at <b style="color:${this.players[st.s].color}">${esc(this.players[st.s].name)}</b>'s home` : st.h ? ' · ' + pic('item:nether_star') + ' being carried' : ' · ' + pic('item:nether_star') + ' in the Nether Fortress';
      }
      if (k === 'egg' && !o.h && o.s < 0) status += S.gates?.stronghold ? ' · End portal lit' : ' · End portal unlit';
      html += `<div class="vp-row ${h >= 0 ? 'held' : ''}" style="${h >= 0 ? `border-color:${this.players[h].color}` : ''}"><span class="vp-icon" data-act="look" data-key="${k}" title="Show on map">${pic(def.icon)}</span><div><div class="vp-name">${def.name}</div><div class="vp-status">${status}</div></div></div>`;
    }
    this.setHTML('vp-objs', html);
    let ph = '';
    S.p.forEach((p, i) => {
      const pl = this.players[i];
      const pips = [...Array(D.VP_TO_WIN).keys()].map(n => `<span class="pip ${n < p.vp ? 'on' : ''}" style="${n < p.vp ? `background:${pl.color}` : ''}"></span>`).join('');
      const timer = p.vt > 0 ? `<span class="vt">${pic('item:clock')} ${Math.ceil(D.VICTORY_HOLD_SECONDS - p.vt)}s</span>` : '';
      ph += `<div class="vp-player ${p.alive ? '' : 'dead'}"><span class="swatch" style="background:${pl.color}"></span><span class="pname">${esc(pl.name)}${i === this.myId ? ' (you)' : ''}${pl.isAI ? ' ' + pic('item:redstone') : ''}</span>${pips}${timer}</div>`;
    });
    this.setHTML('vp-players', ph);
  }
  // Right-hand panel: a mob head for every one of your units, grouped by job
  updateTroops() {
    if (this.spectator) { this.$('troops').style.display = 'none'; return; }
    const JOBS = [['i', 'red_bed', 'Idle'], ['b', 'crafting_table', 'Building'], ['d', 'iron_pickaxe', 'Deconstructing'], ['m', 'iron_ore', 'Mining'], ['g', 'iron_axe', 'Gathering'], ['f', 'iron_sword', 'Fighting'], ['c', 'dragon_egg', 'Carrying'], ['t', 'ender_pearl', 'Travelling'], ['r', 'cat', 'Fleeing a cat'], ['p', 'oak_sapling', 'Planting'], ['w', 'iron_boots', 'Moving']];
    const groups = {};
    let n = 0;
    for (const u of [...this.snap.u, ...this.underground]) {
      if (u[2] !== this.myId) continue;
      n++;
      (groups[u[11] || 'i'] ||= []).push(u);
    }
    const sel = new Set(this.selection);
    let html = '';
    for (const [k, icon, label] of JOBS) {
      const list = groups[k];
      if (!list) continue;
      list.sort((a, b) => a[1].localeCompare(b[1]) || a[0] - b[0]);
      html += `<div class="job-row"><div class="job-name" data-act="job" data-job="${k}" title="Select all ${label.toLowerCase()} mobs"><span>${pic(icon === 'cat' ? 'head:cat' : 'item:' + icon)} ${label}</span><span class="n">${list.length}</span></div><div class="heads">`;
      for (const u of list) {
        const hurt = u[5] < u[6] * 0.5;
        const under = u[7] & 256;
        html += `<img class="head ${sel.has(u[0]) ? 'sel' : ''} ${hurt ? 'hurt' : ''}" src="${headURL(u[1])}" data-act="unit" data-id="${u[0]}" title="${UNITS[u[1]].name} · ${u[5]}/${u[6]} HP${under ? ' · underground' : ''}">`;
      }
      html += '</div></div>';
    }
    if (!n) html = '<div class="troop-empty">No mobs. Your farms make more.</div>';
    this.setHTML('troop-list', html);
    this.setHTML('troop-count', `(${n})`);
  }
  // ---- Research tree ------------------------------------------------------
  toggleTech(open = !this.techOpen) {
    if (this.spectator) open = false;
    this.techOpen = open;
    this.$('tech').classList.toggle('show', open);
    if (open) this.renderTech();
  }
  techNodes() {
    const fac = this.me.faction;
    const list = Object.entries(RESEARCH).filter(([, r]) => r.faction === 'all' || r.faction === fac);
    const depth = k => { const r = RESEARCH[k]; return r.root ? 0 : 1 + depth(r.req); };
    const COL = { gear: -2, fac: 0, magic: 2 };
    return list.map(([k, r]) => {
      if (r.root) return { k, r, x: 0, y: 0 };
      const d = depth(k);
      if (r.side) return { k, r, x: COL[r.path] + r.side, y: -(d - 1) - 0.55 };
      return { k, r, x: COL[r.path], y: -d };
    });
  }
  techState(k) {
    const r = RESEARCH[k];
    if (this.has(k)) return { st: 'own' };
    for (const b of this.snap.b) {
      if (b[2] !== this.myId) continue;
      const i = b[8].indexOf(k);
      if (i === 0) return { st: 'doing', prog: b[9] };
      if (i > 0) return { st: 'queued' };
    }
    if (r.req && !this.has(r.req)) {
      // its prerequisite is being researched: it can queue up behind it
      const after = this.snap.b.find(b => b[2] === this.myId && b[8].includes(r.req));
      if (!after || after[8].length >= 3) return { st: 'locked' };
      return { st: this.afford(r.cost) ? 'ready' : 'poor', after: after[0] };
    }
    return { st: this.afford(r.cost) ? 'ready' : 'poor' };
  }
  renderTech() {
    const nodes = this.techNodes();
    const W = 178, H = 118;
    const minY = Math.min(...nodes.map(n => n.y));
    const px = n => ({ x: (n.x + 2.5) * W, y: (n.y - minY + 1.0) * H });
    const byK = Object.fromEntries(nodes.map(n => [n.k, n]));
    const w = 5 * W, h = (-minY + 1.8) * H;
    let lines = '', html = '';
    for (const n of nodes) {
      if (!n.r.req) continue;
      const a = px(byK[n.r.req]), b = px(n);
      const own = this.has(n.r.req) ? (this.has(n.k) ? 'own' : 'open') : 'shut';
      const my = (a.y + b.y) / 2;
      if (n.r.side) { const sx = a.x + n.r.side * 75, ex = b.x - n.r.side * 75; lines += `<path class="${own}" d="M${sx},${a.y} C${(sx + ex) / 2},${a.y} ${(sx + ex) / 2},${b.y} ${ex},${b.y}"/>`; }
      else lines += `<path class="${own}" d="M${a.x},${a.y - 30} C${a.x},${my} ${b.x},${my} ${b.x},${b.y + 30}"/>`;
    }
    const fac = FACTIONS[this.me.faction];
    for (const [p, info] of Object.entries(D.RESEARCH_PATHS)) {
      const top = nodes.filter(n => n.r.path === p && !n.r.side).reduce((m, n) => Math.min(m, n.y), 0);
      const c = px({ x: { gear: -2, fac: 0, magic: 2 }[p], y: top });
      html += `<div class="tpath ${p}" style="left:${c.x}px;top:${c.y - 78}px">${pic(info.icon)} ${p === 'fac' ? fac.mob : info.name}</div>`;
    }
    for (const n of nodes) {
      const c = px(n), S = this.techState(n.k);
      const cost = Object.entries(n.r.cost).map(([it, v]) => `<span class="tcost ${(this.snap.p[this.myId].res[it] || 0) >= v || S.st === 'own' ? '' : 'short'}"><img src="${iconURL(it)}">${v}</span>`).join('');
      const tag = { own: 'Done', doing: `${Math.round((S.prog || 0) * 100)}%`, queued: 'Queued', locked: pic('item:barrier'), ready: `${n.r.time}s`, poor: `${n.r.time}s` }[S.st];
      html += `<div class="tnode ${S.st} ${n.r.root ? 'root' : ''} ${n.r.path === 'fac' ? 'facnode' : ''} ${this.techHover === n.k ? 'hover' : ''}" data-k="${n.k}" style="left:${c.x}px;top:${c.y}px">
        <div class="ticon">${pic(n.r.icon || 'item:enchanted_book', 'pic big')}</div><div class="tname">${n.r.name}</div>
        <div class="tcosts">${n.r.root ? '' : cost}</div><div class="ttag">${tag}</div>
        ${S.st === 'doing' ? `<div class="tbar"><i style="width:${Math.round((S.prog || 0) * 100)}%"></i></div>` : ''}</div>`;
    }
    const hv = RESEARCH[this.techHover] ? this.techHover : null;
    let info = '<span class="dim">Hover an upgrade to read it. Click one to research it at a Redstone Workshop.</span>';
    if (hv) {
      const r = RESEARCH[hv], S = this.techState(hv);
      const why = { own: '<b class="ok">Researched.</b>', doing: '<b>Researching now…</b>', queued: '<b>Queued.</b>', locked: `<span class="warn">Needs ${RESEARCH[r.req].name} first.</span>`, poor: '<span class="warn">Not enough resources yet.</span>', ready: '<b class="ok">Click to research.</b>' }[S.st];
      info = `<b>${pic(r.icon)} ${r.name}</b> · ${r.root ? '' : `${D.costText(r.cost)} · ${r.time}s · `}${why}<br>${r.desc}`;
    }
    const myLabs = this.snap.b.filter(b => b[2] === this.myId && BUILDINGS[b[1]].lab && b[7] >= 1), labs = myLabs.length;
    if (!labs) info += '<br><span class="warn">You have no Redstone Workshop yet: build one to research.</span>';
    else info += `<br><small>Workshops researching: ${myLabs.filter(b => b[8].some(t => RESEARCH[t])).length} of ${labs}. Each Workshop works on one upgrade at a time, so more Workshops research more at once.</small>`;
    const scale = Math.min(1, (window.innerWidth - 40) / w, (window.innerHeight - 190) / h);
    this.setHTML('tech-tree', `<div style="width:${Math.round(w * scale)}px;height:${Math.round(h * scale)}px"><div class="tcanvas" style="width:${w}px;height:${h}px;transform:scale(${scale.toFixed(3)})"><svg width="${w}" height="${h}">${lines}</svg>${html}</div></div>`);
    this.setHTML('tech-info', info);
  }
  clickTech(k) {
    const r = RESEARCH[k], S = this.techState(k);
    if (!r || r.root) return;
    if (S.st !== 'ready') { this.sfx('error'); return; }
    if (S.after) { this.send({ c: 'research', bid: S.after, type: k }); this.sfx('click'); return; }   // (queues behind its prerequisite)
    const labs = this.snap.b.filter(b => b[2] === this.myId && BUILDINGS[b[1]].lab && b[7] >= 1 && b[8].length < 3).sort((a, b) => a[8].length - b[8].length);
    if (!labs.length) { this.sfx('error'); this.pushEvent(this.snap.b.some(b => b[2] === this.myId && BUILDINGS[b[1]].lab) ? 'Your Redstone Workshops are busy (3 in each queue).' : 'Build a Redstone Workshop to research.', this.myId); return; }
    this.send({ c: 'research', bid: labs[0][0], type: k });
    this.sfx('click');
  }

  setHTML(id, h) { const el = this.$(id); if (el._h !== h) { el.innerHTML = h; el._h = h; } }

  updateSelectionPanel() {
    const sel = this.selection;
    let html = '';
    if (this.selectedObj) {
      const k = this.selectedObj, def = OBJECTIVES[k];
      html = `<div class="sel-single"><div class="portrait">${pic(def.icon, 'pic big')}</div><div class="sel-info"><div class="sel-name">${def.name}</div><div class="sel-desc">${def.desc}</div><div class="sel-desc">Select units and right-click it to ${k === 'sheep' ? 'lead it' : 'pick it up'}. Stored objectives can be stolen by standing next to the owner's HQ.</div></div></div>`;
    } else if (sel.length === 1) {
      const id = sel[0];
      const u = this.uById.get(id);
      const b = this.bById.get(id);
      if (u) {
        const def = UNITS[u[1]], pl = this.players[u[2]];
        const carryKey = D.CARRY_KEYS.find(k => this.snap.o[k]?.h === id);
        const stats = def.explode ? `${pic('item:gunpowder')} up to ${7 * 2 * def.explode.power + 1} blast (${def.explode.power * 2} blocks)` : `${pic('item:iron_sword')} ${def.dmg}`;
        html = `<div class="sel-single"><div class="portrait" style="border-color:${pl.color}">${ICONS[u[1]]}</div><div class="sel-info">
          <div class="sel-name">${def.name} <span class="owner" style="color:${pl.color}">${esc(pl.name)}</span></div>
          ${hpBar(u[5], u[6])}
          <div class="sel-stats">${stats} · ${pic('item:iron_boots')} ${def.speed}${def.sunproof ? ' · ' + pic('item:iron_helmet') + 'sunproof' : ''}${def.flying ? ' · ' + pic('item:feather') + 'flying' : ''}${def.blink ? ' · ' + pic('item:ender_pearl') + 'blink' : ''}${u[7] & 512 ? ' · ' + pic('item:oak_boat') + 'boat' : ''}</div>
          <div class="sel-desc">${def.desc}</div>
          ${u[8] ? `<div class="sel-desc">Carrying: <img class="ico" src="${iconURL(u[8])}"> ${D.ITEMS[u[8]]?.name || u[8]}</div>` : ''}
          ${carryKey ? `<div class="sel-desc carry">Holding the ${pic(OBJECTIVES[carryKey].icon)} ${OBJECTIVES[carryKey].name}! Bring it to your home Storage Pile.</div>` : ''}
          ${u[10] > 0 ? `<div class="sel-desc carry">Stealing… ${u[10].toFixed(1)}s</div>` : ''}
        </div></div>`;
      } else if (b) {
        const def = BUILDINGS[b[1]], pl = this.players[b[2]];
        let q = '';
        if (b[17]) q = `<div class="sel-desc">Deconstructing: ${Math.round(b[7] * b[18])}/${b[18]} blocks left.</div>`;
        else if (b[7] < 1) q = `<div class="sel-desc">Under construction: ${Math.round(b[7] * b[18])}/${b[18]} blocks placed${b[2] === this.myId ? (b[19] ? ` · ${pic('head:faction')} ${b[19]} mob${b[19] > 1 ? 's' : ''} building` : ' · <span class="warn">nobody is building it: select mobs and right-click it</span>') : ''}</div>`;
        else if (b[8].length) {
          q = `<div class="queue">${b[8].map((t, i) => `<div class="qitem" title="${(UNITS[t] || RESEARCH[t]).name}">${iconOf(t)}${i === 0 ? `<div class="qbar" style="width:${b[9] * 100}%"></div>` : ''}</div>`).join('')}</div>`;
        }
        const extras = [];
        if (b[0] === this.snap.p[b[2]].hq) extras.push(pic('item:red_bed') + ' home: victory items are stored here');
        if (def.crafts && b[7] >= 1) extras.push(`${ico('oak_log')}→${ico('oak_planks')} every ${def.crafts}s`);
        if (def.smelts && b[7] >= 1) extras.push(`${pic('item:furnace_lit')} ${b[12] === 'auto' ? 'Auto' : b[12]}: ${SMELT_STATUS[b[13]] || (D.SMELT[b[13]] ? 'smelting ' + D.ITEMS[D.SMELT[b[13]].input].name : 'warming up')}`);
        if (def.mine && b[7] >= 1) {
          const m = b[15];
          if (!m || m[0] < 0) extras.push('<span class="warn">Mined out: every reachable chunk is 100% mined</span>');
          else {
            const cn = this.map.cn, ci = m[0];
            extras.push(`${pic('item:iron_pickaxe')} Working chunk ${ci % cn},${(ci / cn) | 0}: <b>${this.chunkPct[ci]}%</b> mined${this.chunkPct[ci] >= 50 ? ' (deep layer)' : ''}`);
            extras.push(m[1] ? `${pic('item:rail')} tunnel ${m[1]} chunk${m[1] > 1 ? 's' : ''} long (~${m[1] * D.CHUNK * 2} blocks)` : pic('item:rail') + ' digging under the shaft');
            extras.push(`${pic('head:faction')} ${m[3]} miner${m[3] === 1 ? '' : 's'}`);
            if (this.me.faction === 'creeper') extras.push(`${pic('item:tnt')} ${m[2]} loose drops waiting for haulers`);
          }
        }
        if (def.cobblegen && b[7] >= 1) extras.push(`${ico('cobblestone')} endless cobblestone, 2 miners at a time`);
      if (def.farm && b[7] >= 1) {
          const f = b[14];
          extras.push(f ? `${pic('head:faction')} ${f[1]} spawned · ${f[2]} joined you${f[3] ? ` · <span class="warn">mob cap reached (${D.POP_CAP}): new mobs are killed for drops</span>` : ''}` : pic('head:faction') + ' warming up');
          if (b[2] === this.myId) extras.push(b[10] ? pic('item:banner') + ' rally set: new mobs go to work there' : pic('item:banner') + ' right-click a tree, sand, a mine, a building site or an enemy to send new mobs to work there')
        }
        if (def.tower) extras.push(`${pic('item:bow')} ${def.tower.dmg} dmg (+60% with ${ico('arrow')}), range ${def.tower.range}`);
        if (def.hqArrows) extras.push(`${pic('item:bow')} shoots while you have ${ico('arrow')}`);
        html = `<div class="sel-single"><div class="portrait" style="border-color:${pl.color}">${ICONS[b[1]]}</div><div class="sel-info">
          <div class="sel-name">${def.name} <span class="owner" style="color:${pl.color}">${esc(pl.name)}</span></div>
          ${hpBar(b[5], b[6])}
          <div class="sel-stats">${extras.join(' · ')}</div>
          <div class="sel-desc">${def.desc}</div>${q}</div></div>`;
      }
    } else if (sel.length > 1) {
      html = `<div class="sel-multi">${sel.slice(0, 32).map(id => {
        const u = this.uById.get(id); if (!u) return '';
        const f = u[5] / u[6];
        return `<div class="mini-unit" data-id="${id}" title="${UNITS[u[1]].name}">${ICONS[u[1]]}<div class="mini-hp" style="width:${f * 100}%;background:${f > 0.5 ? '#4d4' : f > 0.25 ? '#ec2' : '#e32'}"></div></div>`;
      }).join('')}${sel.length > 32 ? `<div class="more">+${sel.length - 32}</div>` : ''}</div>`;
    } else {
      html = `<div class="sel-empty"><div class="fac-title" style="color:${this.me.color}">${this.fac.name}</div><div class="sel-desc">${this.fac.traits.map(t => '• ' + t).join('<br>')}</div></div>`;
    }
    this.setHTML('sel-panel', html);
    const panel = this.$('sel-panel');
    if (!panel._bound) {
      panel._bound = true;
      panel.addEventListener('click', e => {
        const m = e.target.closest('.mini-unit');
        if (m) { if (e.shiftKey) this.select(this.selection.filter(i => i !== +m.dataset.id)); else this.select([+m.dataset.id]); }
      });
    }
  }

  // Build the list of command-card buttons for the current selection.
  // The building selected (one of mine), if any: its card replaces the build bar
  selectedOwnBuilding() {
    if (this.selection.length !== 1) return null;
    const b = this.bById.get(this.selection[0]);
    return b && b[2] === this.myId ? b : null;
  }
  commandButtons() {
    const btns = [];
    if (this.spectator) return btns;
    const P = this.myP();
    const mine = this.myUnitsSelected().map(id => this.uById.get(id));
    const costTip = c => costHTML(c, P.res);
    if (!this.selectedOwnBuilding()) {
      const tab = D.BUILD_TABS.find(t => t.id === this.buildTab) || D.BUILD_TABS[0];
      // the Orders tab: everything selected mobs can be told to do
      if (tab.orders) {
        const workers = mine.filter(u => UNITS[u[1]].worker);
        const pk = D.PLANTS[this.plantKind || 'sapling'];
        btns.push({ unit: true, icon: pic(pk.icon), label: `Plant: ${pk.name}`, disabled: !workers.length,
          tip: `<b>Plant ${pk.name}</b><br>Then drag over an area: the selected mobs plant every free grass or dirt tile in it. ${pk.desc}<br><i>Right-click this button to choose what to plant.</i>${workers.length ? '' : '<br><span class="warn">Select mobs first.</span>'}`,
          action: () => { this.mode = { kind: 'plant' }; this.setHint(`Plant ${pk.name}: drag over an area. Right-click/Esc to cancel.`); },
          rc: e => this.openPlantPicker(e) });
        if (!mine.length) btns.push({ unit: true, icon: pic('item:iron_sword'), label: 'Attack-move', disabled: true, tip: '<b>Attack-move</b><br><span class="warn">Select mobs first.</span>' });
      }
      if (tab.orders && mine.length) {
        const noBoat = mine.filter(u => !(u[7] & 512));
        if (noBoat.length) {
          const cost = { oak_planks: D.BOAT_COST.oak_planks * noBoat.length };
          btns.push({ unit: true, icon: pic('item:oak_boat'), label: 'Boats', cost, disabled: !this.afford(D.BOAT_COST),
            tip: `<b>Craft boats</b> [B]<br>${costTip(cost)} (5 planks each)<br>Units with a boat can cross water, the only way onto Mooshroom Island. They keep the boat.`,
            action: () => this.send({ c: 'boat', ids: noBoat.map(u => u[0]) }) });
        }
        btns.push({ unit: true, icon: pic('item:iron_sword'), label: 'Attack-move', tip: '<b>Attack-move</b> [A]<br>Move, fighting anything on the way.', action: () => { this.mode = { kind: 'attack' }; this.setHint('Attack-move: left-click a target or ground'); } });
        if (this.has('buckets') && mine.some(u => UNITS[u[1]].worker)) btns.push({ unit: true, icon: pic('item:water_bucket'), label: 'Make Obsidian', tip: '<b>Make Obsidian</b><br>Then left-click lava: workers pour water on it, casting each lava tile into 1 Obsidian (it cools to stone). Right-clicking lava fills lava buckets instead.', action: () => { this.mode = { kind: 'obsidian' }; this.setHint('Make Obsidian: left-click lava'); } });
        btns.push({ unit: true, icon: pic('item:barrier'), label: 'Stop', tip: '<b>Stop</b> [S]', action: () => this.send({ c: 'stop', ids: mine.map(u => u[0]) }) });
        if (mine.some(u => UNITS[u[1]].explode)) btns.push({ unit: true, icon: pic('item:tnt'), label: 'Detonate', tip: '<b>Detonate</b> [D]<br>Selected creepers explode immediately.', action: () => this.send({ c: 'detonate', ids: mine.map(u => u[0]) }) });
      }
      const avail = D.buildingsFor(this.me.faction);
      for (const type of tab.list.filter(t => avail.includes(t))) {
        const def = BUILDINGS[type];
        const locked = (def.req && !this.has(def.req)) || (def.needsStar && this.snap.o.star?.s !== this.myId);
        const maxed = def.limit && this.snap.b.filter(x => x[2] === this.myId && x[1] === type).length >= def.limit;
        const mat = this.matOf(type), cost = D.buildCost(type, mat), M = mat && D.MATERIALS[mat];
        const name = def.wall && M ? `${M.name} Wall` : def.name, label = def.wall ? name : (def.short || def.name);
        btns.push({
          build: true, key: def.hotkey, icon: `<img class="bp" src="${this.renderer.buildingIcon(type, mat)}">`, label, cost, perTile: def.perTile,
          disabled: locked || maxed || !this.afford(cost),
          rc: M ? (e => this.openMatPicker(e, type)) : undefined,
          tip: `<b>${name}</b> [${def.hotkey}]<br>${costTip(cost)}${def.perTile ? ' per tile' : ''}<br>${def.desc}${M ? `<br>Built of <b>${M.name}</b>: ${M.hp}× health${M.blast < 1 ? ', takes half damage from explosions' : ''}. <i>Right-click to change the building block.</i>` : ''}${locked ? `<br><span class="warn">${def.needsStar ? 'Needs the Nether Star stored at your home.' : `Requires research: ${RESEARCH[def.req].name}`}</span>` : ''}${maxed ? `<br><span class="warn">Limit: ${def.limit}</span>` : ''}<br><i>Places a blueprint: select mobs and right-click it to build.</i>`,
          action: () => { this.mode = { kind: 'build', type }; this.setHint(`Placing a ${def.name} blueprint: left-click to place (Shift for several), right-click/Esc to cancel. Then select mobs and right-click it to build.`); },
        });
      }
      return btns;
    }
    if (this.selection.length === 1) {
      const b = this.bById.get(this.selection[0]);
      if (!b || b[2] !== this.myId) return btns;
      const def = BUILDINGS[b[1]];
      const decon = b[17];
      if (decon) {
        btns.push({ key: 'H', icon: '↩️', label: 'Stop', tip: '<b>Stop deconstructing</b> [H]<br>Builders will have to put the removed blocks back before it works again.', action: () => this.send({ c: 'undecon', bid: b[0] }) });
        btns.push({ key: 'J', icon: pic('item:iron_pickaxe'), label: 'More help', tip: '<b>Call more mobs</b> [J]<br>Sends up to 3 more nearby mobs to take it apart.', action: () => this.send({ c: 'deconstruct', bid: b[0] }) });
        return btns;
      }
      const deconBtn = def.noBuild ? null : ({ key: 'H', icon: pic('item:iron_pickaxe'), label: 'Deconstruct',
        tip: `<b>Deconstruct</b> [H]<br>Up to 3 nearby mobs take it apart block by block (${b[18]} blocks). When the last block comes off you get the full cost back: ${costTip(def.cost)}${def.beacon ? '<br>The Nether Star goes back to your home.' : ''}${def.portal ? '<br>Its partner portal breaks too.' : ''}`,
        action: () => this.send({ c: 'deconstruct', bid: b[0] }) });
      if (b[7] < 1) {
        if (deconBtn) btns.push(deconBtn);
        btns.push({ key: 'X', icon: pic('item:barrier'), label: 'Cancel', tip: '<b>Cancel construction</b> [X]<br>Instant, but refunds only 75%. Deconstruct to get everything back.', action: () => this.send({ c: 'cancel', bid: b[0] }) });
        return btns;
      }
      if (def.beacon && (b[16] || 0) < 4) {
        const t = b[16] || 0, cost = D.BEACON_TIERS[t];
        btns.push({ key: 'Q', icon: pic('item:beacon'), label: `Layer ${t + 1}`, cost, disabled: !this.afford(cost),
          tip: `<b>Add pyramid layer ${t + 1}/4</b><br>${costTip(cost)}<br>A beacon with all 4 layers is a FULL BEACON: a victory point.`,
          action: () => this.send({ c: 'beacon', bid: b[0] }) });
      }
      for (const t of def.trains || []) {
        const u = UNITS[t];
        const locked = u.req && !this.has(u.req);
        btns.push({
          key: u.hotkey, icon: ICONS[t], label: u.name, cost: u.cost, disabled: locked || !this.afford(u.cost) || b[8].length >= 5,
          tip: `<b>Train ${u.name}</b> [${u.hotkey}]<br>${costTip(u.cost)} · ${u.supply} supply · ${u.time}s<br>${u.desc}${locked ? `<br><span class="warn">Requires research: ${RESEARCH[u.req].name}</span>` : ''}`,
          action: () => this.send({ c: 'train', bid: b[0], type: t }),
        });
      }
      if (def.hq) {
        for (const [k, ab] of Object.entries(D.HQ_ABILITIES)) {
          if (!RESEARCH[ab.req] || RESEARCH[ab.req].faction !== this.me.faction) continue;
          const cd = P.cd[k] || 0;
          const locked = !this.has(ab.req);
          btns.push({
            key: k === 'horde' ? 'G' : 'G', icon: k === 'horde' ? pic('item:goat_horn') : pic('item:ender_pearl'), label: ab.name, disabled: locked || cd > 0,
            tip: `<b>${ab.name}</b> [G]<br>${ab.desc}<br>Cooldown ${ab.cd}s${cd > 0 ? ` (${Math.ceil(cd)}s left)` : ''}${locked ? `<br><span class="warn">Requires research: ${RESEARCH[ab.req].name}</span>` : ''}`,
            action: () => this.send({ c: 'ability', key: k }),
          });
        }
      }
      if (def.farm && b[7] >= 1) {
        const mode = b[14] ? b[14][0] : 'recruit';
        const own = Object.keys(D.FARM_RECRUITS[this.me.faction]).map(m => D.MOB_NAMES[m] + 's').join(' and ');
        btns.push({ key: 'V', icon: pic('head:faction'), label: 'Recruit', active: mode === 'recruit',
          tip: `<b>Recruit</b> [V]<br>${own} spawned here join your army while you have supply (any extra are killed for drops). Other mobs are always killed for their drops.`,
          action: () => this.send({ c: 'farmmode', bid: b[0], m: 'recruit' }) });
        btns.push({ key: 'B', icon: pic('item:iron_sword'), label: 'Drops only', active: mode === 'kill',
          tip: '<b>Drops only</b> [B]<br>Kill everything that spawns and keep only the drops.',
          action: () => this.send({ c: 'farmmode', bid: b[0], m: 'kill' }) });
        // which unit the farm makes (some cost extra per mob; a plain one comes out if you can't pay)
        const opts = D.FARM_UNITS[this.me.faction] || [];
        if (opts.length > 1 && def.farm !== 'warped') {
          const cur = (b[14] && b[14][4]) || opts[0];
          opts.forEach((t, k) => {
            const U = D.UNITS[t], locked = U.req && !this.has(U.req);
            btns.push({ key: ['N', 'M', 'C'][k], icon: pic('head:' + t), label: U.name, active: cur === t, disabled: locked,
              tip: `<b>Make ${U.name}s</b><br>${U.farmCost ? costTip(U.farmCost) + ' each (a plain ' + D.UNITS[opts[0]].name + ' if you can\'t pay)<br>' : 'Free.<br>'}${locked ? '<i>Needs ' + D.RESEARCH[U.req].name + ' research.</i><br>' : ''}${U.desc}`,
              action: () => { if (!locked) this.send({ c: 'farmunit', bid: b[0], unit: t }); } });
          });
        }
      }
      if (def.smelts) {
        const opts = [['auto', 'V', pic('item:furnace_lit'), 'Auto', 'Smelts ores first (whatever you have least of). Turns cobblestone into stone only when you have 80+ cobblestone and under 60 stone.'],
          ['iron', 'B', ico('raw_iron'), 'Iron', 'Raw Iron → Iron Ingot'], ['gold', 'N', ico('raw_gold'), 'Gold', 'Raw Gold → Gold Ingot'],
          ['stone', 'M', ico('cobblestone'), 'Stone', 'Cobblestone → Stone'], ['off', 'C', pic('item:barrier'), 'Off', 'Stop smelting.']];
        for (const [r, key, icon, label, desc] of opts) btns.push({
          key, icon, label, active: b[12] === r,
          tip: `<b>Furnace: ${label}</b> [${key}]<br>${desc}<br>Fuel: ${ico('coal')} Coal = ${D.FUEL.coal} smelts, ${ico('oak_planks')} Planks = ${D.FUEL.oak_planks} (only when you have 20+).`,
          action: () => this.send({ c: 'recipe', bid: b[0], r }),
        });
      }
      if (b[8].length) btns.push({ key: 'X', icon: pic('item:barrier'), label: 'Cancel', tip: '<b>Cancel last in queue</b> [X]<br>Full refund.', action: () => this.send({ c: 'cancel', bid: b[0] }) });
      if (def.lab) btns.push({ key: 'T', icon: pic('item:enchanted_book'), label: 'Research Tree',
        tip: '<b>Open the Research Tree</b> [T]<br>Pick upgrades from the tree: the middle path is your mob\'s own.',
        action: () => this.toggleTech(true) });
      if (deconBtn) btns.push(deconBtn);
    }
    return btns;
  }

  updateCommandCard() {
    const btns = this.commandButtons();
    // hotkeys follow the button's position on the card (W A S D pan the camera)
    btns.forEach((b, i) => {
      const key = CARD_KEYS[i] || '';
      b.tip = b.tip.replace(/\[[^\]]{1,3}\]/, key ? `[${key}]` : '');
      b.key = key;
    });
    this.cardButtons = btns;
    const bar = !this.selectedOwnBuilding() && !this.spectator;
    this.$('bottom').classList.toggle('build-bar', bar);
    const avail = D.buildingsFor(this.me.faction);
    this.setHTML('build-tabs', bar ? D.BUILD_TABS.filter(t => t.orders || t.list.some(k => avail.includes(k))).map(t => `<div class="btab ${t.id === (this.buildTab || 'utility') ? 'on' : ''}" data-tab="${t.id}">${pic(t.icon)} ${t.name}</div>`).join('') : '');
    const sig = bar + btns.map(b => b.key + b.label + (b.disabled ? 1 : 0) + b.tip).join('|');
    if (sig === this.cardSig) return;
    this.cardSig = sig;
    const el = this.$('cmd-card');
    const costs = (c, per) => c ? `<div class="cmd-cost">${Object.entries(c).map(([k, v]) => `<span><img src="${iconURL(k)}">${v}${per ? '/tile' : ''}</span>`).join('')}</div>` : '';
    el.innerHTML = btns.map((b, i) => `<div class="cmd ${b.disabled ? 'dis' : ''} ${b.active ? 'on' : ''} ${b.build ? 'bld' : ''} ${b.unit ? 'unit' : ''}" data-idx="${i}" data-tip="${attr(b.tip)}"><div class="cmd-icon">${b.icon}</div><div class="cmd-label">${b.label}</div>${bar && b.cost ? costs(b.cost, b.perTile) : ''}${b.key ? `<div class="cmd-key">${b.key}</div>` : ''}</div>`).join('');
  }

  showTip(html, e) {
    const t = this.$('tooltip');
    t.innerHTML = html; t.style.display = 'block';
    const r = t.getBoundingClientRect();
    t.style.left = Math.min(window.innerWidth - r.width - 8, e.clientX + 12) + 'px';
    t.style.top = (e.clientY - r.height - 12) + 'px';
  }
  hideTip() { this.$('tooltip').style.display = 'none'; }

  pushEvent(text, pid) {
    const el = document.createElement('div');
    el.className = 'ev';
    const color = pid >= 0 && this.players[pid] ? this.players[pid].color : '#fff';
    el.innerHTML = `<span style="color:${color}">■</span> ${esc(text)}`;
    el._t = 8;
    this.$('events').appendChild(el);
    const evs = this.$('events');
    while (evs.children.length > 7) evs.removeChild(evs.firstChild);
    if (/WINS|STOLE|captured|secured|picked up|leading|victory/i.test(text)) this.sfx('event');
  }
  updateEvents(dt) {
    for (const el of [...this.$('events').children]) {
      el._t -= dt;
      if (el._t < 1) el.style.opacity = Math.max(0, el._t);
      if (el._t <= 0) el.remove();
    }
  }

  showGameOver(win, why) {
    this.over = true;
    const p = this.players[win];
    const el = this.$('gameover');
    el.querySelector('.go-title').textContent = win === this.myId ? 'VICTORY!' : 'DEFEAT';
    el.querySelector('.go-sub').innerHTML = `<span style="color:${p.color}">${esc(p.name)}</span> — ${FACTIONS[p.faction].name} wins the match ${why === 'annihilation' ? 'by <b>Total Annihilation</b>: every rival mob and building destroyed' : 'by holding the <b>Dragon Egg</b> for 30 seconds'}.`;
    el.classList.add('show');
    this.sfx(win === this.myId ? 'win' : 'lose');
  }

  // -------------------------------------------------------------------------
  // Minimap
  // -------------------------------------------------------------------------
  buildMinimapBase() {
    const N = this.N;
    const c = this.miniBase = document.createElement('canvas');
    c.width = c.height = N;
    this.minimapDirty = true;
  }
  miniColor(i) {
    const m = this.map;
    let col = MINI_COLORS[m.ground[i]] || '#000';
    const r = m.res[i];
    if (r === D.R.TREE) col = '#2f6b22';
    else if (r === D.R.STONE) col = '#8d8d8d';
    else if (r === D.R.IRON) col = '#d8af93';
    else if (r === D.R.COAL) col = '#2a2a2a';
    else if (r === D.R.GOLD) col = '#f8d830';
    else if (r === D.R.REDSTONE) col = '#e0201a';
    else if (r === D.R.DIAMOND) col = '#6af0e8';
    else if (r === D.R.SAND) col = '#eadfa8';
    else if (r === D.R.BLAZE) col = '#ffb020';
    else if (r === D.R.CHEST) col = '#ffd84a';
    const b = m.block[i];
    if (b) col = b === 7 ? '#2c1316' : b === 8 ? '#1a1518' : b === 9 ? '#140f1f' : b === 10 ? '#8a5a2a' : b === 11 ? '#5a7ad8' : b === 4 ? '#3a8a2a' : '#1a1028';
    const n = parseInt(col.slice(1), 16);
    const g = m.ground[i];
    const shade = g === G.WATER || g === G.LAVA || g === G.VOID ? 1 : 0.85 + m.height[i] * 0.07;
    return [Math.min(255, ((n >> 16) & 255) * shade), Math.min(255, ((n >> 8) & 255) * shade), Math.min(255, (n & 255) * shade)];
  }
  renderMinimapBase() {
    const N = this.N, g = this.miniBase.getContext('2d');
    const img = this.miniImg = g.createImageData(N, N);
    for (let i = 0; i < N * N; i++) {
      const [r, gg, b] = this.miniColor(i);
      img.data[i * 4] = r; img.data[i * 4 + 1] = gg; img.data[i * 4 + 2] = b; img.data[i * 4 + 3] = 255;
    }
    g.putImageData(img, 0, 0);
    this.minimapDirty = false;
  }
  // only repaint the tiles that changed (a tree cut down, a sand pile dug out)
  patchMinimap() {
    const list = this.miniChanged; this.miniChanged = null;
    const N = this.N, g = this.miniBase.getContext('2d');
    for (const i of list) {
      const [r, gg, b] = this.miniColor(i);
      const px = new ImageData(new Uint8ClampedArray([r, gg, b, 255]), 1, 1);
      g.putImageData(px, i % N, (i / N) | 0);
    }
  }
  miniTransform(ctx, size) {
    const Dm = D.DIMS[this.renderer.dim || 'over'];
    const s = size / (Math.max(Dm.w, Dm.h) * Math.SQRT2);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.translate(size / 2, size / 2);
    ctx.rotate(this.renderer.camRot);
    ctx.scale(s, s);
    ctx.translate(-(Dm.x0 + Dm.w / 2), -(Dm.y0 + Dm.h / 2));
  }
  minimapToWorld(e) {
    const cv = this.$('minimap');
    const r = cv.getBoundingClientRect();
    const size = cv.width;
    const px = (e.clientX - r.left) * (size / r.width), py = (e.clientY - r.top) * (size / r.height);
    const ctx = cv.getContext('2d');
    this.miniTransform(ctx, size);
    const inv = ctx.getTransform().invertSelf();
    const p = inv.transformPoint(new DOMPoint(px, py));
    const Dm = D.DIMS[this.renderer.dim || 'over'];
    return { x: Math.max(Dm.x0, Math.min(Dm.x0 + Dm.w, p.x)), y: Math.max(Dm.y0, Math.min(Dm.y0 + Dm.h, p.y)) };
  }
  drawMinimap() {
    if (this.minimapDirty) this.renderMinimapBase();
    else if (this.miniChanged) this.patchMinimap();
    const cv = this.$('minimap');
    const ctx = cv.getContext('2d');
    const size = cv.width;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, size, size);
    this.miniTransform(ctx, size);
    const Dm = D.DIMS[this.renderer.dim || 'over'];
    ctx.save();
    ctx.beginPath(); ctx.rect(Dm.x0, Dm.y0, Dm.w, Dm.h); ctx.clip();
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(this.miniBase, 0, 0);
    // keep dots a few pixels wide however big the dimension is
    const dot = Math.max(1.2, 3 * Math.max(Dm.w, Dm.h) * Math.SQRT2 / size);
    for (const b of this.snap.b) {
      const s = Math.max((b[20] || BUILDINGS[b[1]].size), dot);
      ctx.fillStyle = this.players[b[2]].color;
      ctx.fillRect(b[3], b[4], s, s);
      ctx.strokeStyle = '#000'; ctx.lineWidth = dot * 0.25; ctx.strokeRect(b[3], b[4], s, s);
    }
    for (const u of this.snap.u) {
      if (this.visibleFn && !this.visibleFn(u)) continue;
      ctx.fillStyle = this.players[u[2]].color;
      ctx.fillRect(u[3] - dot / 2, u[4] - dot / 2, dot, dot);
    }
    // objectives
    const blink = (performance.now() / 400 | 0) % 2;
    for (const k of D.OBJ_ORDER) {
      const o = this.snap.o[k];
      if (!o || o.x === undefined || o.u) continue;
      const h = k === 'star' ? -1 : this.holderOf(k);
      ctx.fillStyle = h >= 0 ? this.players[h].color : (blink ? '#ffffff' : '#ffd84a');
      ctx.beginPath(); ctx.arc(o.x, o.y, (OBJECTIVES[k].kind === 'point' ? 2 : 1.3) * dot / 1.2, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = '#000'; ctx.lineWidth = dot * 0.3; ctx.stroke();
    }
    // portals
    ctx.fillStyle = '#c45cff';
    const F = this.map.features;
    for (const g of [F.stronghold, F.endExit]) { ctx.fillRect(g.x - dot, g.y - dot, dot * 2 + 1, dot * 2 + 1); }
    ctx.restore();
    // camera view
    const w = window.innerWidth, hh = window.innerHeight;
    const corners = [[0, 0], [w, 0], [w, hh], [0, hh]].map(([x, y]) => this.renderer.pick(x, y));
    ctx.strokeStyle = '#fff'; ctx.lineWidth = dot * 0.4;
    ctx.beginPath();
    corners.forEach((c, i) => (i ? ctx.lineTo(c.x, c.y) : ctx.moveTo(c.x, c.y)));
    ctx.closePath(); ctx.stroke();
  }

  // -------------------------------------------------------------------------
  // Tiny synthesized sound effects
  // -------------------------------------------------------------------------
  ensureAudio() {
    if (!this.ac) { try { this.ac = new (window.AudioContext || window.webkitAudioContext)(); } catch { this.ac = null; } }
    if (this.ac?.state === 'suspended') this.ac.resume();
  }
  sfx(kind, r = 1) {
    const ac = this.ac;
    if (!ac || localStorage.getItem('mute') === '1') return;
    const now = ac.currentTime;
    const tone = (f, d, type = 'square', vol = 0.05, slide = 0) => {
      const o = ac.createOscillator(), g = ac.createGain();
      o.type = type; o.frequency.setValueAtTime(f, now);
      if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(20, f + slide), now + d);
      g.gain.setValueAtTime(vol, now); g.gain.exponentialRampToValueAtTime(0.0001, now + d);
      o.connect(g).connect(ac.destination); o.start(now); o.stop(now + d);
    };
    if (kind === 'boom') {
      const len = 0.5 + r * 0.1;
      const buf = ac.createBuffer(1, ac.sampleRate * len, ac.sampleRate);
      const d = buf.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / d.length, 2);
      const src = ac.createBufferSource(), g = ac.createGain(), f = ac.createBiquadFilter();
      f.type = 'lowpass'; f.frequency.value = 600;
      g.gain.value = 0.25;
      src.buffer = buf; src.connect(f).connect(g).connect(ac.destination); src.start();
    } else if (kind === 'click') tone(880, 0.05, 'square', 0.03);
    else if (kind === 'select') tone(660, 0.04, 'triangle', 0.04);
    else if (kind === 'order') tone(520, 0.06, 'triangle', 0.05, 200);
    else if (kind === 'attack') tone(300, 0.08, 'sawtooth', 0.04, -100);
    else if (kind === 'error') tone(140, 0.15, 'square', 0.04);
    else if (kind === 'build') tone(220, 0.12, 'triangle', 0.06, 110);
    else if (kind === 'blink') tone(1200, 0.2, 'sine', 0.03, -900);
    else if (kind === 'event') { tone(523, 0.12, 'triangle', 0.05); setTimeout(() => this.ac && tone(784, 0.18, 'triangle', 0.05), 0); }
    else if (kind === 'win') [523, 659, 784, 1046].forEach((f, i) => setTimeout(() => { const o = ac.createOscillator(), g = ac.createGain(); o.type = 'triangle'; o.frequency.value = f; g.gain.setValueAtTime(0.06, ac.currentTime); g.gain.exponentialRampToValueAtTime(0.0001, ac.currentTime + 0.4); o.connect(g).connect(ac.destination); o.start(); o.stop(ac.currentTime + 0.4); }, i * 150));
    else if (kind === 'lose') tone(300, 1, 'sawtooth', 0.05, -220);
  }
}

function hpBar(hp, max) {
  const f = Math.max(0, hp / max);
  return `<div class="hpbar"><div style="width:${f * 100}%;background:${f > 0.5 ? '#4d4' : f > 0.25 ? '#ec2' : '#e32'}"></div><span>${hp} / ${max}</span></div>`;
}
export function esc(s) { return String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }
function attr(s) { return String(s).replace(/"/g, '&quot;'); }
