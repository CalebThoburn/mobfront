// ============================================================================
// Entry point: menus, lobby, host/client game loops.
// ============================================================================
import * as D from './data.js';
import { Sim } from './sim.js';
import { generateMap } from './map.js';
import { AI } from './ai.js';
import { NeuralPolicy } from './nn_policy.js';

// Neural AI (opt-in with ?nn=1 in the address): the trained networks in js/nn/<faction>.json make
// the AI's strategic choices. Missing files fall back to the rule-based AI.
const NN = {};
if (new URLSearchParams(location.search).get('nn') === '1') {
  for (const f of ['zombie', 'creeper', 'ender'])
    fetch(`js/nn/${f}.json`).then(r => r.ok ? r.json() : null).then(j => { if (j) { NN[f] = j; console.log('Neural AI loaded:', f); } }).catch(() => {});
}
const makeAI = (sim, pid) => { const j = NN[sim.players[pid].faction]; return new AI(sim, pid, null, j ? NeuralPolicy.fromJSON(j, false) : null); };
import { Game, esc, costHTML } from './game.js';
import { HostNet, ClientNet, b64, unb64 } from './net.js';
import { faceTex, iconURL, picURL } from './textures.js';

const FACE = { zombie: 'zombie', creeper: 'creeper', ender: 'enderman' };
const faceURL = id => faceTex(FACE[id]).image.toDataURL();

const $ = id => document.getElementById(id);
const FACTION_IDS = ['zombie', 'creeper', 'ender'];
const AI_NAMES = { zombie: 'Rotlord (AI)', creeper: 'Sssteve (AI)', ender: 'Voidwalker (AI)' };

let game = null;
let rafStarted = false;

function show(screen) {
  for (const s of document.querySelectorAll('.screen')) s.classList.toggle('show', s.id === screen);
}
function err(msg) { const e = $('menu-error'); e.textContent = msg; e.style.display = msg ? 'block' : 'none'; }
function playerName() {
  const n = ($('name-input').value || '').trim().slice(0, 16) || 'Player';
  localStorage.setItem('playerName', n);
  return n;
}

// ---------------------------------------------------------------------------
// Faction cards
// ---------------------------------------------------------------------------
function factionCards(container, selected, taken, onPick) {
  container.innerHTML = FACTION_IDS.map(id => {
    const f = D.FACTIONS[id];
    const isTaken = taken.includes(id) && id !== selected;
    return `<div class="fcard ${id === selected ? 'sel' : ''} ${isTaken ? 'taken' : ''}" data-f="${id}" style="--fc:${f.color}">
      <div class="fcard-head"><span class="fcard-mob">${f.mob}</span><span class="fcard-name">${f.name}</span></div>
      <div class="fcard-art" style="background-image:url(${faceURL(id)})"></div>
      <div class="fcard-blurb">${f.blurb}</div>
      <ul>${f.traits.map(t => `<li>${t}</li>`).join('')}</ul>
      <div class="fcard-res">Special item: <img class="ico" src="${iconURL(f.special.item)}"> ${f.special.name}</div>
      ${isTaken ? '<div class="fcard-taken">TAKEN</div>' : ''}
    </div>`;
  }).join('');
  container.onclick = e => {
    const c = e.target.closest('.fcard');
    if (c && !c.classList.contains('taken')) onPick(c.dataset.f);
  };
}

// ---------------------------------------------------------------------------
// Offline vs AI
// ---------------------------------------------------------------------------
let offline = { faction: 'zombie', ais: 2 };
function openSetup() {
  playerName();
  show('setup');
  renderSetup();
}
function renderSetup() {
  factionCards($('setup-factions'), offline.faction, [], f => { offline.faction = f; renderSetup(); });
  for (const b of document.querySelectorAll('[data-ais]')) b.classList.toggle('sel', +b.dataset.ais === offline.ais);
}
function startOffline() {
  const me = { name: playerName(), faction: offline.faction, isAI: false };
  const others = FACTION_IDS.filter(f => f !== offline.faction).slice(0, offline.ais).map(f => ({ name: AI_NAMES[f], faction: f, isAI: true }));
  startHost([me, ...others], null, []);
}

