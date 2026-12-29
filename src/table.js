/* The final table for a set of results, ordered by the league's own rules. */
import { soccerState, soccerOrder, metOf, pairState, collegeOrder, nbaOrder, nhlKey, nflOrder } from './engine.js';
export function tableOf(L, set) { // set: for every game left -1 open, 0 home win, 1 draw, 2 away win. Gives {parts: [[team, ...], ...], pts: [...], left: [...], sub: ...}
  const n = L.teams.length, soccer = L.sport === 'soccer', extra = [], left = Array(n).fill(0);
  L.rem.forEach((r, g) => { const o = set ? set[g] : -1; if (o < 0) { left[r[0]]++; left[r[1]]++; return } extra.push(soccer ? [r[0], r[1], o === 0 ? 1 : o === 1 ? 1 : 0, o === 2 ? 1 : o === 1 ? 1 : 0] : [r[0], r[1], o === 0 ? 1 : 0, o === 0 ? 0 : 1, 0]) });
  const X = { ...L, played: L.played.concat(extra) }, every = [...Array(n).keys()];
  if (soccer) { const S = soccerState(X); S.met = metOf(X); return { parts: [soccerOrder(S, L.rules, null)], pts: Array.from(S.pts), left, gd: every.map(t => S.gf[t] - S.ga[t]) } }
  const S = pairState(X), sum = (M, i) => { let s = 0; for (const j of every) s += M[i * n + j]; return s }, W = every.map(i => sum(S.W, i)), N = every.map(i => sum(S.N, i));
  if (L.sport === 'college') return { parts: [collegeOrder(S, every, null)], w: W, l: every.map(i => N[i] - W[i]), pts: W, left };
  if (L.sport === 'nba') return { parts: L.groups.map((c, i) => nbaOrder(S, c, L.divs[i], null).order), w: W, l: every.map(i => N[i] - W[i]), pts: W, left };
  if (L.sport === 'nfl') { S.every = every; S.pct = every.map(i => N[i] ? W[i] / N[i] : 0); const ties = Array(n).fill(0); for (const q of X.played) if (q[2] === q[3]) { ties[q[0]]++; ties[q[1]]++ } return { parts: L.divs.map(d => nflOrder(S, d, null).order), w: every.map(i => W[i] - ties[i] / 2), l: every.map(i => N[i] - W[i] - ties[i] / 2), t: ties, pts: W, left } }
  // hockey: three from every division, then the two best of the rest
  const pct = i => N[i] ? S.pts[i] / (2 * N[i]) : 0, full = left.every(x => !x), key = i => (full ? 0 : pct(i) / 1e3) + nhlKey(S, i, every) / (full ? 1 : 1e9), by = (a, b) => S.pts[b] - S.pts[a] || pct(b) - pct(a) || key(b) - key(a);
  return { parts: L.groups.map((c, ci) => { const d = L.divs[ci].map(x => x.slice().sort(by)), rest = d.flatMap(x => x.slice(3)).sort(by); return [d[0].slice(0, 3), d[1].slice(0, 3), rest] }), nested: true, pts: Array.from(S.pts), w: W, left };
}
/* does this table give the team what it wants? */
export function reached(L, X, t, g) {
  const G = L.goals[g]; if (X.nested) { for (const [a, b, r] of X.parts) { const all = [...a, ...b, ...r]; if (!all.includes(t)) continue; if (G.id === 'playoffs') return a.includes(t) || b.includes(t) || r.indexOf(t) < 2; if (G.id === 'division') return a[0] === t || b[0] === t; return all.every(o => o === t || X.pts[o] < X.pts[t]) } return false }
  const p = X.parts.find(p => p.includes(t)); return p.indexOf(t) < (G.k || { playoffs: 7, division: 4, first: 1 }[G.id]);
}
