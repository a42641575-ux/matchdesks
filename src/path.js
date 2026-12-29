/* "Show me how": thousands of seasons are played until some are found in which the team makes it. Out of those the most believable one is shown.
   When it is very unlikely, the team is made stronger step by step, and the teams in front of it weaker. */
import { makeSim, scoreOdds, bell } from './engine.js';
export function chances(L) { // the logarithm of the chance of every result of every game left
  const M = L.model; return L.rem.map(r => { if (L.sport === 'soccer') { const a = Math.exp(M.mu + M.home + M.att[r[0]] + M.def[r[1]]), b = Math.exp(M.mu + M.att[r[1]] + M.def[r[0]]); return [0, 1, 2].map(o => Math.log(scoreOdds(a, b, o))) } const e = (M.rate[r[0]] - M.rate[r[1]] + (r[3] ? 0 : M.home)) / M.sigma; return [Math.log(bell(e)), -99, Math.log(bell(-e))] });
}
export const favourites = L => chances(L).map(c => c[0] >= c[2] ? 0 : 2);
export function oneSeason(L, seed) { const s = makeSim(L, { seed }); s.one(); return Array.from(s.res) }
export async function findWay(L, t, gi, ahead, { set = null, seed = 5, rest = () => { }, fits = () => true } = {}) { // ahead: the teams in front of ours. fits: a last look at the final table
  const picks = {}; if (set) set.forEach((o, g) => { if (o >= 0) picks[g] = o }); const S = makeSim(L, { seed, picks }), lc = chances(L), G = L.rem.length, tries = G > 400 ? 700 : 1500, unit = L.sport === 'soccer' ? 1 : 1.6; let best = null, bv = -1e9, hits = 0;
  for (const d of [0, .1, .22, .38, .6, .9, 1.3, 1.9, 2.8]) {
    S.push.fill(0); S.push[t] = d * unit; for (const a of ahead) S.push[a] = -d * unit * .6;
    for (let i = 0; i < tries; i++) { S.one(); if (!S.ok[gi][t]) continue; hits++; let v = 0; for (let g = 0; g < G; g++) v += lc[g][S.res[g]]; if (v > bv) { const r = Array.from(S.res); if (fits(r)) { bv = v; best = r } } }
    if (hits >= 15 && best) return { res: best, push: d }; await rest();
  }
  return best ? { res: best, push: 3 } : null;
}
