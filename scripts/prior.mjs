/* Run once a year, in summer: how strong was every team at the end of last season?
   node scripts/prior.mjs <folder with last season's files>. The result is small and stays in data/prior. */
import fs from 'node:fs'; import path from 'node:path';
import { LEAGUES, NAMES } from '../leagues.mjs'; import { fitSoccer, fitMargin, spread } from './fit.mjs';
import { csvRows, nbaGames, nhlGames, nflGames, mbbGames } from './sources.mjs';
const dir = process.argv[2], put = (id, o) => { fs.mkdirSync('data/prior', { recursive: true }); fs.writeFileSync(`data/prior/${id}.json`, JSON.stringify(o)) };
const read = f => fs.readFileSync(path.join(dir, f), 'utf8');
for (const l of LEAGUES.filter(l => l.src.kind === 'csv')) {
  const g = csvRows(read(l.src.key + '.csv')).filter(r => r.FTHG !== ''), T = [...new Set(g.map(r => r.HomeTeam))], ix = Object.fromEntries(T.map((t, i) => [t, i]));
  const m = fitSoccer(g.map(r => [ix[r.HomeTeam], ix[r.AwayTeam], +r.FTHG, +r.FTAG]), T.length, { att: T.map(() => 1), def: T.map(() => 1) }, { k: 6 });
  put(l.id, { teams: Object.fromEntries(T.map((t, i) => [NAMES[t] || t, [+Math.exp(m.att[i]).toFixed(3), +Math.exp(m.def[i]).toFixed(3)]])) });
}
const tables = JSON.parse(read('last_season_tables.json')); // leagues read from Wikipedia: goals for and against are enough
for (const id in tables) {
  const r = tables[id].split('|').map(x => x.split(',')), avg = r.reduce((s, x) => s + +x[2], 0) / r.reduce((s, x) => s + +x[1], 0);
  put(id, { teams: Object.fromEntries(r.map(([n, p, f, a]) => [NAMES[n] || n, [+((+f + 6) / (avg * p + 6)).toFixed(3), +((+a + 6) / (avg * p + 6)).toFixed(3)]])) });
}
const margin = (id, g, o) => { const T = [...new Set(g.flatMap(q => [q.h, q.a]))], ix = Object.fromEntries(T.map((t, i) => [t, i])), G = g.map(q => [ix[q.h], ix[q.a], q.m, q.n]), m = fitMargin(G, T.length, T.map(() => 0), o); put(id, { teams: Object.fromEntries(T.map((t, i) => [t, +m.rate[i].toFixed(2)])), sigma: +spread(G, m).toFixed(3) }); console.log(id, T.length, 'teams', g.length, 'games, spread', spread(G, m).toFixed(2), 'home', m.home) };
const done = g => g.filter(q => q.x !== null);
margin('nba', done(nbaGames(read('nba.csv'))), { k: 6, cap: 20, home: 2.5 });
margin('nhl', done(nhlGames(read('nhl.csv'), read('nhl_periods.csv'))), { k: 15, cap: 5, home: .25 });
margin('nfl', done(nflGames(read('nfl.csv'), process.argv[3] || '2025')), { k: 7, cap: 14, home: 2 });
margin('mbb', done(mbbGames(read('mbb.csv'))), { k: 4, cap: 20, home: 3.2 });
