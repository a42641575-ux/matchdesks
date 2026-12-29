/* One team: the answer, the games to watch, the season so far, the squad. */
import { T, esc, day, when, isMine, longDay, dateOf, usa, of100, tight, said, cap, nameIn, full, brief, words, verb, why, leagueName, inThe, dots, board, enough, partOf, partTeams, link } from './base.js';
import { sw } from './calc.js';
import { lastDays } from './exact.js';
import { lastDay, isLast } from './last.js';

/* ---------- the answer ---------- */
export function answer(D, t, g, picks = {}) {
  const w = words(D, t), a = D.C.ladder[g][t], p = D.C.goal[g][t], left = D.C.now[t].left, u = D.def.unit, tries = T.num(D.C.runs); let big;
  const chance = p >= 1000 || p <= 0 ? '' : ' ' + T.chance(w, of100(p));
  const F = D.E && D.E.team[t]; if (F && left) { // English only: every ending was looked at
    const r = lastDays(F[g], D.L.rem.length, picks), f = T.num; if (!r.yes) return { big: 'It is no longer possible.', sub: `None of the ${f(r.all)} possible endings works.` }; if (r.yes === r.all) return { big: 'It is certain.', sub: `All ${f(r.all)} possible endings work.` };
    const S = [...r.must, ...(r.ways[0] || [])], own = S.every(([q, o]) => D.L.rem[q][o === 0 ? 0 : 1] === t), nm = i => D.L.sport === 'college' ? D.L.teams[i].n : 'the ' + D.L.teams[i].s;
    big = own ? (S.length === left ? (left === 1 ? 'Win the last game.' : left === 2 ? 'Win both games.' : `Win all ${left} games.`) : `Beat ${S.map(([q, o]) => nm(D.L.rem[q][o === 0 ? 1 : 0])).join(' and ')}.`) : `${f(r.yes)} of ${f(r.all)} endings work.`;
    return { big, sub: `${own ? 'That is enough, whatever happens in the other games.' : 'The other games count too.'}${chance}` };
  }
  if (!left) return { big: p > 500 ? T.over_yes : T.over_no, sub: '' };
  if (p >= 1000) { const [b, s] = T.always(tries); return { big: b, sub: s(w) } }
  if (p <= 0) { const [b, s] = T.never(tries); return { big: b, sub: s } }
  if (D.L.sport === 'nfl') {
    const all = a[left], none = a[0]; big = left === 1 ? (all >= 100 ? 'Win the last game.' : `Win the last game and ${all >= 0 ? `it is ${all} of 100` : 'hope'}.`) : all >= 100 ? `Win ${left === 2 ? 'both games' : `all ${left} games`}.` : `Win ${left === 2 ? 'both games' : `all ${left} games`} and it is ${all < 0 ? 'still open' : all + ' of 100'}.`;
    return { big, sub: `${all >= 100 ? `That worked in every try.${chance}` : chance}${none >= 0 && none < 100 ? ` With no more wins it is ${none} of 100.` : ''}`.trim() };
  }
  const m = enough(a, 90);
  if (m === 0) return { big: T.now9(u, w), sub: chance.trim() };
  if (m > 0) { const half = enough(a, 50); return { big: T.need(m, u, left), sub: T.need9 + chance + (half > 0 && half < m ? T.half(half) : '') } }
  return { big: T.all(left), sub: T.allSub(a[a.length - 1], w) + chance };
}
export function ladder(D, t, g) {
  const a = D.C.ladder[g][t], u = D.def.unit, left = D.C.now[t].left, nfl = D.L.sport === 'nfl'; if (!left) return ''; let rows = [];
  if (nfl) rows = a.map((v, i) => [i, v]).filter(r => r[1] >= 0).reverse();
  else { const seen = new Set(); for (const l of [98, 90, 70, 50, 30, 10, 2]) { const m = enough(a, l); if (m >= 0 && !seen.has(m)) { seen.add(m); rows.push([m, a[m]]) } } if (!rows.length) rows.push([a.length - 1, a[a.length - 1]]); else if (enough(a, 98) < 0 && !seen.has(a.length - 1)) rows.unshift([a.length - 1, a[a.length - 1]]) }
  const per = D.L.sport === 'soccer' ? 3 : D.L.sport === 'hockey' ? 2 : 1, more = D.C.total[t] - (nfl ? D.C.now[t].w + D.C.now[t].t / 2 : D.C.now[t].pts);
  return `<table class="lad"><caption>${nfl ? 'What each number of wins was worth' : T.ladder(u)}</caption><tbody>${rows.map(([m, v]) => `<tr><th scope="row">${m === 0 ? T.row.none(u) : m === a.length - 1 && !nfl && m === left * per ? T.row.all(left) : T.row.some(m, u)}</th><td>${dots(Math.round(v / 10))}</td><td class="n">${T.share(v)}</td></tr>`).join('')}</tbody></table>` +
    (nfl ? '' : `<p class="note">${T.expect(words(D, t), Math.round(more), u)}</p>`);
}
/* the last matchday of a soccer season */
export function lastTable(D, t, g) {
  const k = D.L.goals[g].k; if (!k || !isLast(D.L, D.C.now)) return ''; const r = lastDay(D.L, D.C.now, t, k); if (!r) return ''; const x = T.lastDay, own = ((D.C0 || D.C).own[t] || []).find(q => q[1] === g), home = own && D.L.rem[own[0]][0] === t;
  const val = own ? [own[home ? 2 : 4], own[3], own[home ? 4 : 2]] : [-1, -1, -1], say = i => r[i] === 'sure' ? x.sure : r[i] === 'out' ? x.out : r[i] === 'level' ? x.level : x.open(val[i] < 0 ? '?' : said(val[i]));
  return `<div class="fin"><h2>${x.h}</h2><p>${x.p}</p><dl class="who">${[x.win, x.draw, x.loss].map((n, i) => `<div><dt>${n}</dt><dd>${say(i)}</dd></div>`).join('')}</dl></div>`;
}

