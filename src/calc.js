/* Turns the played seasons into the numbers the pages show. Shares are in thousandths.
   Used when the pages are made (40,000 seasons) and in the browser after somebody sets a result (10,000). */
import { makeSim, soccerState, soccerOrder, metOf, pairState } from './engine.js';
export const RUNS = 40000;
const k3 = x => Math.round(x * 1000);

export function standing(L) { // where every team is now
  const n = L.teams.length, left = Array(n).fill(0); for (const r of L.rem) { left[r[0]]++; left[r[1]]++ }
  if (L.sport === 'soccer') { const S = soccerState(L); S.met = metOf(L); const o = soccerOrder(S, L.rules, null), pos = Array(n); o.forEach((t, i) => pos[t] = i + 1); return L.teams.map((t, i) => ({ pos: pos[i], p: S.pl[i], pts: S.pts[i], gd: S.gf[i] - S.ga[i], gf: S.gf[i], ga: S.ga[i], left: left[i] })) }
  const S = pairState(L), all = [...Array(n).keys()], cf = Array(n).fill(0); (L.groups || [all]).forEach((g, i) => g.forEach(t => cf[t] = i));
  const r = L.teams.map((t, i) => { let w = 0, g = 0; for (const o of all) { w += S.W[i * n + o]; g += S.N[i * n + o] } let ties = 0; for (const q of L.played) if (q[2] === q[3] && (q[0] === i || q[1] === i)) ties++; const otl = L.sport === 'hockey' ? S.pts[i] - 2 * w : 0; return { p: g, w: w - ties / 2, l: g - w - ties / 2 - otl, t: ties, otl, pts: L.sport === 'hockey' ? S.pts[i] : w, left: left[i], pf: S.pf[i], pa: S.pa[i] } });
  (L.groups || [all]).forEach(g => g.slice().sort((a, b) => L.sport === 'hockey' ? r[b].pts / Math.max(1, r[b].p) - r[a].pts / Math.max(1, r[a].p) || r[b].w - r[a].w : r[b].w + r[b].t / 2 - r[b].l - (r[a].w + r[a].t / 2 - r[a].l) || (r[b].pf - r[b].pa) - (r[a].pf - r[a].pa)).forEach((t, i) => r[t].pos = i + 1));
  return r;
}
export function watchCount(L, today) { // how many of the coming games get their own numbers
  if (!L.dated) return L.rem.length; if (L.sport === 'nfl') return L.rem.length;
  const span = L.sport === 'soccer' ? 12 : L.sport === 'college' ? 14 : 7; let k = L.rem.filter(r => r[2] >= 0 && r[2] <= today + span).length;
  if (k < 10) k = Math.min(L.rem.length, L.sport === 'soccer' ? L.teams.length / 2 * 2 : 12); return Math.min(k, 60);
}
export function begin(L, { today = 0, picks = {}, seed = 20261227, focus = -1 } = {}) { // focus: a team whose games are all kept
  const watch = watchCount(L, today), sim = makeSim(L, { seed, watch, picks });
  return { run: k => sim.run(k), out: () => read(L, sim.R, watch, focus) };
}
export function calc(L, today, runs = RUNS) { const c = begin(L, { today }); c.run(runs); return c.out() }
function read(L, R, watch, focus = -1) {
  const n = L.teams.length, now = standing(L), runs = R.n, G = L.goals;
  const out = { runs: R.sims, now, watch, place: [], goal: G.map((g, i) => L.teams.map((t, j) => k3(R.goal[i][j] / runs))), total: [], ladder: [], cheer: [], own: [], big: [], line: [] };
  for (let t = 0; t < n; t++) { out.place.push(Array.from(R.place.subarray(t * R.size, t * R.size + R.size), x => k3(x / runs))); let s = 0; for (let v = 0; v < R.maxV; v++) s += v * R.final[t * R.maxV + v]; out.total.push(+(s / runs / (L.sport === 'nfl' ? 2 : 1)).toFixed(1)) }
  const per = L.sport === 'soccer' ? 3 : L.sport === 'hockey' ? 2 : 1;
  G.forEach((g, gi) => out.ladder.push(L.teams.map((t, i) => {
    const max = now[i].left * per, a = [];
    if (L.sport === 'nfl') { for (let w = 0; w <= now[i].left; w++) { const v = Math.round((now[i].w + now[i].t / 2 + w) * 2), f = R.final[i * R.maxV + v], h = R.hitBy[gi][i * R.maxV + v]; a.push(f > runs / 800 ? Math.round(h / f * 100) : -1) } return a }
    let c = 0; const base = now[i].pts, N = R.need[gi], b = i * R.maxV; for (let v = 0; v < base; v++) c += N[b + v];
    for (let m = 0; m <= max; m++) { const q = N[b + base + m]; a.push(Math.round((c + q / 2) / runs * 100)); c += q } return a;
  })));
  // the total of the best team that misses the goal, for every conference: [{from, v: [share of tries in thousandths]}]
  G.forEach((g, gi) => { const A = R.line[gi].map(q => { let a = 0, b = R.maxV - 1; while (a < b && q[a] < runs / 2000) a++; while (b > a && q[b] < runs / 2000) b--; return { from: a, v: Array.from(q.subarray(a, b + 1), k3b) } }); out.line.push(R.line[gi][0].some(x => x) ? A : null) }); function k3b(x) { return k3(x / runs) }
  // what every coming game does to every team
  const draw = L.sport === 'soccer', val = (gi, g, o, t) => { const s = R.seen[g * 3 + o]; return s > runs / 270 ? R.hit[gi][(g * 3 + o) * n + t] / s : -1 };
  // a difference between two or three groups of tries that is larger than luck (chi-square; luck passes about once in 50,000 looks)
  const real = (g, ...v) => { const o = [v[0], v[1], v[2]].map((p, i) => [p, R.seen[g * 3 + i]]).filter(x => x[0] >= 0), m = o.reduce((s, x) => s + x[1], 0), p = o.reduce((s, x) => s + x[0] * x[1], 0) / m; return p > 0 && p < 1 && o.reduce((s, x) => s + x[1] * (x[0] - p) ** 2, 0) / (p * (1 - p)) > 21.6 };
  for (let t = 0; t < n; t++) { out.cheer.push([]); out.own.push([]) }
  for (let g = 0; g < watch; g++) {
    const [h, a] = L.rem[g]; let weight = 0; const who = [];
    for (let t = 0; t < n; t++) {
      let best = 0, bi = 0;
      G.forEach((x, gi) => {
        const H = val(gi, g, 0, t), D = draw ? val(gi, g, 1, t) : -1, A = val(gi, g, 2, t); if (H < 0 || A < 0) return; const hi = Math.max(H, A, D), lo = Math.min(H, A, D < 0 ? 1 : D), sw = hi - lo;
        if (t === h || t === a) out.own[t].push([g, gi, k3(H), D < 0 ? -1 : k3(D), k3(A)]); else if (sw > .012 && real(g, H, D, A)) out.cheer[t].push([g, gi, k3(H), D < 0 ? -1 : k3(D), k3(A)]);
        if (sw > best) { best = sw; bi = gi }
      });
      if (best > .02) { weight += best; who.push([t, bi, Math.round(best * 1000)]) }
    }
    out.big.push([g, Math.round(weight * 1000), who.sort((p, q) => q[2] - p[2]).slice(0, 4)]);
  }
  if (focus >= 0) out.all = G.map((x, gi) => Array.from({ length: watch }, (_, g) => { const v = [0, 1, 2].map(o => o === 1 && !draw ? -1 : val(gi, g, o, focus)); return v.map(q => q < 0 ? -1 : k3(q)) }));
  for (let t = 0; t < n; t++) { const m = {}; out.cheer[t].sort((p, q) => sw(q) - sw(p)); out.cheer[t] = out.cheer[t].filter(x => (m[x[1]] = (m[x[1]] || 0) + 1) <= 6); if (!L.dated) { const w = {}; out.own[t] = out.own[t].sort((p, q) => sw(q) - sw(p)).filter(x => (w[x[1]] = (w[x[1]] || 0) + 1) <= 5) } else { const w = {}; out.own[t] = out.own[t].filter(x => (w[x[1]] = (w[x[1]] || 0) + 1) <= 4) } }
  out.big.sort((p, q) => q[1] - p[1]); out.big = out.big.slice(0, 12); return out;
}
export const sw = x => Math.max(x[2], x[3], x[4]) - Math.min(x[2], x[3] < 0 ? 9999 : x[3], x[4]);
