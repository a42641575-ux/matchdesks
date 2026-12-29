/* Checks the tie rules, the last matchday and "Show me how" on old seasons and today's leagues. node tests/rules.test.mjs */
import fs from 'node:fs'; import path from 'node:path';
import { LEAGUES } from '../leagues.mjs'; import { soccerState, soccerOrder } from '../src/engine.js'; import { lastDay } from '../src/last.js'; import { standing } from '../src/calc.js'; import { tableOf, reached } from '../src/table.js'; import { findWay } from '../src/path.js'; import { inTable, boxes, clubPoints } from '../scripts/wiki.mjs';
const root = path.dirname(path.dirname(new URL(import.meta.url).pathname)), read = f => JSON.parse(fs.readFileSync(path.join(root, f), 'utf8')); let failed = 0; const ok = (n, c, x = '') => { console.log((c ? 'ok   ' : 'WRONG') + ' ' + n, c ? '' : x); if (!c) failed++ };
const OLD = read('tests/fixtures/old_seasons.json'), code = c => c >= 'a' ? c.charCodeAt(0) - 97 : c.charCodeAt(0) - 65;
for (const k in OLD) {
  const O = OLD[k], def = LEAGUES.find(l => l.id === k.split(' ')[0]), T = O.teams.split('|'), big = T.length > 26, at = c => big ? 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz'.indexOf(c) : code(c), G = [...O.games.matchAll(/([A-Za-z])([A-Za-z])(\d)(\d)/g)].map(m => [at(m[1]), at(m[2]), +m[3], +m[4]]), L = { sport: 'soccer', teams: T.map(n => ({ n, u: n })), played: G, rem: [], adj: T.map(() => 0), rules: def.rules, goals: def.goals };
  const order = tableOf(L, null).parts[0].map(i => T[i]); if (O.order) ok(`${k}: all ${T.length} places as in the real table`, order.join('|') === O.order, order.join('|'));
  else {
    ok(`${k}: teams on the same points in the right order`, O.level.split('|').every(x => { const t = x.split('>'); return t.every((n, i) => !i || order.indexOf(n) === order.indexOf(t[i - 1]) + 1) }), order.join(', '));
    const seen = new Set(), last = []; for (let i = G.length - 1; i >= 0 && last.length < T.length / 2; i--) { const g = G[i]; if (seen.has(g[0]) || seen.has(g[1])) continue; seen.add(g[0]); seen.add(g[1]); last.push(i) } // the last game of every team
    const M = { ...L, played: G.filter((g, i) => !last.includes(i)), rem: last.map(i => [G[i][0], G[i][1], 0]) }, now = standing(M); let sure = 0, out = 0, wrong = 0;
    T.forEach((n, t) => { const g = G[last.find(i => G[i][0] === t || G[i][1] === t)], mine = g[2] === g[3] ? 1 : (g[2] > g[3]) === (g[0] === t) ? 0 : 2; for (const x of def.goals) { const v = lastDay(M, now, t, x.k)[mine], made = order.indexOf(n) < x.k; if (v === 'sure') { sure++; if (!made) wrong++ } if (v === 'out') { out++; if (made) wrong++ } } });
    ok(`${k}: last day, ${sure} times sure and ${out} times out, never wrong`, !wrong && sure > 20 && out > 10);
  }
}
for (const [id, name] of [['premier-league', 0], ['botola', 0], ['nfl', 0], ['nhl', 0], ['champions-league', 0]]) {
  let L; try { L = read(`data/leagues/${id}.json`) } catch { continue } L.goals = LEAGUES.find(l => l.id === id).goals; if (!L.rem.length) continue; let good = 0, n = 0;
  for (const t of [name, 5, 11]) for (let g = 0; g < L.goals.length; g++) { const w = await findWay(L, t, g, [], { fits: r => reached(L, tableOf(L, r), t, g) }); if (!w) continue; n++; if (reached(L, tableOf(L, w.res), t, g)) good++ }
  ok(`${id}: "Show me how" ends where it says (${good} of ${n})`, n > 0 && good === n);
}
/* the three ways results are written on Wikipedia for the newer leagues */
const t = inTable(`x {{#invoke:Sports table|main|style=WDL\n|name_WRE=[[Wrexham A.F.C.|Wrexham]] |name_QPR=[[Queens Park Rangers F.C.|Queens Park Rangers]]\n|match_WRE_QPR=[https://a.b 2–1]\n|match_QPR_WRE=\n}}`); ok('results inside the table', t && t.res.length === 1 && t.res[0].join() === 'WRE,QPR,2,1' && t.team.WRE.name === 'Wrexham', JSON.stringify(t));
const b = boxes(`==Matches==\n===Matchday 7===\n{{football box collapsible\n|date={{Start date|2027|1|19|df=y}}\n|time=18:45\n|team1=[[Bayern Munich|Bayern]] {{fbaicon|GER}}\n|score=3‒1 <!-- x -->\n|team2={{fbaicon|ENG}} [[Arsenal F.C.|Arsenal]]\n|goals1=x\n}}\n===Matchday 8===\n{{#invoke:football box|collapsible\n|date={{Start date|2027|1|27|df=y}}\n|team1=[[Lille OSC|Lille]] {{fbaicon|FRA}}\n|score=\n|team2={{fbaicon|ESP}} [[Real Betis]]\n}}`); ok('European games one by one', b.length >= 1 && b[0].h === 'Bayern' && b[0].x === 3 && b[0].y === 1 && b[0].hc === 'GER' && b[0].r === 7 && b[0].t === '2027-01-19', JSON.stringify(b));
const p = clubPoints(`==Format==\n===Tiebreakers===\nTeams will be ranked according to [[points]].\n==Teams and seeding==\n{| class="wikitable"\n|+Pot 1\n!Team\n|-\n|{{#invoke:flag|fbaicon|ESP}} [[Real Madrid CF|Real Madrid]] || {{Cref2|TH}}\n|136.000\n|-style="background-color:#BBF3BB"\n|{{#invoke:flag|fbaicon|ENG}} [[Arsenal F.C.|Arsenal]] ||\n|98.000<ref>x</ref>\n|}\n==Draw==\n`); ok('UEFA points of the clubs', p['Real Madrid'] === 136 && p.Arsenal === 98, JSON.stringify(p));
console.log(failed ? failed + ' WRONG' : 'All right.'); process.exit(failed ? 1 : 0);