/* ---------- the last days in win-or-lose sports: every ending looked at (English only) ---------- */
const beat = (D, [g, o]) => { const [h, a] = D.L.rem[g], X = D.L.teams, c = D.L.sport === 'college', n = i => c ? X[i].n : X[i].s, [w, l] = o === 0 ? [h, a] : [a, h]; return `${n(w)} ${c ? 'beats' : 'beat'} ${n(l)}` };
const items = (D, l) => `<ul class="must">${l.map(x => `<li><b>${esc(beat(D, x))}</b><span>${when(D.L, D.L.rem[x[0]])}</span></li>`).join('')}</ul>`;
export function final(D, t, g, picks) {
  const F = D.E && D.E.team[t]; if (!F) return ''; const r = lastDays(F[g], D.L.rem.length, picks), f = T.num, way = r.ways[0];
  if (!r.yes) return `<h2>The door is shut</h2><p>None of the ${f(r.all)} possible endings works.</p>`;
  if (r.yes === r.all) return `<h2>It is certain</h2><p>All ${f(r.all)} possible endings work.</p>`;
  return `<h2>What has to happen</h2><p>${f(r.yes)} of ${f(r.all)} possible endings work.${r.must.length ? ' These results are in every one of them.' : ' No single result is a must.'}</p>${r.must.length ? items(D, r.must) : ''}
  ${way ? `<h2>The shortest sure way</h2><p>${!way.length ? `The ${r.must.length === 1 ? 'result' : 'results'} above ${r.must.length === 1 ? 'is' : 'are'} enough. Nothing in the other games can change it.` : `${r.must.length ? 'Add' : 'Enough:'} ${way.length === 1 ? 'this result' : `these ${way.length}`}, and nothing in the other games can change it.${r.ways.length > 1 ? ` There ${r.ways.length === 2 ? 'is one more way' : `are ${r.ways.length > 40 ? 'more than 40' : r.ways.length - 1} more ways`} as short as this.` : ''}`}</p>${way.length ? items(D, way) : ''}<p class="tabs"><button type="button" data-way='${JSON.stringify([...r.must, ...way])}'>Set ${r.must.length + way.length === 1 ? 'this result' : `these ${r.must.length + way.length} results`}</button></p>` : ''}${D.L.sport === 'nfl' ? '<p class="note">Tied games are left out. They almost never happen.</p>' : ''}`;
}
export function whoNeeds(D, part, g) { // one line for every team that is still open
  const G = D.L.rem.length, open = [], sure = [], out = []; for (const t of partTeams(D, part)) { const F = D.E.team[t]; if (!F) return ''; const r = lastDays(F[g], G); if (r.yes === r.all) sure.push(t); else if (!r.yes) out.push(t); else open.push([t, r]) }
  const n = t => esc(words(D, t).label), say = l => l.map(x => esc(beat(D, x))).join(', ');
  return `<dl class="who">${open.sort((a, b) => b[1].yes - a[1].yes).map(([t, r]) => `<div><dt>${n(t)}</dt><dd>${r.must.length ? `<b>Must:</b> ${say(r.must)}. ` : ''}${r.ways[0] && r.ways[0].length ? `<b>${r.must.length ? 'Then sure with' : 'Sure with'}:</b> ${say(r.ways[0])}.` : r.must.length ? 'That is enough.' : ''}</dd></div>`).join('')}</dl>${sure.length ? `<p><b>Certain already:</b> ${sure.map(n).join(', ')}.</p>` : ''}${out.length ? `<p><b>No longer possible:</b> ${out.map(n).join(', ')}.</p>` : ''}`;
}

