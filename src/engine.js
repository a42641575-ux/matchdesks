/* Matchdesks engine. Plays the rest of a season again and again, and orders every table with the league's own tie rules.
   The same file runs when the pages are made (Node) and in the visitor's browser. No dependencies. */

/* ---------- chance ---------- */
export function random(seed) { // sfc32
  let a = seed | 0, b = 0x9e3779b9 | 0, c = 0x243f6a88, d = 1;
  const f = () => { const t = (a + b | 0) + d | 0; d = d + 1 | 0; a = b ^ b >>> 9; b = c + (c << 3) | 0; c = (c << 21 | c >>> 11) + t | 0; return t >>> 0 };
  for (let i = 0; i < 12; i++) f(); return f;
}
function quantile(p) { // Acklam's normal quantile
  const a = [-39.69683028665376, 220.9460984245205, -275.9285104469687, 138.357751867269, -30.66479806614716, 2.506628277459239], b = [-54.47609879822406, 161.5858368580409, -155.6989798598866, 66.80131188771972, -13.28068155288572], c = [-.007784894002430293, -.3223964580411365, -2.400758277161838, -2.549732539343734, 4.374664141464968, 2.938163982698783], d = [.007784695709041462, .3224671290700398, 2.445134137142996, 3.754408661907416];
  if (p < .02425) { const q = Math.sqrt(-2 * Math.log(p)); return (((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) / ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1) }
  if (p > 1 - .02425) return -quantile(1 - p);
  const q = p - .5, r = q * q; return (((((a[0] * r + a[1]) * r + a[2]) * r + a[3]) * r + a[4]) * r + a[5]) * q / (((((b[0] * r + b[1]) * r + b[2]) * r + b[3]) * r + b[4]) * r + 1);
}
const NZ = 8192, Z = new Float64Array(NZ); for (let i = 0; i < NZ; i++) Z[i] = quantile((i + .5) / NZ);

const bell = x => { const t = 1 / (1 + .2316419 * Math.abs(x)), p = .3989423 * Math.exp(-x * x / 2) * t * (.3193815 + t * (-.3565638 + t * (1.781478 + t * (-1.821256 + t * 1.330274)))); return Math.max(1e-6, x > 0 ? 1 - p : p) };
function scoreOdds(a, b, o) { // chance of a home win, draw or away win when the teams score a and b goals on average
  let win = 0, draw = 0, p = Math.exp(-a), q = Math.exp(-b), below = 0; for (let k = 0; k < 11; k++) { draw += p * q; win += p * below; below += q; p *= a / (k + 1); q *= b / (k + 1) }
  return Math.max(1e-6, o === 0 ? win : o === 1 ? draw : 1 - win - draw);
}

/* ---------- soccer ---------- */
function soccerState(L) {
  const n = L.teams.length, pts = new Int16Array(n), gf = new Int16Array(n), ga = new Int16Array(n), w = new Int16Array(n), pl = new Int16Array(n), ag = new Int16Array(n), aw = new Int16Array(n), P = new Int8Array(n * n), D = new Int8Array(n * n), F = new Int8Array(n * n);
  const add = (h, a, x, y) => {
    gf[h] += x; ga[h] += y; gf[a] += y; ga[a] += x; ag[a] += y; pl[h]++; pl[a]++; const i = h * n + a, j = a * n + h; D[i] += x - y; D[j] += y - x; F[i] += x; F[j] += y;
    if (x > y) { pts[h] += 3; P[i] += 3; w[h]++ } else if (x < y) { pts[a] += 3; P[j] += 3; w[a]++; aw[a]++ } else { pts[h]++; pts[a]++; P[i]++; P[j]++ }
  };
  for (const g of L.played) add(g[0], g[1], g[2], g[3]);
  (L.adj || []).forEach((v, i) => pts[i] += v);
  return { n, pts, gf, ga, w, pl, ag, aw, P, D, F, add };
}
/* rules: 'gd' = goal difference, 'gf' = goals scored, 'w' = wins, 'ag' 'aw' = goals and wins away from home, 'hp' 'hd' 'hf' = points, goal difference, goals in the games between the tied teams */
export const metOf = L => { const n = L.teams.length, m = new Uint8Array(n * n); for (const g of L.played) m[g[0] * n + g[1]]++; return m }; // who has played whom, for tables in the middle of a season
export function soccerOrder(S, rules, coin) {
  const { n, pts, gf, ga, w, ag, aw, P, D, F } = S;
  const ids = []; for (let i = 0; i < n; i++) { let j = ids.length; while (j && pts[ids[j - 1]] < pts[i]) j--; ids.splice(j, 0, i) }
  const out = [];
  const val = (k, t, grp) => { if (k === 'gd') return gf[t] - ga[t]; if (k === 'gf') return gf[t]; if (k === 'w') return w[t]; if (k === 'ag') return ag[t]; if (k === 'aw') return aw[t]; const M = k === 'hp' ? P : k === 'hd' ? D : F; let s = 0; for (const o of grp) if (o !== t) s += M[t * n + o]; return s };
  const cut = (grp, r) => {
    if (grp.length === 1) { out.push(grp[0]); return }
    for (; r < rules.length; r++) {
      const k = rules[r]; if (S.met && k[0] === 'h' && !grp.every(t => grp.every(o => o === t || S.met[t * n + o] + S.met[o * n + t] > 1))) continue; // their own games count when both have been played
      const v = grp.map(t => val(k, t, grp)); let lo = v[0], hi = v[0]; for (const x of v) { if (x < lo) lo = x; if (x > hi) hi = x }
      if (lo === hi) continue;
      const m = new Map(); grp.forEach((t, i) => { if (!m.has(v[i])) m.set(v[i], []); m.get(v[i]).push(t) });
      // teams that stay level start again between themselves when the rule looks at their own games
      for (const x of [...m.keys()].sort((a, b) => b - a)) cut(m.get(x), k[0] === 'h' ? 0 : r + 1);
      return;
    }
    if (coin) for (let i = grp.length - 1; i > 0; i--) { const j = coin() % (i + 1); const x = grp[i]; grp[i] = grp[j]; grp[j] = x }
    out.push(...grp);
  };
  for (let i = 0; i < n;) { let j = i + 1; while (j < n && pts[ids[j]] === pts[ids[i]]) j++; if (j - i === 1) out.push(ids[i]); else cut(ids.slice(i, j), 0); i = j }
  return out;
}

/* ---------- win or lose sports ---------- */
/* Teams have a conference (c) and a division (d). W = wins, N = games between two teams, ties count half. */
function pairState(L) {
  const n = L.teams.length, W = new Float32Array(n * n), N = new Uint8Array(n * n), pts = new Int16Array(n), rw = new Int16Array(n), row = new Int16Array(n), pf = new Int32Array(n), pa = new Int32Array(n);
  const hockey = L.sport === 'hockey';
  // o: 0 normal end, 1 overtime, 2 shootout
  const add = (h, a, home, o, x, y) => {
    W[h * n + a] += home; W[a * n + h] += 1 - home; N[h * n + a]++; N[a * n + h]++;
    if (hockey) { const w = home ? h : a, l = home ? a : h; pts[w] += 2; if (o) pts[l]++; else rw[w]++; if (o < 2) row[w]++ }
    if (x !== undefined) { pf[h] += x; pa[h] += y; pf[a] += y; pa[a] += x }
  };
  for (const g of L.played) add(g[0], g[1], g[2] > g[3] ? 1 : g[2] < g[3] ? 0 : .5, g[4] || 0, g[2], g[3]);
  return { n, W, N, pts, rw, row, pf, pa, add };
}
const sum = (M, n, i, set) => { let s = 0; for (const j of set) s += M[i * n + j]; return s };

/* College: share of wins; level teams: their own games, then the results against the top of the table and down. */
export function collegeOrder(S, T, coin) {
  const { n, W, N } = S, w = T.map(i => sum(W, n, i, T)), tot = T.map(i => sum(N, n, i, T)), sh = {}; T.forEach((t, i) => sh[t] = tot[i] ? w[i] / tot[i] : 0);
  const ids = T.slice().sort((a, b) => sh[b] - sh[a]), tiers = [];
  for (const t of ids) { const l = tiers[tiers.length - 1]; if (l && Math.abs(sh[l[0]] - sh[t]) < 1e-9) l.push(t); else tiers.push([t]) }
  const out = [];
  const by = (grp, vs) => {
    const s = []; for (const a of grp) { let x = 0, y = 0; for (const b of vs) if (b !== a) { x += W[a * n + b]; y += N[a * n + b] } if (!y) return null; s.push([a, x / y]) }
    s.sort((p, q) => q[1] - p[1]); if (s[0][1] - s[s.length - 1][1] < 1e-9) return null;
    const r = []; let last = null; for (const [a, v] of s) { if (last !== null && last - v < 1e-9) r[r.length - 1].push(a); else r.push([a]); last = v } return r;
  };
  const order = grp => {
    if (grp.length < 2) { out.push(...grp); return }
    let r = by(grp, grp);
    if (!r) for (const t of tiers) { const vs = t.filter(x => !grp.includes(x)); if (!vs.length) continue; r = by(grp, vs); if (r) break }
    if (!r) { if (coin) shuffle(grp, coin); out.push(...grp); return }
    r.forEach(order);
  };
  tiers.forEach(order); return out;
}
const shuffle = (g, coin) => { for (let i = g.length - 1; i > 0; i--) { const j = coin() % (i + 1), x = g[i]; g[i] = g[j]; g[j] = x } return g };

/* Step by step: try each measure; the first that separates the group splits it, and every part starts again. */
function stepDown(grp, steps, coin, out) {
  if (grp.length === 1) { out.push(grp[0]); return }
  for (const f of steps(grp)) {
    const v = grp.map(f); let lo = 1e9, hi = -1e9; for (const x of v) { if (x < lo) lo = x; if (x > hi) hi = x }
    if (hi - lo < 1e-9 || Number.isNaN(hi - lo)) continue;
    const ks = [...new Set(v.map(x => Math.round(x * 1e7)))].sort((a, b) => b - a);
    for (const k of ks) stepDown(grp.filter((t, i) => Math.round(v[i] * 1e7) === k), steps, coin, out);
    return;
  }
  out.push(...(coin ? shuffle(grp, coin) : grp));
}
/* NBA: order inside a conference */
export function nbaOrder(S, conf, divs, coin) {
  const { n, W, N } = S, all = conf, win = {}, pc = (i, set) => { const y = sum(N, n, i, set); return y ? sum(W, n, i, set) / y : 0 };
  const every = [...Array(n).keys()], rate = {}; for (const t of conf) { win[t] = sum(W, n, t, every); const y = sum(N, n, t, every); rate[t] = y ? win[t] / y : 0 }
  const lead = new Set();
  for (const d of divs) { const m = Math.max(...d.map(t => rate[t])), g = d.filter(t => rate[t] > m - 1e-9), o = []; stepDown(g, G => [t => pc(t, G), t => pc(t, d), t => pc(t, all)], coin, o); lead.add(o[0]) }
  const dv = {}; divs.forEach((d, i) => d.forEach(t => dv[t] = i));
  const steps = G => {
    const same = G.every(t => dv[t] === dv[G[0]]), L = t => lead.has(t) ? 1 : 0, H = t => pc(t, G), V = same ? [t => pc(t, divs[dv[G[0]]])] : [];
    return [...(G.length > 2 ? [L, H] : [H, L]), ...V, t => pc(t, all), t => (S.pf[t] - S.pa[t]) / 1e4];
  };
  const out = [], ids = conf.slice().sort((a, b) => rate[b] - rate[a]);
  for (let i = 0; i < ids.length;) { let j = i + 1; while (j < ids.length && Math.abs(rate[ids[j]] - rate[ids[i]]) < 1e-9) j++; stepDown(ids.slice(i, j), steps, coin, out); i = j }
  return { order: out, win, lead };
}
/* NHL: points, regulation wins, wins without the shootout, wins */
export function nhlKey(S, t, every) { return S.pts[t] * 1e6 + S.rw[t] * 1e4 + S.row[t] * 100 + sum(S.W, S.n, t, every) }

/* NFL: the league's written procedure down to strength of schedule, then a coin */
export function nflOrder(S, divs, coin) { // divs: the four divisions of one conference
  const { n, W, N } = S, every = S.every, pct = S.pct, conf = divs.flat(), dv = {}; divs.forEach((d, i) => d.forEach(t => dv[t] = i));
  const pc = (i, set) => { let x = 0, y = 0; for (const j of set) { x += W[i * n + j]; y += N[i * n + j] } return y ? x / y : NaN };
  const common = (G, min) => { const s = every.filter(o => G.every(t => N[t * n + o] > 0) && !G.includes(o)); return t => { let y = 0; for (const o of s) y += N[t * n + o]; return y >= min && s.length ? pc(t, s) : 0 } };
  const sov = t => { let x = 0, y = 0; for (const o of every) { const w = W[t * n + o]; if (w) { x += w * pct[o]; y += w } } return y ? x / y : 0 };
  const sos = t => { let x = 0, y = 0; for (const o of every) { const g = N[t * n + o]; if (g) { x += g * pct[o]; y += g } } return y ? x / y : 0 };
  const enough = (G, min) => { const s = every.filter(o => G.every(t => N[t * n + o] > 0) && !G.includes(o)); return G.every(t => { let y = 0; for (const o of s) y += N[t * n + o]; return y >= min }) };
  const inDiv = G => [t => pc(t, G), t => pc(t, divs[dv[G[0]]]), common(G, 1), t => pc(t, conf), sov, sos];
  const sweep = G => { // one club beat all the others, or lost to all of them
    if (G.length === 2) return t => { const o = G[0] === t ? G[1] : G[0]; return N[t * n + o] ? W[t * n + o] / N[t * n + o] : 0 };
    return t => { let up = true, dn = true; for (const o of G) if (o !== t) { const y = N[t * n + o], x = W[t * n + o]; if (!y || x < y) up = false; if (!y || x > 0) dn = false } return up ? 1 : dn ? -1 : 0 };
  };
  const cross = G => [sweep(G), t => pc(t, conf), ...(enough(G, 4) ? [common(G, 4)] : []), sov, sos];
  const top = (grp, steps) => { // the best club of a tied group: every cut starts the steps again
    while (grp.length > 1) {
      let done = false;
      for (const f of steps(grp)) { const v = grp.map(f), hi = Math.max(...v.map(x => Number.isNaN(x) ? -1 : x)); const k = grp.filter((t, i) => v[i] > hi - 1e-9); if (k.length < grp.length && k.length) { grp = k; done = true; break } }
      if (!done) { if (coin) shuffle(grp, coin); return grp[0] }
    } return grp[0];
  };
  const divRank = d => { const left = d.slice(), o = []; while (left.length) { const m = Math.max(...left.map(t => pct[t])), b = top(left.filter(t => pct[t] > m - 1e-9), inDiv); o.push(b); left.splice(left.indexOf(b), 1) } return o };
  const ranks = divs.map(divRank), out = [];
  const pick = lists => { // next club: only the best left club of every division is looked at
    const heads = lists.filter(l => l.length).map(l => l[0]), m = Math.max(...heads.map(t => pct[t])); let g = heads.filter(t => pct[t] > m - 1e-9);
    const b = top(g, cross); lists.find(l => l[0] === b).shift(); return b;
  };
  const w = ranks.map(r => [r[0]]); for (let i = 0; i < 4; i++) out.push(pick(w));
  const r = ranks.map(x => x.slice(1)); for (let i = 4; i < conf.length; i++) out.push(pick(r));
  return { order: out, ranks };
}

/* ---------- playing the rest of the season ---------- */
function arena(L, coin, watch = 0) { // a table that can be filled with results, ordered, and emptied again
  const n = L.teams.length, goals = L.goals, soccer = L.sport === 'soccer', base = soccer ? soccerState(L) : pairState(L), S = {}, keep = Object.keys(base).filter(k => ArrayBuffer.isView(base[k]));
  for (const k in base) S[k] = ArrayBuffer.isView(base[k]) ? base[k].slice() : base[k];
  const live = soccer ? writerSoccer(S) : writerPair(S, L.sport === 'hockey'), reset = () => { for (const k of keep) S[k].set(base[k]) };
  const every = [...Array(n).keys()], groups = L.groups || [every], divs = L.divs || null, size = Math.max(...groups.map(g => g.length)), maxV = 200, ok = goals.map(() => new Uint8Array(n)), val = new Int16Array(n);
  const F = k => new Float64Array(k), R = { n: 0, sims: 0, w: 1, place: F(n * size), goal: goals.map(() => F(n)), need: goals.map(() => F(n * maxV)), line: goals.map(() => groups.map(() => F(maxV))), final: F(n * maxV), hitBy: goals.map(() => F(n * maxV)), watch, seen: F(watch * 3), hit: goals.map(() => F(watch * 3 * n)), size, maxV }; // w: how much this try counts
  return { n, S, R, ok, val, live, reset, judge: MAKERS[L.sport](L, S, { n, every, groups, divs, goals, ok, val, R, coin, size }) };
}
/* L.rem: games left as [home, away, day, neutral]. picks: {index: 0 home win, 1 draw, 2 away win}. watch: how many games get their own count. */
export function makeSim(L, { seed = 7, picks = {}, watch = 0 } = {}) {
  const G = L.rem.length, goals = L.goals, r = random(seed), M = L.model, soccer = L.sport === 'soccer', { n, R, ok, val, live, reset, judge } = arena(L, r, watch), maxV = R.maxV;
  const res = new Uint8Array(G), tilt = new Float64Array(n), push = new Float64Array(n);
  const pk = new Int8Array(G).fill(-1); for (const k in picks) if (+k < G) pk[+k] = picks[k];
  const u32 = 1 / 4294967296, set = []; for (let g = 0; g < G; g++) if (pk[g] >= 0) set.push(g);
  /* A result set by hand also says something about the two teams: a win is likelier when the team is better than we thought.
     So every try counts as much as it makes the set results likely. */
  let play;
  if (soccer) {
    const att = Float64Array.from(M.att), def = Float64Array.from(M.def), A = new Float64Array(n), B = new Float64Array(n), mh = M.mu + M.home, ma = M.mu, lift = M.draw || 0;
    const pois = l => { let u = r() * u32, p = Math.exp(-l), k = 0; while (u > p && k < 12) { u -= p; k++; p *= l / k } return k };
    const plain = {}; for (const g of set) plain[g] = scoreOdds(Math.exp(mh + att[L.rem[g][0]] + def[L.rem[g][1]]), Math.exp(ma + att[L.rem[g][1]] + def[L.rem[g][0]]), pk[g]);
    play = () => {
      for (let i = 0; i < n; i++) { const e = M.tau * Z[r() & 8191] + push[i]; A[i] = att[i] + e; B[i] = def[i] - e }
      let w = 1; for (const g of set) { const h = L.rem[g][0], a = L.rem[g][1]; w *= scoreOdds(Math.exp(mh + A[h] + B[a]), Math.exp(ma + A[a] + B[h]), pk[g]) / plain[g] } R.w = w;
      for (let g = 0; g < G; g++) {
        const q = L.rem[g], h = q[0], a = q[1], lh = Math.exp(mh + A[h] + B[a]), la = Math.exp(ma + A[a] + B[h]); let x, y, t = 0;
        do { x = pois(lh); y = pois(la); if (lift && (x - y === 1 || y - x === 1) && r() * u32 < lift) { if (x > y) y = x; else x = y } t++ } while (pk[g] >= 0 && (x > y ? 0 : x === y ? 1 : 2) !== pk[g] && t < 40);
        if (t >= 40 && pk[g] >= 0) { x = pk[g] === 0 ? 1 : 0; y = pk[g] === 2 ? 1 : 0 }
        res[g] = x > y ? 0 : x === y ? 1 : 2; live(h, a, x, y);
      }
    };
  } else {
    const rate = M.rate, edge = new Float64Array(G), hockey = L.sport === 'hockey'; for (let g = 0; g < G; g++) edge[g] = (rate[L.rem[g][0]] - rate[L.rem[g][1]] + (L.rem[g][3] ? 0 : M.home)) / M.sigma;
    const tau = M.tau / M.sigma, ot = M.ot || 0; // half width of the band that ends in overtime
    play = () => {
      for (let i = 0; i < n; i++) tilt[i] = tau * Z[r() & 8191] + push[i];
      let w = 1; for (const g of set) { const m = edge[g] + tilt[L.rem[g][0]] - tilt[L.rem[g][1]]; w *= bell(pk[g] === 0 ? m : -m) / bell(pk[g] === 0 ? edge[g] : -edge[g]) } R.w = w;
      for (let g = 0; g < G; g++) {
        const q = L.rem[g], h = q[0], a = q[1], m = edge[g] + tilt[h] - tilt[a] + Z[r() & 8191]; let home = m > 0 ? 1 : 0, o = 0;
        if (pk[g] >= 0) home = pk[g] === 0 ? 1 : 0;
        if (hockey && (pk[g] >= 0 ? (r() & 1023) < 225 : m < ot && m > -ot)) o = (r() & 255) < 84 ? 2 : 1;
        res[g] = home ? 0 : 2; live(h, a, home, o);
      }
    };
  }
  return {
    R, res, ok, push, one() { reset(); play(); judge() }, run(k) {
      for (let s = 0; s < k; s++) {
        reset(); play(); judge(); const w = R.w; R.n += w;
        for (let gi = 0; gi < goals.length; gi++) { const o = ok[gi], c = R.goal[gi], H = R.hitBy[gi]; for (let t = 0; t < n; t++) if (o[t]) { c[t] += w; H[t * maxV + val[t]] += w } }
        for (let t = 0; t < n; t++) R.final[t * maxV + val[t]] += w;
        for (let g = 0; g < watch; g++) {
          const z = g * 3 + res[g]; R.seen[z] += w;
          for (let gi = 0; gi < goals.length; gi++) { const o = ok[gi], H = R.hit[gi], b = z * n; for (let t = 0; t < n; t++) if (o[t]) H[b + t] += w }
        }
      }
      R.sims += k; return R;
    }
  };
}
function writerSoccer(S) {
  const { n, pts, gf, ga, w, ag, aw, P, D, F } = S;
  return (h, a, x, y) => {
    gf[h] += x; ga[h] += y; gf[a] += y; ga[a] += x; ag[a] += y; const i = h * n + a, j = a * n + h; D[i] += x - y; D[j] += y - x; F[i] += x; F[j] += y;
    if (x > y) { pts[h] += 3; P[i] += 3; w[h]++ } else if (x < y) { pts[a] += 3; P[j] += 3; w[a]++; aw[a]++ } else { pts[h]++; pts[a]++; P[i]++; P[j]++ }
  };
}
function writerPair(S, hockey) {
  const { n, W, N, pts, rw, row } = S;
  return (h, a, home, o) => {
    W[h * n + a] += home; W[a * n + h] += 1 - home; N[h * n + a]++; N[a * n + h]++;
    if (hockey) { const w = home ? h : a, l = home ? a : h; pts[w] += 2; if (o) pts[l]++; else rw[w]++; if (o < 2) row[w]++ }
  };
}
/* the number a team needs: the total of the last rival it has to pass, when it is taken out of the list itself */
function cutline(list, val, k, need, R, line) { if (line && k < list.length) line[Math.max(0, val[list[k]])] += R.w; for (let i = 0; i < list.length; i++) { const t = list[i], v = val[list[i < k ? k : k - 1]]; need[t * R.maxV + (v < 0 ? 0 : v)] += R.w } }

const MAKERS = {
  soccer(L, S, X) {
    const { n, goals, ok, val, R, coin, size } = X;
    return () => {
      const o = soccerOrder(S, L.rules, coin);
      for (const p of L.playoff || []) if (S.pts[o[p - 1]] === S.pts[o[p]] && coin() & 1) { const x = o[p - 1]; o[p - 1] = o[p]; o[p] = x } // Italy: one more game decides
      for (let i = 0; i < n; i++) { const t = o[i]; R.place[t * size + i] += R.w; val[t] = S.pts[t] < 0 ? 0 : S.pts[t]; for (let g = 0; g < goals.length; g++) ok[g][t] = i < goals[g].k ? 1 : 0 }
      for (let g = 0; g < goals.length; g++) if (goals[g].k < n) cutline(o, val, goals[g].k, R.need[g], R, R.line[g][0]);
    };
  },
  college(L, S, X) {
    const { n, goals, ok, val, R, coin, size, every } = X;
    return () => {
      const o = collegeOrder(S, every, coin);
      for (let i = 0; i < n; i++) { const t = o[i]; R.place[t * size + i] += R.w; val[t] = sum(S.W, n, t, every); for (let g = 0; g < goals.length; g++) ok[g][t] = i < goals[g].k ? 1 : 0 }
      for (let g = 0; g < goals.length; g++) if (goals[g].k < n) cutline(o, val, goals[g].k, R.need[g], R, R.line[g][0]);
    };
  },
  nba(L, S, X) {
    const { goals, ok, val, R, coin, size, groups, divs } = X;
    return () => groups.forEach((c, ci) => {
      const { order: o, win } = nbaOrder(S, c, divs[ci], coin);
      for (let i = 0; i < o.length; i++) { const t = o[i]; R.place[t * size + i] += R.w; val[t] = win[t]; for (let g = 0; g < goals.length; g++) ok[g][t] = i < goals[g].k ? 1 : 0 }
      for (let g = 0; g < goals.length; g++) cutline(o, val, goals[g].k, R.need[g], R, R.line[g][ci]);
    });
  },
  hockey(L, S, X) {
    const { n, goals, ok, val, R, coin, size, groups, divs, every } = X, key = new Float64Array(n), iP = goals.findIndex(g => g.id === 'playoffs'), iD = goals.findIndex(g => g.id === 'division'), iF = goals.findIndex(g => g.id === 'first');
    return () => {
      for (let t = 0; t < n; t++) { key[t] = nhlKey(S, t, every) + (coin() & 1023) / 1100; val[t] = S.pts[t] }
      const down = (a, b) => key[b] - key[a], ok2 = (ds, rest, t) => ds.some(d => d.indexOf(t) >= 0 && d.indexOf(t) < 3) || rest.indexOf(t) >= 0 && rest.indexOf(t) < 2;
      groups.forEach((c, ci) => {
        const ds = divs[ci].map(d => d.slice().sort(down)), rest = ds.flatMap(d => d.slice(3)).sort(down), all = c.slice().sort(down);
        for (let i = 0; i < all.length; i++) { R.place[all[i] * size + i] += R.w; if (iF >= 0) ok[iF][all[i]] = i === 0 ? 1 : 0 }
        if (iF >= 0) cutline(all, val, 1, R.need[iF], R, R.line[iF][ci]); if (iP >= 0) { let b = 0; for (const t of c) if (!ok2(ds, rest, t) && val[t] > b) b = val[t]; R.line[iP][ci][b] += R.w }
        for (const d of ds) {
          for (let i = 0; i < d.length; i++) { const t = d[i]; if (iD >= 0) ok[iD][t] = i === 0 ? 1 : 0; if (iP >= 0) ok[iP][t] = i < 3 || rest.indexOf(t) < 2 && i > 2 ? 1 : 0 }
          if (iD >= 0) cutline(d, val, 1, R.need[iD], R);
        }
        if (iP >= 0) for (const d of ds) for (let i = 0; i < d.length; i++) { // without this team: third in its division, or second of the other teams
          const t = d[i], third = val[d[i < 3 ? 3 : 2]]; const others = rest.filter(x => x !== t); if (i < 3) { others.splice(others.indexOf(d[3]), 1) }
          const v = Math.min(third, val[others[1]]); R.need[iP][t * R.maxV + v] += R.w;
        }
      });
    };
  },
  nfl(L, S, X) {
    const { n, goals, ok, val, R, coin, size, divs, every } = X; S.every = every; S.pct = new Float64Array(n);
    const iP = goals.findIndex(g => g.id === 'playoffs'), iD = goals.findIndex(g => g.id === 'division'), iF = goals.findIndex(g => g.id === 'first');
    return () => {
      for (let t = 0; t < n; t++) { const w = sum(S.W, n, t, every); S.pct[t] = w / sum(S.N, n, t, every); val[t] = Math.round(w * 2) } // halves, because of ties
      divs.forEach(dv => {
        const { order: o } = nflOrder(S, dv, coin);
        for (let i = 0; i < o.length; i++) { const t = o[i]; R.place[t * size + i] += R.w; if (iP >= 0) ok[iP][t] = i < 7 ? 1 : 0; if (iD >= 0) ok[iD][t] = i < 4 ? 1 : 0; if (iF >= 0) ok[iF][t] = i === 0 ? 1 : 0 }
      });
    };
  }
};
export { soccerState, pairState, arena, scoreOdds, bell };
