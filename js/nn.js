// ============================================================================
// A tiny neural network library in plain JavaScript (no dependencies), so the
// same model trains in Node (tools/nn_train.mjs) and plays in the browser.
//
// Net: a shared trunk of fully connected tanh layers, then several "heads":
// one softmax head per decision (a categorical choice) plus one value head
// (how good the position looks, for reinforcement learning). Trained with Adam.
// ============================================================================

const randn = () => { let u = 0, v = 0; while (!u) u = Math.random(); while (!v) v = Math.random(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v); };

function dense(nIn, nOut, scale = 1) {
  const W = new Float32Array(nIn * nOut), b = new Float32Array(nOut);
  const s = scale * Math.sqrt(1 / nIn);
  for (let i = 0; i < W.length; i++) W[i] = randn() * s;
  return { nIn, nOut, W, b };
}

export class Net {
  // heads: { name: nOptions }  (a value head is always added)
  constructor(nIn, hidden = [128, 128], heads = {}) {
    this.nIn = nIn; this.hidden = hidden; this.headSizes = heads;
    this.trunk = [];
    let n = nIn;
    for (const h of hidden) { this.trunk.push(dense(n, h)); n = h; }
    this.heads = {};
    for (const [k, m] of Object.entries(heads)) this.heads[k] = dense(n, m, 0.01);   // near-uniform at first
    this.value = dense(n, 1, 0.01);
    this.initAdam();
  }

  params() { return [...this.trunk, ...Object.values(this.heads), this.value]; }
  initAdam() { this.t = 0; this.m = this.params().map(l => ({ W: new Float32Array(l.W.length), b: new Float32Array(l.b.length) })); this.v = this.params().map(l => ({ W: new Float32Array(l.W.length), b: new Float32Array(l.b.length) })); }

  // forward pass; keeps the activations needed for backprop
  forward(x) {
    const acts = [x];
    let a = x;
    for (const L of this.trunk) {
      const o = new Float32Array(L.nOut);
      for (let j = 0; j < L.nOut; j++) {
        let s = L.b[j];
        for (let i = 0, k = j; i < L.nIn; i++, k += L.nOut) s += a[i] * L.W[k];
        o[j] = Math.tanh(s);
      }
      acts.push(o); a = o;
    }
    const out = { acts, probs: {}, value: 0 };
    for (const [name, L] of Object.entries(this.heads)) {
      const z = new Float32Array(L.nOut);
      let mx = -Infinity;
      for (let j = 0; j < L.nOut; j++) { let s = L.b[j]; for (let i = 0, k = j; i < L.nIn; i++, k += L.nOut) s += a[i] * L.W[k]; z[j] = s; if (s > mx) mx = s; }
      let sum = 0; for (let j = 0; j < z.length; j++) { z[j] = Math.exp(z[j] - mx); sum += z[j]; }
      for (let j = 0; j < z.length; j++) z[j] /= sum;
      out.probs[name] = z;
    }
    { const L = this.value; let s = L.b[0]; for (let i = 0; i < L.nIn; i++) s += a[i] * L.W[i]; out.value = s; }
    return out;
  }

  // gradients of one sample. dLogits: { head: Float32Array(nOptions) } (d loss / d logit), dValue: number
  zeroGrad() { this.g = this.params().map(l => ({ W: new Float32Array(l.W.length), b: new Float32Array(l.b.length) })); this.gN = 0; }
  backward(out, dLogits, dValue) {
    const P = this.params(), nT = this.trunk.length;
    const top = out.acts[out.acts.length - 1];
    const dTop = new Float32Array(top.length);
    const addHead = (L, gi, d) => {
      const G = this.g[gi];
      for (let j = 0; j < L.nOut; j++) {
        const dj = d[j]; if (!dj) continue;
        G.b[j] += dj;
        for (let i = 0, k = j; i < L.nIn; i++, k += L.nOut) { G.W[k] += top[i] * dj; dTop[i] += L.W[k] * dj; }
      }
    };
    Object.keys(this.heads).forEach((name, h) => { if (dLogits[name]) addHead(this.heads[name], nT + h, dLogits[name]); });
    if (dValue) addHead(this.value, P.length - 1, [dValue]);
    // back through the trunk (tanh)
    let d = dTop;
    for (let l = nT - 1; l >= 0; l--) {
      const L = this.trunk[l], G = this.g[l], aIn = out.acts[l], aOut = out.acts[l + 1];
      const dz = new Float32Array(L.nOut);
      for (let j = 0; j < L.nOut; j++) dz[j] = d[j] * (1 - aOut[j] * aOut[j]);
      const dIn = l > 0 ? new Float32Array(L.nIn) : null;
      for (let j = 0; j < L.nOut; j++) {
        const dj = dz[j]; if (!dj) continue;
        G.b[j] += dj;
        for (let i = 0, k = j; i < L.nIn; i++, k += L.nOut) { G.W[k] += aIn[i] * dj; if (dIn) dIn[i] += L.W[k] * dj; }
      }
      d = dIn;
    }
    this.gN++;
  }
  // one Adam step on the averaged gradients (clipped to a max norm)
  step(lr = 1e-3, clip = 1.0, b1 = 0.9, b2 = 0.999, eps = 1e-8) {
    const P = this.params(), n = Math.max(1, this.gN);
    let norm = 0;
    for (const G of this.g) { for (const v of G.W) norm += (v / n) ** 2; for (const v of G.b) norm += (v / n) ** 2; }
    norm = Math.sqrt(norm);
    const k = (norm > clip ? clip / norm : 1) / n;
    this.t++;
    const c1 = 1 - b1 ** this.t, c2 = 1 - b2 ** this.t;
    P.forEach((L, li) => {
      for (const key of ['W', 'b']) {
        const p = L[key], g = this.g[li][key], m = this.m[li][key], v = this.v[li][key];
        for (let i = 0; i < p.length; i++) {
          const gi = g[i] * k;
          m[i] = b1 * m[i] + (1 - b1) * gi;
          v[i] = b2 * v[i] + (1 - b2) * gi * gi;
          p[i] -= lr * (m[i] / c1) / (Math.sqrt(v[i] / c2) + eps);
        }
      }
    });
    return norm;
  }

  toJSON() {
    const enc = L => ({ nIn: L.nIn, nOut: L.nOut, W: Array.from(L.W, v => +v.toFixed(5)), b: Array.from(L.b, v => +v.toFixed(5)) });
    return { nIn: this.nIn, hidden: this.hidden, headSizes: this.headSizes, trunk: this.trunk.map(enc), heads: Object.fromEntries(Object.entries(this.heads).map(([k, L]) => [k, enc(L)])), value: enc(this.value) };
  }
  static fromJSON(j) {
    const n = new Net(j.nIn, j.hidden, j.headSizes);
    const dec = (L, s) => { L.W.set(s.W); L.b.set(s.b); };
    j.trunk.forEach((s, i) => dec(n.trunk[i], s));
    for (const k in j.heads) dec(n.heads[k], j.heads[k]);
    dec(n.value, j.value);
    return n;
  }
}

// pick an option: sample from the probabilities (exploring) or take the most likely (playing for real)
export function choose(p, sample = true) {
  if (!sample) { let b = 0; for (let i = 1; i < p.length; i++) if (p[i] > p[b]) b = i; return b; }
  let r = Math.random(), i = 0;
  for (; i < p.length - 1; i++) { r -= p[i]; if (r <= 0) break; }
  return i;
}