/* ---------- where teams finish ---------- */
export const dotRow = (r, n) => Array.from({ length: n }, (_, i) => { const v = r[i] || 0, s = v < 1 ? 0 : Math.max(.14, Math.sqrt(Math.min(1, v / 420))); return `<i style="--s:${s.toFixed(2)}"></i>` }).join('');
export function strip(D, t) {
  const r = D.C.place[t], n = partTeams(D, partOf(D, t)).length, top = r.map((v, i) => [v, i]).sort((a, b) => b[0] - a[0]).slice(0, 3).filter(x => x[0] > 40).sort((a, b) => a[1] - b[1]), thin = n > 24;
  return `<div class="strip${thin ? ' long' : ''}" style="--n:${n}"><div class="sr" aria-hidden="true">${dotRow(r, n)}</div><div class="sl" aria-hidden="true">${Array.from({ length: n }, (_, i) => `<span${n > 12 && i && (i + 1) % (thin ? 8 : 5) && i !== n - 1 ? ` class="q${thin ? ' z' : ''}"` : ''}>${i + 1}</span>`).join('')}</div></div><p>${top.map(([v, i]) => T.finish.at(T.nth(i + 1), said(v))).join(', ')}.</p>`;
}

/* ---------- coming games ---------- */
export const versus = (D, g) => { const [h, a] = D.L.rem[g]; return D.L.sport === 'soccer' ? `${full(D, h)} ${T.v || 'v'} ${full(D, a)}` : `${D.L.teams[a].s} at ${D.L.teams[h].s}` };
export const late = (D, r) => r[2] >= 0 && D.today !== undefined && r[2] < D.today - (r[4] === -1 ? 2 : 0) && !D.def.example; // played, but the result is not in the source yet. A day that is not fixed gets two days more
/* one game: a button for every result. vals = what each result means for one team, or nothing */
export function game(D, g, picks, vals, extra = '', grouped = false) { // grouped: the games of one day stand under one heading
  const r = D.L.rem[g], [h, a] = r, soccer = D.L.sport === 'soccer', on = picks[g], first = soccer ? [0, h] : [2, a], last = soccer ? [2, a] : [0, h];
  const best = vals ? Math.max(...vals.filter(v => v >= 0)) : -1, spread = vals ? best - Math.min(...vals.filter(v => v >= 0)) : 0;
  const b = (o, label) => `<button type="button" data-g="${g}" data-o="${o}" aria-pressed="${on === o}"${vals && vals[o] === best && spread > 4 ? ' class="best"' : ''}><span>${esc(label)}</span>${vals ? `<b>${vals[o] < 0 ? '\u00a0' : tight(vals[o])}</b>` : ''}</button>`;
  return `<li class="gm"><p><b>${esc(versus(D, g))}</b> ${late(D, r) ? `<span>${T.watch.late}</span>` : (D.L.dated || r[2] >= 0) && when(D.L, r, grouped) ? `<span>${when(D.L, r, grouped)}</span>` : ''}</p><div class="bt">${b(first[0], brief(D, first[1]))}${soccer ? b(1, T.watch.draw) : ''}${b(last[0], brief(D, last[1]))}</div>${extra}</li>`;
}
/* whose clock is it? The ready-made page names the time zone, the browser shows the visitor's own time */
export const zoneNote = (D, list) => { const R = list.map(g => D.L.rem[g]), hour = R.some(r => r[4] > 0), open = R.some(r => r[2] >= 0 && r[4] === -1); return hour || open ? `<p class="note">${hour ? `<span data-mine${isMine() ? '' : ' hidden'}>${T.watch.mine} </span>` : ''}${open ? T.watch.open : ''}</p>` : '' };
export function gamesFor(D, t, g, picks) {
  const W = T.watch, w = words(D, t), C0 = D.C0 || D.C, own = C0.own[t].filter(x => x[1] === g), others = C0.cheer[t].filter(x => x[1] === g); if (!own.length && !others.length) return '';
  const p = D.C.goal[g][t]; if (own.length && own.every(x => sw(x) < 8) && !others.length) return `<h2>${W.h}</h2><p>${W.still}</p>`;
  const vals = x => picks[x[0]] !== undefined ? [0, 1, 2].map(o => o === picks[x[0]] ? p : -1) : D.C.all ? D.C.all[g][x[0]] : [x[2], x[3], x[4]];
  const cheer = (x, vs) => { if (t === D.L.rem[x[0]][0] || t === D.L.rem[x[0]][1]) return ''; if (picks[x[0]] !== undefined) return `<p class="ch">${W.set}</p>`; const [h, a] = D.L.rem[x[0]], o = [0, 1, 2].filter(i => vs[i] >= 0).sort((i, j) => vs[j] - vs[i])[0]; if (o === undefined || Math.max(...vs) - Math.min(...vs.filter(v => v >= 0)) < 5) return `<p class="ch">${W.little}</p>`; return `<p class="ch">${o === 1 ? W.forDraw : W.for(esc(words(D, o ? a : h).name))}</p>` };
  const row = x => { const vs = vals(x); return game(D, x[0], picks, vs, cheer(x, vs)) };
  return `<h2>${W.h}</h2><p>${W.p(w, of100(p))}</p>
  ${own.length ? `<h3>${D.L.dated ? W.next(own.length) : W.big}</h3><ul class="gl">${own.map(row).join('')}</ul>${zoneNote(D, own.concat(others).map(x => x[0]))}` : ''}
  ${others.length ? `<h3>${W.cheer}</h3><ul class="gl">${others.map(row).join('')}</ul>` : p > 0 && p < 1000 ? `<p>${W.quiet(w)}</p>` : ''}`;
}