// ---------------------------------------------------------------------------
// Online lobby (host)
// ---------------------------------------------------------------------------
let lobby = null; // host-side: { net, slots, code }
async function hostOnline() {
  err('');
  const name = playerName();
  const net = new HostNet({
    onJoin: (conn, msg) => {
      if (!lobby || lobby.started) { net.send(conn, { k: 'error', text: 'Game already started.' }); setTimeout(() => conn.close(), 300); return; }
      if (lobby.slots.length >= 3) {
        // replace an AI if there is one
        const ai = lobby.slots.findIndex(s => s.isAI);
        if (ai < 0) { net.send(conn, { k: 'error', text: 'Lobby is full.' }); setTimeout(() => conn.close(), 300); return; }
        lobby.slots.splice(ai, 1);
      }
      const taken = lobby.slots.map(s => s.faction);
      const faction = FACTION_IDS.find(f => !taken.includes(f));
      lobby.slots.push({ name: String(msg.name || 'Player').slice(0, 16), faction, isAI: false, conn });
      syncLobby();
    },
    onMessage: (conn, msg) => {
      const idx = lobby?.slots.findIndex(s => s.conn === conn) ?? -1;
      if (!msg) return;
      if (msg.k === 'setFaction' && lobby && !lobby.started && idx >= 0) {
        if (FACTION_IDS.includes(msg.faction) && !lobby.slots.some((s, i) => i !== idx && s.faction === msg.faction)) {
          lobby.slots[idx].faction = msg.faction; syncLobby();
        }
      } else if (msg.k === 'cmd' && hostState && conn._pid !== undefined) {
        hostState.sim.command(conn._pid, msg.cmd);
      } else if (msg.k === 'chat') {
        const pid = conn._pid ?? idx;
        const nm = hostState ? hostState.sim.players[pid]?.name : lobby?.slots[idx]?.name;
        const text = String(msg.text).slice(0, 120);
        if (hostState) hostState.sim.event(`${nm}: ${text}`, pid);
        else lobbyChat(`${nm}: ${text}`);
      }
    },
    onLeave: conn => {
      if (hostState && conn._pid !== undefined) {
        const p = hostState.sim.players[conn._pid];
        if (!p.isAI) {
          p.isAI = true;
          hostState.ais.push(makeAI(hostState.sim, conn._pid));
          hostState.sim.event(`${p.name} disconnected — an AI takes over.`, conn._pid);
        }
        return;
      }
      if (lobby && !lobby.started) {
        const name = lobby.slots.find(s => s.conn === conn)?.name;
        lobby.slots = lobby.slots.filter(s => s.conn !== conn);
        if (name) lobbyChat(`${name} left.`);
        syncLobby();
      }
    },
  });
  $('btn-host').disabled = true;
  $('btn-host').textContent = 'Connecting…';
  try {
    const code = await net.start();
    lobby = { net, code, slots: [{ name, faction: 'zombie', isAI: false, conn: null }], isHost: true, started: false };
    show('lobby');
    $('lobby-code').textContent = code;
    const link = `${location.origin}${location.pathname}?join=${code}`;
    $('lobby-link').value = link;
    $('lobby-host-controls').style.display = 'flex';
    $('lobby-wait').style.display = 'none';
    syncLobby();
  } catch (e) {
    err('Could not create an online room: ' + (e.message || e.type || e));
  } finally {
    $('btn-host').disabled = false;
    $('btn-host').textContent = 'Host Online Game';
  }
}

function lobbyView() {
  return lobby.slots.map(s => ({ name: s.name, faction: s.faction, isAI: s.isAI }));
}
function syncLobby() {
  if (!lobby) return;
  lobby.slots.forEach((s, i) => { if (s.conn) lobby.net.send(s.conn, { k: 'lobby', slots: lobbyView(), you: i, code: lobby.code }); });
  renderLobby(lobbyView(), 0, true);
}
function lobbyChat(t) {
  const el = $('lobby-chat-log');
  el.insertAdjacentHTML('beforeend', `<div>${esc(t)}</div>`);
  el.scrollTop = el.scrollHeight;
  if (lobby?.isHost) lobby.slots.forEach(s => s.conn && lobby.net.send(s.conn, { k: 'lchat', text: t }));
}

