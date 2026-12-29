/* First data for the leagues and squads that come from Wikipedia, typed over on 27 December 2026.
   The daily update replaces all of it. */
import fs from 'node:fs'; import { LEAGUES } from '../leagues.mjs'; import { frLeague, record } from '../scripts/wiki.mjs';
import { fromWiki, shapeSquads, status, log } from '../scripts/update.mjs';
const F = f => fs.readFileSync(new URL('./fixtures/' + f, import.meta.url), 'utf8'), def = id => LEAGUES.find(l => l.id === id), J = f => { try { return JSON.parse(fs.readFileSync(f)) } catch { return null } };
const cal = c => J(`../raw/of_${c}.json`)?.matches.map(m => ({ h: m.team1, a: m.team2, t: m.date, r: m.round })) || [];
const g = JSON.parse(F('wiki_grids.json')), map = { eredivisie: 'eredivisie', portugal: 'primeira-liga', tunisia: 'tunisia' };
const say = d => { const [y, m, x] = d.split('-'); return `${+x} ${['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'][m - 1]} ${y}` };
for (const k in map) {
  const team = {}; const A = 'abcdefghijklmnopqrstuvwxyz'; g[k].teams.split('|').forEach((x, i) => { const [n, l] = x.split('='); team[A[i]] = { name: n, link: l || n } });
  const res = [...g[k].s.matchAll(/([a-z])([a-z])(\d)(\d)/g)].map(m => [m[1], m[2], +m[3], +m[4]]), d = def(map[k]);
  fromWiki(d, { team, res, tab: record(res), upd: say(g[k].upd) }, d.src.cal ? cal(d.src.cal) : []);
}
const b = frLeague(F('botola_fr.wikitext')); fromWiki(def('botola'), { team: b.team, res: b.res, tab: b.team, upd: b.upd });
// one team in France starts with a point less
const l1 = J('data/leagues/ligue-1.json'); l1.adj[l1.teams.findIndex(t => t.n === 'Marseille')] = -1; fs.writeFileSync('data/leagues/ligue-1.json', JSON.stringify(l1));

/* squads: names for England, numbers only for the others until the first update */
const PL = J('data/leagues/premier-league.json'), lines = F('squads_pl.txt').trim().split('\n'), ab = PL.teams.map(t => t.n).sort((a, b) => a.localeCompare(b));
const code = 'Arsenal|Aston Villa|Bournemouth|Brentford|Brighton|Chelsea|Coventry City|Crystal Palace|Everton|Fulham|Hull City|Ipswich Town|Leeds United|Liverpool|Manchester City|Manchester United|Newcastle United|Nottingham Forest|Sunderland|Tottenham'.split('|');
const clubs = {}; lines.forEach((l, i) => { const [art, r] = l.split(/=(.*)/s), p = r.split(';'), pos = ['GK', 'DF', 'MF', 'FW']; clubs[PL.teams.findIndex(t => t.n === code[i])] = { art, now: pos.flatMap((k, j) => p[j].split(',').map(n => [n, k, ''])), loan: (p[4] || '').split(',').filter(Boolean).map(x => { const [n, c] = x.split('>'); return [n, '', c] }) } });
const mv = [], cut = (s, me, sep) => s.split(',').filter(Boolean).forEach(x => { const [n, rest] = x.split(sep); const m = rest.match(/^(.*?)(\*|~|\$(.*))?$/), other = m[1].length === 1 ? code[m[1].charCodeAt(0) - 97] : m[1], q = { name: n, fee: m[3] ? '£' + m[3] : m[2] === '~' ? 'free' : m[2] === '*' ? 'loan' : '', kind: m[2] === '*' ? 'loan' : m[2] === '~' ? 'free' : '' }; mv.push(sep === '<' ? { ...q, from: other, to: me } : { ...q, from: me, to: other }) });
F('moves_pl_in.txt').trim().split('\n').forEach(l => cut(l.slice(2), code[l.charCodeAt(0) - 97], '<')); F('moves_pl_out.txt').trim().split('\n').forEach(l => cut(l.slice(2), code[l.charCodeAt(0) - 97], '>'));
const S = shapeSquads(def('premier-league'), PL, clubs, { summer: mv }); S.date = '2026-12-27'; fs.writeFileSync('data/squads/premier-league.json', JSON.stringify(S));
const who = {}; { let id = ''; for (const l of F('squads_names.txt').trim().split('\n')) { if (l[0] === '#') { id = l.slice(1); continue } const [n, r] = l.split('='), p = r.split(';'); who[id + n] = { GK: p[0].split(','), DF: p[1].split(','), MF: p[2].split(','), FW: p[3].split(',') } } }
for (const line of F('squad_counts.txt').trim().split('\n')) { // numbers only: goalkeepers/defenders/midfielders/forwards/out on loan
  const [id, ...r] = line.split('|'), L = J(`data/leagues/${id}.json`), T = Object.fromEntries(L.teams.map(t => [t.n, t.u])), q = { date: '2026-12-27', windows: [], teams: {} };
  for (const x of r) { const m = x.match(/^(.*) (\d+)\/(\d+)\/(\d+)\/(\d+)\/(\d+)$/); if (!T[m[1]]) throw new Error('no team ' + m[1]); q.teams[T[m[1]]] = { now: who[id + m[1]] || { GK: +m[2], DF: +m[3], MF: +m[4], FW: +m[5] }, loan: +m[6], moves: {} } }
  fs.writeFileSync(`data/squads/${id}.json`, JSON.stringify(q)); console.log(id, Object.keys(q.teams).length, 'squads (numbers)');
}
fs.writeFileSync('data/status.json', JSON.stringify(status, null, 1)); console.log(log.join('\n'));
console.log(Object.entries(S.teams).slice(0, 3).map(([u, t]) => u + ' ' + Object.values(t.now).map(x => x.length) + ' loan ' + t.loan.length + ' in ' + t.moves.summer.in.length + ' out ' + t.moves.summer.out.length).join(' | '));