/* ---------- the season so far: one line, week by week ---------- */
const played = (D, t, from, to) => { const L = D.L, o = []; if (!L.pd) return o; L.played.forEach((q, i) => { const d = L.pd[i]; if (d > from && d <= to && (q[0] === t || q[1] === t)) { const home = q[0] === t, me = home ? q[2] : q[3], they = home ? q[3] : q[2]; o.push([d, me, they, home, home ? q[1] : q[0]]) } }); return o.sort((a, b) => a[0] - b[0]) };
export const told = (D, t, from, to) => played(D, t, from, to).map(([d, me, they, home, foe]) => T.story[me > they ? 'won' : me < they ? 'lost' : 'drew'](`${Math.max(me, they)}–${Math.min(me, they)}`, esc(words(D, foe).name), home)).join(', ');
export function storyPoints(D, t, g) { // [[day, chance out of 1000], ...] with today's number at the end
  const H = D.H; if (!H || !H.d.length) return []; const pts = H.d.map((d, i) => [d, H.g[g] && H.g[g][t] ? H.g[g][t][i] : null]).filter(x => x[1] !== null), now = [D.today !== undefined && !D.def.example ? D.today : pts[pts.length - 1][0] + 1, (D.C0 || D.C).goal[g][t]]; if (now[0] > pts[pts.length - 1][0]) pts.push(now); else pts[pts.length - 1] = now; return pts;
}
export function story(D, t, g) {
  const P = storyPoints(D, t, g); if (P.length < 4) return ''; const S = T.story, us = usa(D.L.sport), W = 1000, H = 300, x0 = P[0][0], x1 = P[P.length - 1][0], X = d => (d - x0) / (x1 - x0) * W, Y = v => H - v / 1000 * H, dt = d => T.date(dateOf(d, D.L.y), us);
  let up = 0, dn = 0; for (let i = 1; i < P.length; i++) { const v = P[i][1] - P[i - 1][1]; if (v > (up ? P[up][1] - P[up - 1][1] : 0)) up = i; if (v < (dn ? P[dn][1] - P[dn - 1][1] : 0)) dn = i }
  const line = P.map(([d, v], i) => `${i ? 'L' : 'M'}${X(d).toFixed(1)} ${Y(v).toFixed(1)}`).join(''), mark = i => `<i class="pt" style="left:${(X(P[i][0]) / 10).toFixed(2)}%;top:${(Y(P[i][1]) / H * 100).toFixed(2)}%"></i>`;
  const big = [[up, S.up], [dn, S.down]].filter(([i]) => i && Math.abs(P[i][1] - P[i - 1][1]) >= 40).sort((a, b) => a[0] - b[0]).map(([i, f]) => { const r = told(D, t, P[i - 1][0], P[i][0]); return `<li><b>${f(Math.round(Math.abs(P[i][1] - P[i - 1][1]) / 10), i === P.length - 1 ? dt(P[i][0]) : dt(P[i][0]))}.</b> ${r ? cap(r) + '.' : ''}</li>` });
  const months = []; for (let d = x0; d <= x1; d++) { const q = dateOf(d, D.L.y); if (q.getUTCDate() === 1) months.push([d, q]) } const end = P[P.length - 1];
  return `<h2>${S.h}</h2><p>${S.p(words(D, t), esc(verb(D.def, g)))}</p>
  <div class="ch-w"><div class="ch-y" aria-hidden="true"><span>100</span><span>50</span><span>0</span></div><div class="ch-p" data-story tabindex="0" role="img" aria-label="${esc(P.map(([d, v]) => `${dt(d)}: ${of100(v)}`).join('. '))}"><svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" aria-hidden="true"><path class="gr" d="M0 0H${W}M0 ${H / 2}H${W}M0 ${H}H${W}"/>${months.map(([d]) => `<path class="gr" d="M${X(d).toFixed(1)} 0V${H}"/>`).join('')}<path class="ln" d="${line}"/></svg>${big.length ? [up, dn].filter(i => i && i < P.length - 1).map(mark).join('') : ''}${mark(P.length - 1)}<b class="ch-e${end[1] > 850 ? ' low' : ''}" style="top:${(Y(end[1]) / H * 100).toFixed(2)}%">${tight(end[1])}</b><div class="tip" hidden></div></div><div class="ch-x" aria-hidden="true">${months.map(([d, q]) => `<span style="left:${(X(d) / 10).toFixed(2)}%">${T.month ? T.month(q) : T.day(q, true).split(' ')[1]}</span>`).join('')}</div></div>
  ${big.length ? `<ul class="big-w">${big.join('')}</ul>` : ''}
  <details><summary>${S.table}</summary><div class="scroll"><table class="tb"><thead><tr><th scope="col">${S.week}</th><th scope="col" class="r">${S.chance}</th><th scope="col">${S.results}</th></tr></thead><tbody>${P.map(([d, v], i) => `<tr><th scope="row">${dt(d)}</th><td class="r">${of100(v)}</td><td class="wr">${i ? cap(told(D, t, P[i - 1][0], d)) || cap(S.none) : cap(told(D, t, -99, d)) || S.start}</td></tr>`).join('')}</tbody></table></div></details>`;
}

