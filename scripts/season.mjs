/* The step from one season to the next. It runs by itself the first time a source has the new season (update.mjs), and does what used to be a job for every August:
   how strong was every team at the end (data/prior), how many points were enough (data/old), and which teams left the league (data/moved.json, so their old addresses lead to the new ones). */
import fs from 'node:fs';
import { fitSoccer, fitMargin, spread } from './fit.mjs'; import { tableOf } from '../src/table.js'; import { standing } from '../src/calc.js';
const read = f => { try { return JSON.parse(fs.readFileSync(f, 'utf8')) } catch { return null } }, write = (f, o) => fs.writeFileSync(f, JSON.stringify(o));
const FIT = { nba: { k: 6, cap: 20, home: 2.5 }, hockey: { k: 15, cap: 5, home: .25 }, nfl: { k: 7, cap: 14, home: 2 }, college: { k: 4, cap: 20, home: 3.2 } };
export const over = L => L.rem.length <= (L.played.length + L.rem.length) * .05; // a few games are never played
export function strength(L) { // the same sums as at the end of every season before
  const n = L.teams.length;
  if (L.sport === 'soccer') { const m = fitSoccer(L.played.map(g => g.slice(0, 4)), n, { att: L.teams.map(() => 1), def: L.teams.map(() => 1) }, { k: 6 }); return { y: L.y, teams: Object.fromEntries(L.teams.map((t, i) => [t.n, [+Math.exp(m.att[i]).toFixed(3), +Math.exp(m.def[i]).toFixed(3)]])) } }
  const G = L.played.map(g => [g[0], g[1], (g[2] - g[3]) * (g[4] ? .3 : 1), 0]), m = fitMargin(G, n, L.teams.map(() => 0), FIT[L.sport]); return { y: L.y, teams: Object.fromEntries(L.teams.map((t, i) => [t.a || t.n, +m.rate[i].toFixed(2)])), sigma: +spread(G, m).toFixed(3) };
}
export function lines(L, goals) { // {goal: [year, the best that missed, its name, the last that made it, its name]}
  const now = standing(L), order = tableOf(L, null).parts[0], y = L.id === 'brasileirao' ? L.y + 1 : L.y, out = {}; for (const g of goals) { if (!g.k || !order[g.k]) continue; const a = order[g.k], b = order[g.k - 1]; out[g.id] = [y, now[a].pts, L.teams[a].n, now[b].pts, L.teams[b].n] } return out;
}
export function closeSeason(def, L) { // def: the league as it was in the season of L
  const file = `data/prior/${def.src.kind === 'csv' || def.src.kind === 'wiki' ? def.id : def.src.kind}.json`, was = read(file), log = [];
  if (def.sport !== 'college' && def.src.kind !== 'uefa' && L.played.length && !(was && was.y === L.y)) { write(file, strength(L)); log.push('strength') } // the European cups start from the UEFA points, the colleges from their own file (update.mjs)
  const O = read(`data/old/${def.id}.json`); if (O && L.sport === 'soccer' && over(L)) { const l = lines({ ...L, goals: def.goals }, def.goals); let k = 0; for (const g in l) if (O.goals[g] && !O.goals[g].some(r => r[0] === l[g][0])) { O.goals[g].push(l[g]); k++ } if (k) { write(`data/old/${def.id}.json`, O); log.push('points') } }
  return log.join(', ');
}
export function moved(id, before, now) { // addresses of teams that are not in the league any more
  const M = read('data/moved.json') || [], here = new Set(now.teams.map(t => t.u)); for (const t of before.teams) if (!here.has(t.u) && !M.some(m => m[0] === id && m[1] === t.u)) M.push([id, t.u]); write('data/moved.json', M.filter(m => m[0] !== id || !here.has(m[1])));
}
