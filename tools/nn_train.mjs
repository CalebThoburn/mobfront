// Train the neural AI (js/nn.js + js/nn_policy.js). One network per faction, saved in js/nn/<faction>.json.
//
//  1. imitate: watch the tuned rule-based AI (js/ai_tuned.js) play, and learn to copy its choices.
//     node tools/nn_train.mjs imitate [--games 300] [--epochs 8]
//  2. rl:      improve by self-play with PPO (reinforcement learning): win +1, lose -1.
//     node tools/nn_train.mjs rl [--iters 100] [--games 36] [--vsScript 0.5]
//     Each iteration plays --games games; in a share of them (--vsScript) the rivals are the rule-based
//     AI, so the networks keep facing a strong, fixed opponent and don't drift into odd habits.
//  3. eval:    networks (playing their best) against the rule-based AI.
//     node tools/nn_train.mjs eval [--games 60]
//
// Common: [--workers 9] [--max 1800] (game length cap in seconds). Progress is logged to tools/train-log/nn.jsonl.
import { fork } from 'child_process';
import { writeFileSync, readFileSync, existsSync, mkdirSync, appendFileSync } from 'fs';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';

const HERE = dirname(fileURLToPath(import.meta.url)), ROOT = join(HERE, '..');
const FACS = ['zombie', 'creeper', 'ender'];
const arg = (k, d) => { const i = process.argv.indexOf('--' + k); return i > 0 ? +process.argv[i + 1] : d; };
const modelPath = f => join(ROOT, 'js/nn', f + '.json');
const shuffle = a => { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };

// ------------------------------------------------------------------ worker: plays one game per job
if (process.argv.includes('--worker')) {
  const { Sim } = await import(join(ROOT, 'js/sim.js'));
  const { AI } = await import(join(ROOT, 'js/ai.js'));
  const NP = await import(join(ROOT, 'js/nn_policy.js'));
  console.error = () => {};
  process.on('message', ({ id, job }) => {
    const order = job.order;
    const s = new Sim({ seed: job.seed, players: order.map(f => ({ name: f, faction: f, isAI: true })) });
    const pols = order.map(f => job.nets && job.nets[f] ? NP.NeuralPolicy.fromJSON(job.nets[f], job.sample) : null);
    pols.forEach(p => { if (p) p.log = []; });
    const ais = s.players.map((p, i) => new AI(s, p.id, null, pols[i]));
    const samples = order.map(() => []);
    let nextObs = 0;
    for (let t = 0; t < job.max * 20 && s.winner === null; t++) {
      s.step(); for (const a of ais) a.update(0.05); s.clearTransient();
      // imitation: what each rule-based AI sees, and what it chose
      if (job.record && s.time >= nextObs) {
        nextObs = s.time + NP.DECIDE_EVERY;
        ais.forEach((a, i) => { if (!pols[i] && s.players[i].alive) samples[i].push({ obs: Array.from(NP.observe(s, i, a)), y: NP.teacherChoice(a) }); });
      }
    }
    const res = { winner: s.winner === null ? null : order[s.winner], reason: s.winReason || null, time: Math.round(s.time), alive: s.players.filter(p => p.alive).map(p => order[p.id]) };
    const reward = f => res.winner === f ? 1 : res.winner === null ? 0 : -1;
    process.send({ id, res: { ...res, order,
      samples: job.record ? Object.fromEntries(order.map((f, i) => [f, samples[i]])) : null,
      traj: Object.fromEntries(order.map((f, i) => [f, pols[i] ? { steps: pols[i].log, reward: reward(f) } : null])) } });
  });
}

// ------------------------------------------------------------------ pool of game workers
function pool(n) {
  const free = [], waiting = new Map(), queue = []; let nextId = 1; const ws = [];
  const pump = () => { while (free.length && queue.length) { const w = free.pop(), q = queue.shift(); waiting.set(q.id, q); w.send({ id: q.id, job: q.job }); } };
  for (let i = 0; i < n; i++) {
    const w = fork(fileURLToPath(import.meta.url), ['--worker'], { stdio: ['ignore', 'ignore', 'inherit', 'ipc'] });
    w.on('message', ({ id, res }) => { const q = waiting.get(id); waiting.delete(id); free.push(w); q.resolve(res); pump(); });
    ws.push(w); free.push(w);
  }
  return { run: job => new Promise(resolve => { queue.push({ id: nextId++, job, resolve }); pump(); }), close: () => ws.forEach(w => w.kill()) };
}