/* ---------- squads ---------- */
const cnt = x => Array.isArray(x) ? x.length : x || 0, POS = ['GK', 'DF', 'MF', 'FW'], one = k => T.line[k][0];
export function lines(D) { // how every squad compares with the league
  const S = D.S; if (!S) return null; const X = D.L.teams, ok = X.map((t, i) => i).filter(i => S.teams[X[i].u] && S.teams[X[i].u].now), out = { avg: {}, team: {} }, sd = {}; if (ok.length < 8) return null;
  for (const k of POS) { const v = ok.map(i => cnt(S.teams[X[i].u].now[k])), m = v.reduce((a, b) => a + b, 0) / v.length; out.avg[k] = m; sd[k] = Math.sqrt(v.reduce((a, b) => a + (b - m) ** 2, 0) / v.length) || 1 }
  const N = D.C.now, rank = (f, i) => ok.filter(j => f(j) > f(i)).length + 1, per = f => i => N[i].p ? f(N[i]) / N[i].p : 0, gf = per(x => x.gf), ga = per(x => x.ga), m = ok.length;
  for (const i of ok) {
    const now = S.teams[X[i].u].now, c = {}, sc = {}; for (const k of POS) c[k] = cnt(now[k]);
    const atk = rank(gf, i), dfn = rank(j => -ga(j), i); // 1 = most goals, 1 = fewest conceded
    for (const k of POS) sc[k] = (out.avg[k] - c[k]) / sd[k]; sc.FW += (atk / m - .5) * 2.2; sc.DF += (dfn / m - .5) * 2.2; sc.GK = c.GK < 2 ? 3 : -9;
    const best = POS.slice().sort((a, b) => sc[b] - sc[a])[0], need = sc[best] > .62 ? best : null; out.team[i] = { c, atk, dfn, need, how: need ? sc[best] : 0, few: need && ok.every(j => cnt(S.teams[X[j].u].now[need]) >= c[need]), gf: N[i].gf, ga: N[i].ga, p: N[i].p };
  }
  return out;
}
export function reason(D, X, i) { // one plain sentence with the numbers behind it
  const q = X.team[i], k = q.need, S = T.squad; if (!k) return S.close; let s = `${S.count(q.c[k], one(k))}, ${q.few ? S.few : S.lg(X.avg[k].toFixed(1))}.`;
  if (k === 'FW') s += S.scored(q.gf, q.p, q.atk); if (k === 'DF' || k === 'GK') s += S.let(q.ga, q.dfn); return s;
}
export const men = k => `<span class="ds" aria-hidden="true">${Array.from({ length: k }, () => '<i class="on"></i>').join('')}</span>`;
const move = (m, dir) => { const K = T.squad.kind; return `<li><b>${esc(m[0])}</b> <span>${m[1] ? `${dir} ${esc(nameIn(m[1]))}` : ''}${m[3] === 'loan' ? `, ${K.loan}` : m[2] && m[2] !== 'loan' ? `, ${esc(m[2])}` : K[m[3]] ? `, ${K[m[3]]}` : ''}</span></li>` };
export function squadDesk(D, t, X) {
  const u = D.L.teams[t].u, S = D.S && D.S.teams[u], Q = T.squad; if (!S || !X || !X.team[t]) return ''; const q = X.team[t], win = Object.keys(S.moves || {}).includes('winter') ? 'winter' : 'summer', M = (S.moves || {})[win];
  const top = m => m.slice().sort((a, b) => (a[3] === 'loan') - (b[3] === 'loan')), few = (m, d) => `<ul class="mv">${top(m).slice(0, 8).map(x => move(x, d)).join('')}</ul>${m.length > 8 ? `<details><summary>${Q.more(m.length - 8)}</summary><ul class="mv">${top(m).slice(8).map(x => move(x, d)).join('')}</ul></details>` : ''}`;
  return `<h2 id="squad">${Q.h}</h2><p class="mid">${q.need ? Q.points(one(q.need)) : Q.noLine} ${reason(D, X, t)}</p>
  <dl class="sq">${POS.map(k => `<div${k === q.need ? ' class="thin"' : ''}><dt>${T.line[k][1]} <b>${q.c[k]}</b></dt><dd>${men(q.c[k])}<span class="av">${Q.avg} ${X.avg[k].toFixed(1)}</span>${Array.isArray(S.now[k]) ? `<p>${S.now[k].map(esc).join(', ')}</p>` : ''}</dd></div>`).join('')}</dl>
  ${typeof S.loan === 'number' && S.loan ? `<h3>${Q.loan(S.loan)}</h3>` : S.loan && S.loan.length ? `<h3>${Q.loan(S.loan.length)}</h3><p class="lo">${S.loan.map(x => typeof x === 'string' ? esc(x) : `${esc(x[0])} (${esc(x[1])})`).join(', ')}</p>` : ''}
  ${M ? `<div class="io"><div><h3>${win === 'winter' ? Q.inWinter : Q.inSummer}: ${M.in.length}</h3>${M.in.length ? few(M.in, Q.from) : `<p>${Q.nobody}</p>`}</div><div><h3>${win === 'winter' ? Q.outWinter : Q.outSummer}: ${M.out.length}</h3>${M.out.length ? few(M.out, Q.to) : `<p>${Q.nobody}</p>`}</div></div>` : ''}
  <p class="note">${Q.note(longDay(D.S.date))}</p>`;
}
export function squadTable(D, X, ctx, az) {
  const N = D.L.teams, Q = T.squad, ids = Object.keys(X.team).map(Number).sort((a, b) => az ? N[a].n.localeCompare(N[b].n, 'en') : X.team[b].how - X.team[a].how || N[a].n.localeCompare(N[b].n, 'en'));
  const done = i => { const m = (D.S.teams[N[i].u].moves || {}), w = m.winter ? 'winter' : m.summer ? 'summer' : ''; return w ? Q.moves(w, m[w].in.length, m[w].out.length) : '' };
  return `<div class="sqt"><div class="hdr" aria-hidden="true"><span></span><span class="ln">${POS.map(k => `<span>${T.line[k][1]}</span>`).join('')}</span></div>${ids.map(i => { const q = X.team[i]; return `<a href="${ctx.url(D.def.id, N[i].u)}" data-jump="squad"><b>${esc(full(D, i))}</b><span class="ln">${POS.map(k => `<span${k === q.need ? ' class="thin"' : ''}>${men(q.c[k])}</span>`).join('')}</span><span class="why">${q.need ? `<b>${Q.a(one(q.need))}</b> ` : ''}${reason(D, X, i)}${done(i)}</span></a>` }).join('')}</div>`;
}

