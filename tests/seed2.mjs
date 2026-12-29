/* First data for the leagues added on 28 December 2026 (typed over from Wikipedia). The daily update replaces all of it. */
import fs from 'node:fs'; import { LEAGUES, NAMES } from '../leagues.mjs';
import { fromWiki, fromBoxes, status, log, nameOf } from '../scripts/update.mjs'; import { record } from '../scripts/wiki.mjs'; import { fitSoccer } from '../scripts/fit.mjs';
const J = f => JSON.parse(fs.readFileSync(new URL('./fixtures/' + f, import.meta.url), 'utf8')), def = id => LEAGUES.find(l => l.id === id), A = 'abcdefghijklmnopqrstuvwxyz';
const say = d => d, put = (id, o) => fs.writeFileSync(`data/prior/${id}.json`, JSON.stringify(o)), grids = J('grids2.json'), last = J('last2.json');
/* strength at the end of last season */
const fromTable = t => { const r = t.split('|').map(x => { const m = x.match(/^(.*) (\d+)\/(\d+)\/(\d+)\/(\d+)\/(\d+)$/); return [m[1], +m[2] + +m[3] + +m[4], +m[5], +m[6]] }), avg = r.reduce((s, x) => s + x[2], 0) / r.reduce((s, x) => s + x[1], 0); return { teams: Object.fromEntries(r.map(([n, p, f, a]) => [nameOf(n), [+((f + 6) / (avg * p + 6)).toFixed(3), +((a + 6) / (avg * p + 6)).toFixed(3)]])) } };
for (const id of ['championship', 'league-one', 'league-two', 'segunda']) put(id, fromTable(last[id])); put('serie-b', { teams: {} });
const read = g => { const T = g.T.split('|').map(x => { const [c, r = ''] = x.split('='), [n0, adj] = r.split('#'), [n, l] = n0.split('~'); return { c, name: n || c, link: l || n, adj: +adj || 0 } }), res = [...g.s.matchAll(/([a-z])([a-z])(\d)(\d)/g)].map(m => [T[A.indexOf(m[1])].c, T[A.indexOf(m[2])].c, +m[3], +m[4]]); return { T, res } };
for (const id of ['championship', 'league-one', 'league-two', 'segunda', 'serie-b']) {
  const d = def(id), { T, res } = read(grids[id]), team = Object.fromEntries(T.map(t => [t.c, t])), tab = record(res); for (const t of T) { tab[t.c] = tab[t.c] || { win: 0, draw: 0, loss: 0 }; tab[t.c].adjust_points = t.adj }
  let dates = []; if (d.src.cal) try { dates = JSON.parse(fs.readFileSync(`../raw/of_${d.src.cal}.json`)).matches.map(m => ({ h: m.team1, a: m.team2, t: m.date, r: m.round })) } catch { }
  fromWiki(d, { team, res, tab, upd: grids[id].upd }, dates);
}
{ // Brazil 2027: sixteen teams of 2026 and four new ones, no games yet
  const { T, res } = read(grids['brasileirao-26']), n = T.length, ix = Object.fromEntries(T.map((t, i) => [t.c, i])), m = fitSoccer(res.map(r => [ix[r[0]], ix[r[1]], r[2], r[3]]), n, { att: T.map(() => 1), def: T.map(() => 1) }, { k: 6 });
  put('brasileirao', { teams: Object.fromEntries(T.map((t, i) => [nameOf(t.name, def('brasileirao')), [+Math.exp(m.att[i] * .85).toFixed(3), +Math.exp(m.def[i] * .85).toFixed(3)]])) });
  const r = record(res), order = T.map(t => [t, r[t.c]]).sort((a, b) => (b[1].win * 3 + b[1].draw) - (a[1].win * 3 + a[1].draw) || b[1].win - a[1].win || (b[1].gf - b[1].ga) - (a[1].gf - a[1].ga)); console.log('2026:', order.map(([t, x]) => t.name + ' ' + (x.win * 3 + x.draw)).join(', '));
  const names = [...order.slice(0, 16).map(x => x[0].name), 'Novorizontino', 'Juventude', 'Vila Nova', 'Fortaleza'], team = Object.fromEntries(names.map((x, i) => [A[i], { name: x }]));
  fromWiki(def('brasileirao'), { team, res: [], tab: {}, upd: '', bare: true });
}
const C = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz';
for (const [id, f] of [['champions-league', 'c27.txt'], ['europa-league', 'e27.txt']]) {
  const L = fs.readFileSync(new URL('./fixtures/' + f, import.meta.url), 'utf8').trim().split('\n'), T = L[0].slice(2).split('|').map(x => x.split(',')), pts = Object.fromEntries(L[1].slice(2).split('|').map(x => { const m = x.match(/^(.*) ([\d.]+)$/); return [m[1], +m[2]] })), G = [];
  for (const l of L.slice(2)) { const [k, ...r] = l.split(' '), [md, t] = k.split(':'); for (const x of r) { const h = T[C.indexOf(x[0])], a = T[C.indexOf(x[1])]; G.push({ h: h[0], a: a[0], hc: h[1], ac: a[1], r: +md, t, x: x[2] === undefined ? null : +x[2], y: x[3] === undefined ? null : +x[3] }) } }
  fromBoxes(def(id), G, pts);
}
const old = JSON.parse(fs.readFileSync('data/status.json')); Object.assign(old.leagues, status.leagues); fs.writeFileSync('data/status.json', JSON.stringify(old, null, 1)); console.log(log.join('\n'));