function renderLobby(slots, you, isHost) {
  $('lobby-slots').innerHTML = [0, 1, 2].map(i => {
    const s = slots[i];
    if (!s) return `<div class="slot empty">Empty slot${isHost ? ' — share the code, or add an AI' : ''}</div>`;
    const f = D.FACTIONS[s.faction];
    return `<div class="slot" style="--fc:${f.color}"><span class="swatch" style="background:${f.color}"></span><b>${esc(s.name)}</b>${i === you ? ' (you)' : ''}${i === 0 ? ` <img class="pic" src="${picURL('item:golden_helmet')}" title="Host" alt="">` : ''}
      <span class="slot-f">${f.mob} — ${f.name}</span>
      ${isHost && s.isAI ? `<select data-aif="${i}">${FACTION_IDS.map(id => `<option value="${id}" ${id === s.faction ? 'selected' : ''} ${slots.some((o, j) => j !== i && o.faction === id) ? 'disabled' : ''}>${D.FACTIONS[id].mob}</option>`).join('')}</select><button class="mini" data-rm="${i}">Remove</button>` : ''}
    </div>`;
  }).join('');
  const taken = slots.filter((s, i) => i !== you).map(s => s.faction);
  factionCards($('lobby-factions'), slots[you]?.faction, taken, f => {
    if (isHost) { if (!lobby.slots.some((s, i) => i !== 0 && s.faction === f)) { lobby.slots[0].faction = f; syncLobby(); } }
    else clientState?.net.send({ k: 'setFaction', faction: f });
  });
  if (isHost) {
    $('btn-add-ai').disabled = slots.length >= 3;
    $('btn-start').disabled = slots.length < 2;
    $('lobby-slots').onclick = e => {
      const rm = e.target.closest('[data-rm]');
      if (rm) { lobby.slots.splice(+rm.dataset.rm, 1); syncLobby(); }
    };
    $('lobby-slots').onchange = e => {
      const sel = e.target.closest('[data-aif]');
      if (sel) { lobby.slots[+sel.dataset.aif].faction = sel.value; lobby.slots[+sel.dataset.aif].name = AI_NAMES[sel.value]; syncLobby(); }
    };
  }
}

function addAI() {
  if (!lobby || lobby.slots.length >= 3) return;
  const taken = lobby.slots.map(s => s.faction);
  const f = FACTION_IDS.find(x => !taken.includes(x));
  lobby.slots.push({ name: AI_NAMES[f], faction: f, isAI: true, conn: null });
  syncLobby();
}

function startOnline() {
  if (!lobby || lobby.slots.length < 2) return;
  const facs = lobby.slots.map(s => s.faction);
  if (new Set(facs).size !== facs.length) { alert('Each player needs a different faction.'); return; }
  lobby.started = true;
  const players = lobby.slots.map(s => ({ name: s.name, faction: s.faction, isAI: s.isAI }));
  startHost(players, lobby.net, lobby.slots.map(s => s.conn));
}