/* ---------- the page ---------- */
export const setBar = (D, picks, ctx) => { const k = Object.keys(picks).length, S = T.set; return `<div class="setbar"${k ? '' : ' hidden'}><p><b>${S.count(k)}</b> ${S.real(k)}</p><span class="tabs"><button type="button" data-clear>${S.back(k)}</button>${ctx.share ? `<button type="button" data-copy>${S.copy}</button>` : ''}</span></div>` };
export const standsAt = (D, t) => { const s = D.L.sport, now = D.C.now[t], w = words(D, t), part = partOf(D, t); return s === 'soccer' ? T.crumb.soccer(now, w) : s === 'hockey' ? `${T.nth(now.pos)} in the ${D.def.partShort[part]} with ${T.points(now.pts)} from ${T.games(now.p)}` : s === 'college' ? (now.p ? `${now.w} won and ${now.l} lost in the league so far` : 'League games start soon') : `${T.nth(now.pos)} in the ${D.def.partShort[part]}, ${now.w} won and ${now.l} lost${now.t ? `, ${now.t} tied` : ''}` };
export function team(D, t, st, ctx) {
  const w = words(D, t), g = st.goal, A = answer(D, t, g, st.picks), now = D.C.now[t], X = D.X, s = D.L.sport, part = partOf(D, t), G = why(D.def, g), [q1, q2] = T.ask(w), u = D.L.teams[t].u, K = T.keep;
  const row = standsAt(D, t);
  const last = lastTable(D, t, g), way = !D.E && ctx.way(D.def.id, u, D.L.goals[g].id), tale = story(D, t, g), others = partTeams(D, part).filter(i => i !== t);
  let k = 0; const band = html => html ? `<section class="band ${k++ % 2 ? 'paper' : 'ground'}"><div class="in">${html}</div></section>` : '';
  return band(`<p class="crumb"><a href="${ctx.url(D.def.id)}">${esc(leagueName(D.def))}</a><span>${cap(row)}. ${T.crumb.left(now.left)}</span>${X && X.team[t] ? `<a href="${ctx.jump(D.def.id, u)}">${X.team[t].need ? T.crumb.thin(one(X.team[t].need)) : T.crumb.squad}</a>` : ''}</p>
  <h1>${esc(q1)}<span class="nw" style="--n:${verb(D.def, g).length}"><select data-goal aria-label="${T.goalLabel}">${D.L.goals.map((x, i) => `<option value="${i}"${i === g ? ' selected' : ''}>${esc(verb(D.def, i))}</option>`).join('')}</select>${q2}</span></h1>
  <p class="big" aria-live="polite">${esc(A.big)}</p><p class="mid">${esc(A.sub)}</p>${way && now.left ? `<p class="row"><a class="act" href="${way}">${T.way.button}</a></p>` : ''}
  <div class="two"><div><div class="bh"><h2>${cap(said(D.C.goal[g][t]))}</h2><p>${Object.keys(st.picks).length ? T.yours : T.dots}</p></div>${board(D.C.goal[g][t])}</div>
  <div>${D.E ? `<div class="fin">${final(D, t, g, st.picks)}</div>` : last || ladder(D, t, g)}${G ? `<p class="note">${esc(G)}</p>` : ''}</div></div>`) +
    band(`${setBar(D, st.picks, ctx)}<div class="gw">${gamesFor(D, t, g, st.picks) || `<h2>${T.watch.h}</h2><p>${T.watch.none}</p>`}</div>`) +
    band(`<h2>${T.finish.h(w)}</h2>${strip(D, t)}<dl class="alls">${D.L.goals.map((x, i) => { const B = answer(D, t, i, st.picks); return `<div><dt>${esc(T.can(w, verb(D.def, i)))}</dt><dd><b>${esc(tight(D.C.goal[i][t]))}</b><span>${esc(B.big)}${enough(D.C.ladder[i][t], 90) > 0 && s !== 'nfl' && !D.E && D.C.goal[i][t] < 1000 && D.C.goal[i][t] > 0 ? ' ' + T.finish.tail : ''}</span></dd></div>` }).join('')}</dl>`) +
    band(tale) + band(X ? squadDesk(D, t, X) : '') +
    band(`${ctx.ics && K && !D.def.example ? `<h2>${K.h}</h2><div class="keep">${D.L.dated ? `<div><p>${K.calP}</p><p><a class="act alt" href="${ctx.ics(D.def.id, u)}">${K.cal}</a></p></div>` : ''}<div><p>${K.boxP}</p><p><button type="button" class="act alt" data-box="${esc(ctx.box(D.def.id, u))}">${K.copyBox}</button></p></div></div>` : ''}<h2>${esc(T.others(inThe(D.def)))}</h2><p class="links">${others.map(i => { const h = ctx.url(D.def.id, D.L.teams[i].u); return h ? `<a href="${h}">${esc(full(D, i))}</a>` : '' }).filter(Boolean).join(' ')}</p>`);
}