async function main() {
  const { Net } = await import(join(ROOT, 'js/nn.js'));
  const NP = await import(join(ROOT, 'js/nn_policy.js'));
  const mode = process.argv[2];
  const W = arg('workers', 9), MAX = arg('max', 1800), P = pool(W);
  mkdirSync(join(ROOT, 'js/nn'), { recursive: true }); mkdirSync(join(HERE, 'train-log'), { recursive: true });
  const log = o => { console.log(JSON.stringify(o)); appendFileSync(join(HERE, 'train-log/nn.jsonl'), JSON.stringify({ t: new Date().toISOString(), ...o }) + '\n'); };
  const load = f => existsSync(modelPath(f)) ? Net.fromJSON(JSON.parse(readFileSync(modelPath(f)))) : null;
  const save = (f, net) => writeFileSync(modelPath(f), JSON.stringify(net.toJSON()));
  const game = (nets, sample, record = false) => P.run({ seed: Math.floor(Math.random() * 1e6), order: shuffle([...FACS]), nets, sample, record, max: MAX });

  if (mode === 'imitate') {
    // 1) collect what the rule-based AI does
    const G = arg('games', 300), EPOCHS = arg('epochs', 8), t0 = Date.now();
    const data = Object.fromEntries(FACS.map(f => [f, []]));
    let done = 0;
    await Promise.all(Array.from({ length: G }, () => game(null, false, true).then(r => {
      for (const f of FACS) data[f].push(...r.samples[f]);
      if (++done % 25 === 0) console.log(`  ${done}/${G} games watched`);
    })));
    log({ mode, phase: 'collected', games: G, samples: Object.fromEntries(FACS.map(f => [f, data[f].length])), secs: Math.round((Date.now() - t0) / 1000) });
    // 2) learn to copy it (cross-entropy on every head); 10% held out to check it generalises
    for (const f of FACS) {
      const all = shuffle(data[f]), nVal = Math.floor(all.length * 0.1), val = all.slice(0, nVal), train = all.slice(nVal);
      const net = new Net(NP.OBS_SIZE, [128, 128], NP.HEADS);
      const acc = set => { const ok = Object.fromEntries(Object.keys(NP.HEADS).map(k => [k, 0])); for (const s of set) { const o = net.forward(Float32Array.from(s.obs)); for (const k in ok) { const p = o.probs[k]; let b = 0; for (let i = 1; i < p.length; i++) if (p[i] > p[b]) b = i; if (b === s.y[k]) ok[k]++; } } return Object.fromEntries(Object.entries(ok).map(([k, v]) => [k, +(v / Math.max(1, set.length)).toFixed(3)])); };
      for (let ep = 1; ep <= EPOCHS; ep++) {
        shuffle(train); let loss = 0;
        for (let i = 0; i < train.length; i += 64) {
          net.zeroGrad();
          for (const s of train.slice(i, i + 64)) {
            const o = net.forward(Float32Array.from(s.obs)), d = {};
            for (const k of Object.keys(NP.HEADS)) { const p = o.probs[k], g = Float32Array.from(p); g[s.y[k]] -= 1; d[k] = g; loss -= Math.log(p[s.y[k]] + 1e-8); }
            net.backward(o, d, 0);
          }
          net.step(1e-3);
        }
        log({ mode, faction: f, epoch: ep, loss: +(loss / train.length).toFixed(3), valAccuracy: acc(val) });
      }
      save(f, net);
    }
  } else if (mode === 'rl') {
    const ITERS = arg('iters', 100), G = arg('games', 36), VS = arg('vsScript', 0.5);
    const GAMMA = 0.995, CLIP = 0.2, ENT = 0.01, VCOEF = 0.5, LR = arg('lr', 3e-4), EPOCHS = 3;
    const nets = Object.fromEntries(FACS.map(f => [f, load(f) || new Net(NP.OBS_SIZE, [128, 128], NP.HEADS)]));
    for (let it = 1; it <= ITERS; it++) {
      const t0 = Date.now(), json = Object.fromEntries(FACS.map(f => [f, nets[f].toJSON()]));
      // some games all-network (self-play), some one network against the rule-based AI
      const jobs = Array.from({ length: G }, (_, i) => {
        if (Math.random() >= VS) return game(json, true);
        const f = FACS[i % 3]; return game({ [f]: json[f] }, true);
      });
      const results = await Promise.all(jobs);
      const stats = { iter: it, secs: 0, vsScriptWins: {}, vsScriptGames: {}, selfPlayWins: Object.fromEntries(FACS.map(f => [f, 0])) };
      for (const f of FACS) { stats.vsScriptWins[f] = 0; stats.vsScriptGames[f] = 0; }
      const batches = Object.fromEntries(FACS.map(f => [f, []]));
      for (const r of results) {
        const nn = FACS.filter(f => r.traj[f]);
        if (nn.length === 1) { stats.vsScriptGames[nn[0]]++; if (r.winner === nn[0]) stats.vsScriptWins[nn[0]]++; }
        else if (r.winner) stats.selfPlayWins[r.winner]++;
        for (const f of nn) {
          const { steps, reward } = r.traj[f];
          // returns: the final result, discounted back through the game's decisions
          let G_ = 0;
          for (let i = steps.length - 1; i >= 0; i--) { G_ = (i === steps.length - 1 ? reward : 0) + GAMMA * G_; steps[i].ret = G_; steps[i].adv = G_ - steps[i].value; }
          batches[f].push(...steps);
        }
      }
      // PPO update per faction
      for (const f of FACS) {
        const B = batches[f]; if (!B.length) continue;
        const net = nets[f];
        const mean = B.reduce((a, s) => a + s.adv, 0) / B.length, sd = Math.sqrt(B.reduce((a, s) => a + (s.adv - mean) ** 2, 0) / B.length) + 1e-6;
        for (const s of B) s.nadv = (s.adv - mean) / sd;
        for (let ep = 0; ep < EPOCHS; ep++) {
          shuffle(B);
          for (let i = 0; i < B.length; i += 128) {
            net.zeroGrad();
            for (const s of B.slice(i, i + 128)) {
              const o = net.forward(Float32Array.from(s.obs));
              let newLp = 0, oldLp = 0;
              for (const k of Object.keys(NP.HEADS)) { newLp += Math.log(o.probs[k][s.choice[k]] + 1e-8); oldLp += s.logp[k]; }
              const ratio = Math.exp(newLp - oldLp), A = s.nadv;
              const active = A >= 0 ? ratio < 1 + CLIP : ratio > 1 - CLIP;   // the clipped branch has no gradient
              const coef = active ? -A * ratio : 0;
              const d = {};
              for (const k of Object.keys(NP.HEADS)) {
                const p = o.probs[k], g = new Float32Array(p.length);
                let H = 0; for (const q of p) H -= q * Math.log(q + 1e-8);
                for (let j = 0; j < p.length; j++) g[j] = coef * ((j === s.choice[k] ? 1 : 0) - p[j]) + ENT * p[j] * (Math.log(p[j] + 1e-8) + H);
                d[k] = g;
              }
              net.backward(o, d, VCOEF * (o.value - s.ret));
            }
            net.step(LR);
          }
        }
        save(f, net);
      }
      stats.secs = Math.round((Date.now() - t0) / 1000);
      stats.decisions = Object.fromEntries(FACS.map(f => [f, batches[f].length]));
      log({ mode, ...stats });
    }
  } else if (mode === 'eval') {
    const G = arg('games', 60);
    const json = Object.fromEntries(FACS.map(f => { const n = load(f); return [f, n ? n.toJSON() : null]; }));
    for (const f of FACS) {
      if (!json[f]) continue;
      const rs = await Promise.all(Array.from({ length: G }, () => game({ [f]: json[f] }, false)));
      log({ mode, test: `${f} network vs rule-based rivals`, games: G, wins: rs.filter(r => r.winner === f).length, expectedIfEqual: +(G / 3).toFixed(1), firstOut: rs.filter(r => !r.alive.includes(f)).length });
    }
  } else {
    console.log('usage: node tools/nn_train.mjs imitate|rl|eval [options]  (see the top of this file)');
  }
  P.close();
}

if (!process.argv.includes('--worker')) await main();
