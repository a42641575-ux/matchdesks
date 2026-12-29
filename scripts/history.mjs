/* One point a week for every team and goal: data/history/<league>.json = {d: [day, ...], g: [goal: [team: [chance out of 1000, ...]]]}.
   Leagues with dates are worked out again from their results, so nothing is lost when the job sleeps for a week. The others get a point when the job runs. */
import fs from 'node:fs'; import { LEAGUES } from '../leagues.mjs'; import { before, dayOf } from './shape.mjs'; import { makeSim } from '../src/engine.js'; import { calc } from '../src/calc.js'; import { dateOf } from '../src/base.js';
const read = f => { try { return JSON.parse(fs.readFileSync(f, 'utf8')) } catch { return null } }, now = process.env.TODAY ? new Date(process.env.TODAY + 'T12:00Z') : new Date(), only = process.argv.slice(2), RUNS = 8000; fs.mkdirSync('data/history', { recursive: true });
for (const def of LEAGUES) {
  if (only.length && !only.includes(def.id)) continue; const L = read(`data/leagues/${def.id}.json`); if (!L) continue; L.goals = def.goals; const f = `data/history/${def.id}.json`, today = dayOf(now.toISOString(), L.y); let H = read(f);
  if (!H || H.y !== L.y || H.n !== L.teams.map(t => t.u).join()) H = { y: L.y, n: L.teams.map(t => t.u).join(), d: [], g: L.goals.map(() => L.teams.map(() => [])) };
  const add = (d, chance) => { H.d.push(d); H.g.forEach((g, i) => g.forEach((a, t) => a.push(Math.round(chance(i, t))))) }; let k = 0;
  if (L.pd && L.prior && L.played.length) {
    const first = Math.min(...L.pd.filter(d => d >= 0)), days = [first]; for (let d = first + 1; d <= today; d++) if (dateOf(d, L.y).getUTCDay() === 1 && d >= first + 3) days.push(d); if (H.d.length && H.d[0] > first + 10) { H.d = []; H.g = H.g.map(g => g.map(() => [])) } // the days of this league were not known before: tell its story from the start
    for (const d of days) { if (H.d.includes(d) || (H.d.length && d < H.d[H.d.length - 1])) continue; const X = before(def, L, d); if (def.phase && H.d.length && L.pd.every(p => !(p >= H.d[H.d.length - 1] && p < d))) continue; const S = makeSim(X, { seed: 77 + d }); S.run(RUNS); add(d, (i, t) => S.R.goal[i][t] / S.R.n * 1000); k++ }
  } else if (L.played.length && (!H.d.length || today - H.d[H.d.length - 1] >= 7)) { const C = calc(L, today, RUNS); add(today, (i, t) => C.goal[i][t]); k++ }
  if (H.d.length) fs.writeFileSync(f, JSON.stringify(H)); if (k) console.log(`${def.id}: ${k} weeks added, ${H.d.length} in all`);
}