// ---------------------------------------------------------------------------
// Host game loop
// ---------------------------------------------------------------------------
let hostState = null;
function startHost(players, net, conns) {
  const seed = (Math.random() * 1e9) | 0;
  const sim = new Sim({ seed, players });
  const ais = sim.players.filter(p => p.isAI).map(p => makeAI(sim, p.id));
  const m = sim.map;
  // the map is generated from the seed, identically on every machine, so only the seed travels
  const mapMsg = { seed };
  const pinfo = sim.initData().players;
  conns.forEach((c, i) => {
    if (!c) return;
    c._pid = i;
    net.send(c, { k: 'start', map: mapMsg, players: pinfo, you: i });
  });
  hostState = { sim, ais, net };
  // host renders from its own copy of the map arrays (renderer mutates res)
  const viewMap = { ...m, res: new Uint8Array(m.res) };
  game = new Game({
    container: $('game-root'), map: viewMap, players: pinfo, myId: 0, isHost: true,
    send: cmd => sim.command(0, cmd),
    chat: text => sim.event(`${sim.players[0].name}: ${text}`, 0),
  });
  window.__game = game; window.__sim = sim; window.__host = hostState; window.__AI = AI;
  show('none');
  // fixed-step simulation driven by a worker timer (keeps running in background tabs)
  const buf = { fx: [], ev: [], mc: [], chd: [] };
  let last = performance.now(), acc = 0;
  const step = () => {
    sim.step();
    for (const ai of hostState.ais) ai.update(D.DT);
    const snap = sim.snapshot();
    game.onSnapshot(snap);
    if (net) {
      buf.fx.push(...snap.fx); buf.ev.push(...snap.ev); buf.mc.push(...snap.mc); buf.chd.push(...snap.chd);
      if (sim.tick % D.NET_SNAPSHOT_EVERY === 0) {
        net.broadcast({ ...snap, fx: buf.fx, ev: buf.ev, mc: buf.mc, chd: buf.chd, ch: sim.tick % 200 < D.NET_SNAPSHOT_EVERY ? sim.map.chunks.map(c => c.total ? Math.floor(c.mined / c.total * 100) : 0) : undefined });
        buf.fx = []; buf.ev = []; buf.mc = []; buf.chd = [];
      }
    }
    sim.clearTransient();
  };
  const tick = () => {
    const now = performance.now();
    acc = Math.min(acc + now - last, 1000);
    last = now;
    while (acc >= 1000 / D.TICK_RATE) { acc -= 1000 / D.TICK_RATE; step(); }
  };
  try {
    const w = new Worker(URL.createObjectURL(new Blob(['setInterval(()=>postMessage(0),20)'], { type: 'text/javascript' })));
    w.onmessage = tick;
  } catch {
    setInterval(tick, 20);
  }
  step();
  startRender();
}

// ---------------------------------------------------------------------------
// Client
// ---------------------------------------------------------------------------
let clientState = null;
async function joinOnline() {
  err('');
  const code = $('join-code').value.trim().toUpperCase();
  if (code.length < 4) { err('Enter the 5-letter room code.'); return; }
  const name = playerName();
  const net = new ClientNet({
    onMessage: msg => {
      if (!msg) return;
      if (msg.k === 'lobby') {
        show('lobby');
        $('lobby-code').textContent = msg.code;
        $('lobby-link').value = `${location.origin}${location.pathname}?join=${msg.code}`;
        $('lobby-host-controls').style.display = 'none';
        $('lobby-wait').style.display = 'block';
        clientState.you = msg.you;
        renderLobby(msg.slots, msg.you, false);
      } else if (msg.k === 'lchat') {
        const el = $('lobby-chat-log');
        el.insertAdjacentHTML('beforeend', `<div>${esc(msg.text)}</div>`);
        el.scrollTop = el.scrollHeight;
      } else if (msg.k === 'error') {
        show('menu'); err(msg.text);
      } else if (msg.k === 'start') {
        const map = generateMap(msg.map.seed);
        clientState.started = true;
        game = new Game({
          container: $('game-root'), map, players: msg.players, myId: msg.you, isHost: false,
          send: cmd => net.send({ k: 'cmd', cmd }),
          chat: text => net.send({ k: 'chat', text }),
        });
        window.__game = game;
        show('none');
        startRender();
      } else if (msg.k === 'snap') {
        game?.onSnapshot(msg);
      }
    },
    onClose: () => {
      if (clientState?.started) { $('disconnected').classList.add('show'); }
      else { show('menu'); err('Disconnected from host.'); }
    },
  });
  clientState = { net, started: false };
  $('btn-join').disabled = true;
  $('btn-join').textContent = 'Connecting…';
  try {
    await net.connect(code, name);
  } catch (e) {
    err(e.message || String(e));
    show('menu');
  } finally {
    $('btn-join').disabled = false;
    $('btn-join').textContent = 'Join';
  }
}

// ---------------------------------------------------------------------------
// Render loop
// ---------------------------------------------------------------------------
function startRender() {
  if (rafStarted) return;
  rafStarted = true;
  let last = performance.now();
  const loop = now => {
    const dt = Math.min(0.1, (now - last) / 1000);
    last = now;
    try { game?.frame(dt); } catch (e) { console.error(e); }
    requestAnimationFrame(loop);
  };
  requestAnimationFrame(loop);
}

