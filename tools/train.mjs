// Self-play training for the computer players.
//
// Every strategic choice the AI makes is a number (GENES in js/ai.js). Each faction keeps its own
// population of strategies; every generation they play headless free-for-all games against the
// other two factions' populations (random seats, random maps), and the winners breed. Each faction
// is trained separately, so each learns its own way to play. The best are written to js/ai_tuned.js.
//
//   node tools/train.mjs [--gens 25] [--pop 10] [--games 40] [--workers 9] [--max 2400]
//   node tools/train.mjs --eval [--games 150]     (tuned vs tuned: balance report)
//
import { fork } from 'child_process';
import { writeFileSync, mkdirSync } from 'fs';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';

const HERE = dirname(fileURLToPath(import.meta.url)), ROOT = join(HERE, '..');
const FACS = ['zombie', 'creeper', 'ender'];
const arg = (k, d) => { const i = process.argv.indexOf('--' + k); return i > 0 ? +process.argv[i + 1] : d; };

// ---------------------------------------------------------------- worker: plays one game per job
if (process.argv.includes('--worker')) {
  const { Sim } = await import(join(ROOT, 'js/sim.js'));
  const { AI } = await import(join(ROOT, 'js/ai.js'));
  console.error = () => {};
  process.on('message', ({ id, job }) => {
    const order = job.order;
    const s = new Sim({ seed: job.seed, players: order.map((f, i) => ({ name: f, faction: f, isAI: true })) });
    const ais = s.players.map((p, i) => new AI(s, p.id, job.genomes[order[i]]));
    const steps = job.max * 20;
    let t = 0;
    for (; t < steps && s.winner === null; t++) { s.step(); for (const a of ais) a.update(0.05); s.clearTransient(); }
    const count = pid => [...s.units.values(), ...s.under.values()].filter(u => u.owner === pid).length;
    process.send({ id, res: {
      winner: s.winner === null ? null : order[s.winner], reason: s.winReason || null, time: Math.round(s.time),
      alive: s.players.filter(p => p.alive).map(p => order[p.id]),
      units: Object.fromEntries(order.map((f, i) => [f, count(i)])),
    } });
  });
}

// ---------------------------------------------------------------- pool
function pool(n) {
  const ws = [], waiting = new Map(), queue = [];
  let nextId = 1;
  const free = [];
  const pump = () => { while (free.length && queue.length) { const w = free.pop(), q = queue.shift(); waiting.set(q.id, q); w.send({ id: q.id, job: q.job }); } };
  for (let i = 0; i < n; i++) {
    const w = fork(fileURLToPath(import.meta.url), ['--worker'], { stdio: ['ignore', 'ignore', 'ignore', 'ipc'] });
    w.on('message', ({ id, res }) => { const q = waiting.get(id); waiting.delete(id); free.push(w); q.resolve(res); pump(); });
    ws.push(w); free.push(w);
  }
  return {
    run: job => new Promise(resolve => { queue.push({ id: nextId++, job, resolve }); pump(); }),
    close: () => ws.forEach(w => w.kill()),
  };
}

