/* The last days of a season. With 16 games or fewer left, every possible ending can be looked at, not just many of them.
   Endings are numbers: bit g is 1 when the home team wins game g. */
import { arena } from './engine.js';
export const canCheck = L => L.rem.length > 0 && L.rem.length <= 16 && (L.sport === 'nfl' || L.sport === 'college' || L.sport === 'nba');

export function enumerate(L) { // for every goal and team: one bit per ending
  const G = L.rem.length, E = 2 ** G, a = arena(L, null), F = L.goals.map(() => L.teams.map(() => new Uint8Array(Math.max(1, E >> 3))));
  for (let e = 0; e < E; e++) {
    a.reset(); for (let g = 0; g < G; g++) a.live(L.rem[g][0], L.rem[g][1], e >> g & 1, 0); a.judge();
    for (let i = 0; i < F.length; i++) { const o = a.ok[i]; for (let t = 0; t < a.n; t++) if (o[t]) F[i][t][e >> 3] |= 1 << (e & 7) }
  }
  return F;
}
export const toText = b => { let s = ''; for (let i = 0; i < b.length; i += 4096) s += String.fromCharCode(...b.subarray(i, i + 4096)); return btoa(s) };
export const fromText = t => Uint8Array.from(atob(t), c => c.charCodeAt(0));

/* F: the good endings of one team and goal. picks: results already set {game: 0 home win, 2 away win}. */
export function lastDays(F, G, picks = {}) {
  const E = 2 ** G; let m = 0, v = 0; for (const k in picks) if (+k < G) { m |= 1 << k; if (picks[k] === 0) v |= 1 << k }
  const good = e => F[e >> 3] >> (e & 7) & 1; let all = 0, yes = 0, one = E - 1, zero = E - 1;
  for (let e = 0; e < E; e++) if ((e & m) === v) { all++; if (good(e)) { yes++; one &= e; zero &= ~e } }
  const must = []; if (yes && yes < all) for (let g = 0; g < G; g++) if (!(m >> g & 1)) { if (one >> g & 1) must.push([g, 0]); else if (zero >> g & 1) must.push([g, 2]) }
  if (!yes || yes === all) return { all, yes, must, ways: [] };
  let m2 = m, v2 = v; for (const [g, o] of must) { m2 |= 1 << g; if (o === 0) v2 |= 1 << g }
  const bad = [], free = []; for (let e = 0; e < E; e++) if ((e & m2) === v2 && !good(e)) bad.push(e); if (!bad.length) return { all, yes, must, ways: [[]] };
  for (let g = 0; g < G; g++) if (!(m2 >> g & 1)) free.push(g);
  const ways = [], go = (from, left, list, got) => { // fewest further results that leave no bad ending
    for (let q = from; q <= free.length - left; q++) for (let w = 1; w >= 0; w--) {
      const g = free[q]; if (left === 1) { if (list.every(e => (e >> g & 1) !== w)) ways.push([...got, [g, w ? 0 : 2]]) }
      else { const next = list.filter(e => (e >> g & 1) === w); if (next.length) go(q + 1, left - 1, next, [...got, [g, w ? 0 : 2]]) }
      if (ways.length > 40) return;
    }
  };
  for (let s = 1; s <= free.length && !ways.length; s++) go(0, s, bad, []); return { all, yes, must, ways };
}