// ---------------------------------------------------------------------------
// Wire up menus
// ---------------------------------------------------------------------------
function init() {
  $('name-input').value = localStorage.getItem('playerName') || '';
  $('btn-offline').onclick = openSetup;
  $('btn-host').onclick = hostOnline;
  $('btn-join').onclick = joinOnline;
  $('join-code').addEventListener('keydown', e => { if (e.key === 'Enter') joinOnline(); });
  $('btn-setup-back').onclick = () => show('menu');
  $('btn-setup-start').onclick = startOffline;
  for (const b of document.querySelectorAll('[data-ais]')) b.onclick = () => { offline.ais = +b.dataset.ais; renderSetup(); };
  $('btn-add-ai').onclick = addAI;
  $('btn-start').onclick = startOnline;
  $('btn-copy').onclick = () => { navigator.clipboard?.writeText($('lobby-link').value); $('btn-copy').textContent = 'Copied!'; setTimeout(() => ($('btn-copy').textContent = 'Copy invite link'), 1500); };
  $('btn-lobby-leave').onclick = () => location.href = location.pathname;
  $('btn-rules').onclick = () => show('rules');
  $('btn-rules-back').onclick = () => show('menu');
  $('lobby-chat-input').addEventListener('keydown', e => {
    if (e.key !== 'Enter') return;
    const t = e.target.value.trim(); e.target.value = '';
    if (!t) return;
    if (lobby?.isHost) lobbyChat(`${lobby.slots[0].name}: ${t}`);
    else clientState?.net.send({ k: 'chat', text: t });
  });
  for (const b of document.querySelectorAll('.btn-menu')) b.onclick = () => (location.href = location.pathname);
  const mute = $('btn-mute');
  const setMute = () => { const m = localStorage.getItem('mute') === '1'; mute.innerHTML = `<img class="pic" src="${picURL(m ? 'item:barrier' : 'item:music_disc')}" alt="">`; mute.title = m ? 'Unmute' : 'Mute'; };
  setMute();
  mute.onclick = () => { localStorage.setItem('mute', localStorage.getItem('mute') === '1' ? '0' : '1'); setMute(); };

  const params = new URLSearchParams(location.search);
  if (params.get('join')) {
    $('join-code').value = params.get('join').toUpperCase();
    $('join-box').classList.add('highlight');
  }
  for (const im of document.querySelectorAll('img[data-pic]')) im.src = picURL(im.dataset.pic);
  renderRules();
  show('menu');
}

function renderRules() {
  const costs = c => costHTML(c);
  const P = spec => String(spec).startsWith('bld:') ? '' : `<img class="pic" src="${picURL(spec)}" alt="">`;
  let html = '';
  for (const id of FACTION_IDS) {
    const f = D.FACTIONS[id];
    const units = Object.entries(D.UNITS).filter(([, u]) => u.faction === id);
    const blds = Object.entries(D.BUILDINGS).filter(([, b]) => b.faction === id || b.faction === 'all' || b.also?.includes(id));
    const res = Object.entries(D.RESEARCH).filter(([, r]) => r.faction === id || r.faction === 'all');
    html += `<div class="rules-fac" style="--fc:${f.color}"><h3>${f.mob} — ${f.name}</h3><p>${f.blurb}</p><p>Special item: <img class="ico" src="${iconURL(f.special.item)}"> ${f.special.name}</p>
      <h4>Mobs</h4><table>${units.map(([, u]) => `<tr><td>${u.name}</td><td>${P('item:heart')} ${u.hp}</td><td>${u.explode ? P('item:gunpowder') + ' up to ' + (14 * u.explode.power + 1) : P('item:iron_sword') + ' ' + u.dmg}</td><td>${u.desc}</td></tr>`).join('')}</table>
      <h4>Buildings</h4><table>${blds.map(([, b]) => `<tr><td>${b.name}</td><td>${b.cost ? costs(b.cost) : '—'}</td><td>${b.req ? P(D.RESEARCH[b.req].icon) + ' ' + D.RESEARCH[b.req].name : 'Start'}</td><td>${b.desc}</td></tr>`).join('')}</table>
      <h4>Research</h4><table>${res.map(([, r]) => `<tr><td>${r.name}</td><td>${costs(r.cost)}</td><td>${r.req ? 'Needs ' + D.RESEARCH[r.req].name : ''}</td><td>${r.desc}</td></tr>`).join('')}</table></div>`;
  }
  $('rules-factions').innerHTML = html;
}

init();