// ---------------------------------------------------------------- genetics
function mutate(g, GENES, rate = 0.3, sigma = 0.15) {
  const o = { ...g };
  for (const k in GENES) {
    if (Math.random() > rate) continue;
    const [lo, hi] = GENES[k];
    o[k] = Math.min(hi, Math.max(lo, o[k] + (Math.random() + Math.random() + Math.random() - 1.5) * 2 * sigma * (hi - lo)));
  }
  return o;
}
function cross(a, b, GENES) { const o = {}; for (const k in GENES) o[k] = Math.random() < 0.5 ? a[k] : b[k]; return o; }
const shuffle = a => { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
const round = g => Object.fromEntries(Object.entries(g).map(([k, v]) => [k, Math.round(v * 100) / 100]));
// win 1; at the time limit, everyone still standing shares a little; out of the game 0
const score = (res, f) => res.winner === f ? 1 : res.winner === null ? (res.alive.includes(f) ? 0.3 : 0) : (res.alive.includes(f) ? 0.1 : 0);

async function main() {
  const { GENES, DEFAULT_GENOME } = await import(join(ROOT, 'js/ai.js'));
  const { TUNED } = await import(join(ROOT, 'js/ai_tuned.js'));
  const W = arg('workers', 9), MAX = arg('max', 2400), P = pool(W);
  const logDir = join(HERE, 'train-log'); mkdirSync(logDir, { recursive: true });
  const play = (genomes) => P.run({ seed: Math.floor(Math.random() * 1e6), order: shuffle([...FACS]), genomes, max: MAX });

  if (process.argv.includes('--eval')) {
    // balance report: tuned vs tuned, and each tuned faction against the defaults
    const N = arg('games', 150);
    const tuned = Object.fromEntries(FACS.map(f => [f, { ...DEFAULT_GENOME[f], ...(TUNED[f] || {}) }]));
    const report = async (label, genomes, n) => {
      const res = await Promise.all(Array.from({ length: n }, () => play(genomes)));
      const wins = Object.fromEntries(FACS.map(f => [f, res.filter(r => r.winner === f).length]));
      const how = { egg: res.filter(r => r.reason === 'egg').length, annihilation: res.filter(r => r.reason === 'annihilation').length, none: res.filter(r => !r.winner).length };
      const t = res.filter(r => r.winner).map(r => r.time).sort((a, b) => a - b);
      const byFac = Object.fromEntries(FACS.map(f => { const w = res.filter(r => r.winner === f); return [f, { egg: w.filter(r => r.reason === 'egg').length, annihilation: w.filter(r => r.reason === 'annihilation').length, medianTime: w.length ? w.map(r => r.time).sort((a, b) => a - b)[w.length >> 1] : null }]; }));
      const out = { label, games: n, wins, how, byFac, medianTime: t[t.length >> 1] || null, eliminatedFirst: Object.fromEntries(FACS.map(f => [f, res.filter(r => !r.alive.includes(f)).length])) };
      console.log(JSON.stringify(out));
      return out;
    };
    const all = [];
    all.push(await report('tuned vs tuned', tuned, N));
    for (const f of FACS) all.push(await report(`tuned ${f} vs default others`, { ...DEFAULT_GENOME, [f]: tuned[f] }, Math.round(N / 2)));
    all.push(await report('default vs default', DEFAULT_GENOME, Math.round(N / 2)));
    writeFileSync(join(logDir, 'eval.json'), JSON.stringify(all, null, 1));
    P.close();
    return;
  }

  const GENS = arg('gens', 25), POP = arg('pop', 10), GAMES = arg('games', 40), ELITE = Math.max(2, Math.round(POP * 0.4));
  // start from the current tuned (or default) strategy and spread out from it
  const pops = Object.fromEntries(FACS.map(f => {
    const base = { ...DEFAULT_GENOME[f], ...(TUNED[f] || {}) };
    return [f, [base, ...Array.from({ length: POP - 1 }, () => mutate(base, GENES, 0.6, 0.25))].map(g => ({ g, s: [] }))];
  }));
  const history = [];
  for (let gen = 1; gen <= GENS; gen++) {
    const t0 = Date.now();
    for (const f of FACS) for (const m of pops[f]) m.s = [];
    const picks = Object.fromEntries(FACS.map(f => [f, shuffle(Array.from({ length: GAMES }, (_, i) => i % POP))]));
    const res = await Promise.all(Array.from({ length: GAMES }, (_, i) => {
      const chosen = Object.fromEntries(FACS.map(f => [f, pops[f][picks[f][i]]]));
      return play(Object.fromEntries(FACS.map(f => [f, chosen[f].g]))).then(r => { for (const f of FACS) chosen[f].s.push(score(r, f)); return r; });
    }));
    const line = { gen, secs: Math.round((Date.now() - t0) / 1000), wins: Object.fromEntries(FACS.map(f => [f, res.filter(r => r.winner === f).length])), egg: res.filter(r => r.reason === 'egg').length, anni: res.filter(r => r.reason === 'annihilation').length, timeouts: res.filter(r => !r.winner).length, best: {} };
    for (const f of FACS) {
      const ranked = pops[f].map(m => ({ ...m, fit: m.s.reduce((a, b) => a + b, 0) / Math.max(1, m.s.length) })).sort((a, b) => b.fit - a.fit);
      line.best[f] = { fit: Math.round(ranked[0].fit * 100) / 100, g: round(ranked[0].g) };
      const elite = ranked.slice(0, ELITE);
      const kids = [];
      while (elite.length + kids.length < POP) {
        const pick = () => { const a = elite[Math.floor(Math.random() * elite.length)], b = elite[Math.floor(Math.random() * elite.length)]; return a.fit >= b.fit ? a : b; };
        kids.push({ g: mutate(cross(pick().g, pick().g, GENES), GENES), s: [] });
      }
      pops[f] = [...elite.map(e => ({ g: e.g, s: [] })), ...kids];
    }
    history.push(line);
    console.log(JSON.stringify({ gen, secs: line.secs, wins: line.wins, egg: line.egg, anni: line.anni, timeouts: line.timeouts, fit: Object.fromEntries(FACS.map(f => [f, line.best[f].fit])) }));
    writeFileSync(join(logDir, 'history.json'), JSON.stringify(history, null, 1));
  }
  // final: the top 3 of each faction play it out over more games; the best of each is kept
  const finalists = Object.fromEntries(FACS.map(f => [f, pops[f].slice(0, 3).map(m => ({ g: m.g, s: [] }))]));
  const FG = arg('final', 90);
  await Promise.all(Array.from({ length: FG }, (_, i) => {
    const chosen = Object.fromEntries(FACS.map(f => [f, finalists[f][(i + Math.floor(Math.random() * 3)) % 3]]));
    return play(Object.fromEntries(FACS.map(f => [f, chosen[f].g]))).then(r => { for (const f of FACS) chosen[f].s.push(score(r, f)); });
  }));
  const best = Object.fromEntries(FACS.map(f => {
    const r = finalists[f].map(m => ({ g: m.g, fit: m.s.reduce((a, b) => a + b, 0) / Math.max(1, m.s.length) })).sort((a, b) => b.fit - a.fit)[0];
    return [f, round(r.g)];
  }));
  writeFileSync(join(ROOT, 'js/ai_tuned.js'), `// Strategy settings found by self-play training (tools/train.mjs, ${GENS} generations x ${GAMES} games).\n// Each faction trains on its own, so each plays its own way. Delete an entry to fall back to the defaults in ai.js.\nexport const TUNED = ${JSON.stringify(best, null, 2)};\n`);
  console.log('wrote js/ai_tuned.js', JSON.stringify(best));
  P.close();
}

if (!process.argv.includes('--worker')) await main();
