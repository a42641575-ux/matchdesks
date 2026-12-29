/* A league, the front page, the sport pages, transfers and "how it works". */
import { T, esc, day, when, longDay, usa, skin, of100, tight, said, cap, nameIn, full, brief, words, verb, brand, why, leagueName, inThe, dots, board, enough, partTeams, tabs, link } from './base.js';
import { answer, dotRow, game, versus, squadTable, setBar, men, zoneNote } from './team.js';

const zoneOf = (D, g) => { const G = D.L.goals[g]; return G.k || (G.id === 'playoffs' ? (D.L.sport === 'nfl' ? 7 : 8) : G.id === 'first' ? 1 : D.L.sport === 'nfl' ? 4 : 0) };
export function map(D, part, g, ctx) {
  const X = partTeams(D, part), n = X.length, z = zoneOf(D, g), C = D.C, avg = t => C.place[t].reduce((s, v, i) => s + v * i, 0), ord = X.slice().sort((a, b) => avg(a) - avg(b)), rank = {}, step = n > 24 ? 8 : 5; ord.forEach((t, i) => rank[t] = i);
  return `<div class="map${n > 24 ? ' long' : ''}" style="--n:${n};--g:${z}"><div class="mh" aria-hidden="true"><span>${T.league.finish}</span>${Array.from({ length: n }, (_, i) => `<b${i === 0 || (i + 1) % step === 0 || i === n - 1 ? '' : ` class="q${n > 24 ? ' z' : ''}"`}>${i + 1}</b>`).join('')}<span class="r">${T.league.of}</span></div><div class="mr"><div class="zone"></div>${X.map(t => { const h = ctx.url(D.def.id, D.L.teams[t].u), y = `style="transform:translateY(calc(var(--h)*${rank[t]}))" data-t="${t}"`, in_ = `<b>${esc(brief(D, t))}</b>${dotRow(C.place[t], n)}<em>${tight(C.goal[g][t])}</em>`; return h ? `<a class="tm" href="${h}" ${y}>${in_}</a>` : `<div class="tm" ${y}>${in_}</div>` }).join('')}</div></div>`;
}
const doors = (D, g, ctx) => { // the other pages of this league
  const id = D.def.id, a = [], add = (k, text, extra) => { const h = ctx.go(k, id, extra); if (h) a.push([h, text]) }; add('predictor', T.go.predictor); add('bracket', T.go.bracket); const ids = D.def.goals.map(x => x.id); ids.forEach((x, i) => add('points', T.go.points(verb(D.def, i)), x)); add('rules', T.go.rules);
  return { first: a[0] ? `<p class="row"><a class="act" href="${a[0][0]}">${esc(a[0][1])}</a>${a[1] && D.def.sport !== 'soccer' && ctx.go('bracket', id) ? ` <a class="act alt" href="${a[1][0]}">${esc(a[1][1])}</a>` : ''}</p>` : '', all: a.length > 1 ? `<h2>${T.go.more}</h2><ul class="doorl">${a.map(([h, t]) => `<li><a href="${h}">${esc(t)}</a></li>`).join('')}</ul>` : '' };
};
export function league(D, st, ctx) {
  const W = T.league, g = st.goal, s = D.L.sport, us = usa(s), X = partTeams(D, st.part), left = D.L.rem.length, u = D.def.unit, C = D.C, V = verb(D.def, g), door = doors(D, g, ctx);
  const list = D.L.rem.slice(0, C.watch).map((r, i) => i), stake = {}; C.big.forEach(b => stake[b[0]] = b);
  const shown = s === 'soccer' ? Math.min(20, D.L.teams.length) : 16, byDay = []; if (D.L.dated) for (const i of list.slice(0, st.more ? 60 : shown)) { const r = D.L.rem[i], d = r[2], open = r[4] === -1, l = byDay.find(x => x[0] === d && x[2] === open); if (l) l[1].push(i); else byDay.push([d, [i], open]) } else byDay.push([-1, C.big.map(b => b[0])]); byDay.sort((a, b) => a[0] - b[0] || !!a[2] - !!b[2]);
  const tell = i => { const b = stake[i]; if (!b || !b[2].length) return ''; const [t, gi, v] = b[2][0]; if (v < 40) return ''; return `<p class="ch">${W.moves(esc(words(D, t).label), Math.round(v / 10), esc(verb(D.def, gi)))}</p>` };
  const order = X.slice().sort((a, b) => C.now[a].pos - C.now[b].pos), pts = t => { const n = C.now[t]; return s === 'soccer' || s === 'hockey' ? n.pts : `${n.w}–${n.l}${n.t ? '–' + n.t : ''}` };
  const nd = (t, l) => { const p = C.goal[g][t]; if (p <= 0) return W.out; if (s === 'nfl') return p >= 1000 ? W.done : ''; const m = enough(C.ladder[g][t], l); return m < 0 ? (p >= 1000 ? W.done : W.tooMany) : m === 0 ? (p >= 1000 ? W.done : W.enough) : '+' + m };
  let k = 0; const band = html => html ? `<section class="band ${k++ % 2 ? 'paper' : 'ground'}"><div class="in">${html}</div></section>` : '', upto = D.L.last ? ' ' + W.upto(longDay(D.L.last, us)) : '', who = D.C.who && !Object.keys(st.picks).length;
  return band(`<h1>${esc(left ? W.h(leagueName(D.def)) : W.hOver(leagueName(D.def), D.def.season))}</h1>
  <p class="mid">${left ? W.p(left, T.num(C.runs), upto, Object.keys(st.picks).length > 0) : W.pOver.call ? W.pOver(D.def) : W.pOver}</p>
  ${tabs(W.goals, D.L.goals.map((x, i) => [i, brand(D.def, i)]), g, 'goalb')}${D.L.groups ? tabs(W.parts, D.def.parts.map((x, i) => [i, x]), st.part, 'part') : ''}
  ${map(D, st.part, g, ctx)}
  <p class="note">${W.note(esc(V), esc(why(D.def, g)))}</p>${door.first}`) +
    (left ? band(`${setBar(D, st.picks, ctx)}<h2>${D.L.dated ? W.set : W.setBig}</h2><p>${W.tap}</p>
  ${byDay.map(([d, l, open]) => `${d >= 0 ? `<h3>${open ? cap(T.about(day(d, us, D.L.y))) : day(d, us, D.L.y)}</h3>` : ''}<ul class="gl sm">${l.map(i => game(D, i, st.picks, null, tell(i), true)).join('')}</ul>`).join('')}${D.L.dated ? zoneNote(D, byDay.flatMap(x => x[1])) : ''}
  ${D.L.dated && !st.more && C.watch > shown ? `<p class="tabs"><button type="button" data-more>${W.more}</button></p>` : ''}`) : '') +
    (who ? band(`<h2>Who needs what to ${esc(V)}</h2><p>${left} games are left, so there are ${T.num(2 ** left)} ways the season can end. We looked at every one.</p>${D.C.who[st.part][g]}`) : '') +
    band(`<h2>${s === 'nfl' ? 'The table now' : W.needed(u, esc(V))}</h2>
  <div class="scroll"><table class="tb"><thead><tr><th scope="col">${W.now}</th><th scope="col">${W.team}</th><th scope="col" class="r">${s === 'soccer' || s === 'hockey' ? W.points : W.wl}</th><th scope="col" class="r lo">${W.left}</th>${s === 'nfl' ? '' : `<th scope="col" class="r lo">${W.half}</th><th scope="col" class="r">${W.nine}</th>`}<th scope="col" class="r">${W.chance}</th></tr></thead><tbody>
  ${order.map(t => `<tr><td>${C.now[t].pos}</td><th scope="row">${link(ctx.url(D.def.id, D.L.teams[t].u), esc(full(D, t)))}</th><td class="r">${pts(t)}</td><td class="r lo">${C.now[t].left}</td>${s === 'nfl' ? '' : `<td class="r lo">${nd(t, 50)}</td><td class="r">${nd(t, 90)}</td>`}<td class="r"><b>${esc(tight(C.goal[g][t]))}</b></td></tr>`).join('')}</tbody></table></div>`) +
    band(D.X ? `<h2>${T.squad.table}</h2><p>${T.squad.tableP}</p>${squadTable(D, D.X, ctx)}<p class="note">${T.squad.src(longDay(D.S.date))}</p>` : '') + band(door.all);
}

export function transfers(H, id, D, ctx) {
  const A = H.transfers, me = A.find(x => x.id === id), W = me.window;
  return `<section class="band ground"><div class="in"><h1>What does every squad still need?</h1>
  <p class="big">${esc(H.windowLine)}</p>
  <p class="mid">Every dot below is a player: goalkeepers, defenders, midfielders, forwards. The marked line is where a club looks short: fewer players than the others, few goals scored or many let in.</p>
  ${tabs('League', A.map(x => [x.id, x.name]), id, 'tl')}</div></section>
  <section class="band paper"><div class="in"><h2>${esc(me.name)}</h2><p>${W ? `The window is open from ${longDay(W[0])} to ${longDay(W[1])}. ` : ''}The clubs that look most in need come first.</p>${me.moves && me.moves.length ? `<h3>${me.winter ? 'The biggest moves this winter' : 'The biggest moves of last summer'}</h3><ul class="mv two-c">${me.moves.map(m => `<li><b>${esc(m[0])}</b> <span>${esc(m[1])} to ${esc(m[2])}, ${esc(m[3])}</span></li>`).join('')}</ul><h3>Squads</h3>` : ''}${D && D.X ? squadTable(D, D.X, ctx) + `<p class="note">Squad lists: Wikipedia, ${longDay(D.S.date)}. Counting players says who is short. It cannot see injuries, age or form.</p>` : '<p>Loading the squads.</p>'}</div></section>`;
}

const versusShort = x => x.sport === 'soccer' ? `${nameIn(x.h)} ${T.v || 'v'} ${nameIn(x.a)}` : `${x.a} at ${x.h}`;
const tile = (b, ctx) => { const W = T.home, d = { id: b.league, goals: [{ id: b.gid, verb: b.verb }] }, win = i => i === 1 ? W.draw : W.win(b.sport === 'soccer' ? nameIn(i ? b.a : b.h) : b[i ? 'aw' : 'hw'], b.sport === 'college'), href = ctx.url(b.league, b.u) || ctx.url(b.league), team = b.sport === 'soccer' ? nameIn(b.team) : b.team; return `<a class="tile ${skin(b.sport)}" href="${href}"><p>${esc((T.leagues && T.leagues[b.league]) || b.lname)}, ${when({ sport: b.sport, y: b.y, tz: b.tz }, [0, 0, b.day, 0, b.k])}</p><h3>${esc(versusShort(b))}</h3><p>${esc(W.to(team, verb(d, 0)))}</p><dl>${b.vals.map(([o, v]) => `<div><dt>${esc(win(o))}</dt><dd>${dots(Math.round(v / 100))}<b>${tight(v)}</b></dd></div>`).join('')}</dl></a>` };
export const tiles = (list, ctx) => `<div class="tiles">${list.map(b => tile(b, ctx)).join('')}</div>`;
const leagueRow = (l, ctx) => `<li><a href="${ctx.url(l.id)}"><b>${esc((T.leagues && T.leagues[l.id]) || l.name)}</b><span>${esc(l.fav)}</span></a></li>`;
/* doors from the front pages: the predictors, and the questions that come back every season */
const playTiles = (H, ctx) => H.play.length ? `<h2>${T.home.play}</h2><p class="mid">${T.home.playP}</p><div class="plays">${H.play.map(p => `<a class="play ${skin(p.sport)}" href="${ctx.go('predictor', p.id)}"><b>${esc(p.text)}</b><span>${esc(p.left)}</span></a>`).join('')}</div>` : '';
const askList = (H, ctx) => H.ask.length ? `<h2>${T.home.ask}</h2><ul class="doorl">${H.ask.map(a => `<li><a href="${ctx.go(...a.at)}">${esc(a.text)}</a></li>`).join('')}</ul>` : '';
const pile = list => list.filter(Boolean).map((x, i) => x.html || `<section class="band ${i % 2 ? 'paper' : 'ground'}"><div class="in">${x}</div></section>`).join('');
export function home(H, ctx) {
  const X = H.hero, W = T.home;
  return pile([{ html: `<section class="band ground"><div class="in hero"><div><h1>${W.h}</h1>
  <p class="mid">${W.p}</p>
  <label class="finder"><span>${W.find}</span><input type="search" data-search autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="${W.ph}"></label><div class="hits" data-hits></div>
  <p class="links">${H.popular.map(p => `<a href="${ctx.url(p.league, p.u)}">${esc(p.n)}</a>`).join(' ')}</p></div>
  ${X ? `<a class="card ${skin(X.sport)}" href="${ctx.url(X.league, X.u)}"><h2>${esc(X.Name)}: ${said(X.p)} to ${esc(X.verb)}</h2>${board(X.p)}<p>${esc(X.line)}</p></a>` : ''}</div></section>` },
  playTiles(H, ctx),
  H.big.length ? `<h2>${H.soon ? W.big : 'The next big games'}</h2>${tiles(H.big, ctx)}` : '',
  H.movers && H.movers.length ? `<h2>Whose week was it?</h2><p class="mid">The biggest jumps and falls of the last week.</p>${movers(H.movers.slice(0, 8), ctx)}${ctx.go('week') ? `<p class="row"><a class="act alt" href="${ctx.go('week')}">All the big moves</a></p>` : ''}` : '',
  `<h2>${W.pick}</h2><p>${W.pickP}</p><div class="doors">${H.sports.map(s => `<div class="b-${s.skin}"><h3><i></i>${esc(s.name)}</h3><ul>${s.leagues.filter(l => ctx.url(l.id)).map(l => leagueRow(l, ctx)).join('')}</ul></div>`).join('')}</div>`,
  H.thin.length && { html: `<section class="band ground soccer"><div class="in"><h2>${esc(H.windowLine)}</h2><p class="mid">Who is short of what? Every dot is a player.</p><div class="sqt">${H.thin.map(x => `<a href="${ctx.url(x.league, x.u)}" data-jump="squad"><b>${esc(x.n)}</b><span class="ln">${x.c.map((k, i) => `<span${i === x.need ? ' class="thin"' : ''}>${men(k)}</span>`).join('')}</span><span class="why"><b>${esc(x.what)}</b> ${esc(x.why)}</span></a>`).join('')}</div><p class="row"><a class="act" href="${ctx.url('transfers')}">See every squad</a></p></div></section>` },
  askList(H, ctx),
  `${weekly(H.weekly)}<p class="row"><a class="act alt" href="${ctx.url('how-it-works')}">How it works</a></p>`]);
}
export function homeIn(H, ctx) {
  const W = T.home;
  return pile([`<h1>${W.h}</h1><p class="mid">${W.p}</p>
  <label class="finder"><span>${W.find}</span><input type="search" data-search autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="${W.ph}"></label><div class="hits" data-hits></div>`,
  playTiles(H, ctx),
  `<h2>${W.pick}</h2><p>${W.pickP}</p><div class="doors one"><div class="b-soccer"><ul>${H.leagues.map(l => leagueRow(l, ctx)).join('')}</ul></div></div>`,
  H.big.length ? `<h2>${W.big}</h2>${tiles(H.big, ctx)}` : '',
  askList(H, ctx)]);
}
export const movers = (list, ctx) => `<ol class="mov">${list.map(m => { const up = m.to > m.from; return `<li><a href="${ctx.url(m.league, m.u)}"><span class="mv-n"><b>${esc(m.n)}</b> <span>${esc(m.lname)}, to ${esc(m.verb)}</span></span><span class="mv-b" aria-hidden="true"><i style="left:${Math.min(m.from, m.to) / 10}%;width:${Math.abs(m.to - m.from) / 10}%"></i><u style="left:${m.from / 10}%"></u><s style="left:${m.to / 10}%"></s></span><span class="mv-v">${tight(m.from)} <span aria-hidden="true">${up ? '↗' : '↘'}</span><span class="vh">to</span> <b>${tight(m.to)}</b></span>${m.why ? `<span class="mv-w">${esc(m.why)}</span>` : ''}</a></li>` }).join('')}</ol>`;
export function weekly(A) { // the big test: every matchday of old seasons
  return `<h2>How often are we right?</h2><p class="mid">We played ${A.seasons} old soccer seasons again, from 1995 to 2026. After every matchday we asked: who wins the league, who finishes in the top four, who stays up? That makes ${T.num(A.total)} answers. Then we looked at what really happened.</p>${right(A)}`;
}
const right = A => `<table class="hon"><thead><tr><th scope="col">We said about</th><th scope="col">It happened in</th></tr></thead><tbody>${A.ten.slice().reverse().map(r => `<tr><th scope="row">${Math.round(r.said)} of 100</th><td><span class="ds" aria-hidden="true">${Array.from({ length: 20 }, (_, i) => `<i${i < Math.round(r.was / 5) ? ' class="on"' : ''}></i>`).join('')}</span><b>${Math.round(r.was)}</b></td></tr>`).join('')}</tbody></table>`;
export function honest(A) {
  return `<h2>The same test with all sports, around Christmas</h2><p class="mid">We went back to ${T.num(A.total)} old questions such as “does this team finish in the top four?” and answered them with what was known around Christmas. Then we looked at what really happened.</p>${right(A)}`;
}
export function hub(H, sport, ctx) {
  const S = H.sports.find(s => s.id === sport), by = {}; for (const l of S.leagues.filter(l => ctx.url(l.id))) (by[l.country || ''] = by[l.country || ''] || []).push(l); const first = ['England', 'Europe', 'Spain', 'Italy', 'Germany', 'France'], at = c => first.includes(c) ? first.indexOf(c) : 9, groups = Object.entries(by).sort((a, b) => at(a[0]) - at(b[0]));
  return `<section class="band ground"><div class="in"><h1>${esc(S.name)}: what every team still needs</h1><div class="doors${groups.length < 2 ? ' one' : ''}">${groups.map(([c, L]) => `<div class="b-${S.skin}">${groups.length > 1 ? `<h3>${esc(cap(c))}</h3>` : ''}<ul>${L.map(l => leagueRow(l, ctx)).join('')}</ul></div>`).join('')}</div></div></section>
  ${S.big.length ? `<section class="band paper"><div class="in"><h2>${H.soon ? 'The games that change the most this week' : 'The next big games'}</h2>${tiles(S.big, ctx)}</div></section>` : ''}`;
}
export function how(H, ctx) {
  const A = H.accuracy;
  return `<section class="band ground"><div class="in read"><h1>How it works</h1>
  <p class="mid">We know which games are left. We know how strong every team has been. So we play the rest of the season, game by game, with a little luck in every game, and look at the final table. Then we do it again, 40,000 times.</p>
  <h2>How strong is a team?</h2><p>In soccer we use the goals for and against this season, the opponents, and last season. In the American sports we use the winning margins. In the Champions League and the Europa League we start from the UEFA points of every club and let this season’s games change them. Playing at home counts too. Injuries, sold players and new coaches are not in it.</p>
  <h2>What is “enough in 9 of 10 tries”?</h2><p>In each try we look at the last rival the team has to pass and note its total. If 38 more points beat that rival in 9 of 10 tries, we say 38.</p>
  <h2>What does “Show me how” do?</h2><p>It plays thousands of seasons and keeps the ones in which your team makes it. Then it shows the most believable of them. When the chance is very small, we give your team a push until it works, so the way can look like a dream. That is the point.</p>
  <h2>The last days are different</h2><p>When 16 games or fewer are left in the American leagues, we stop guessing. Sixteen games can end in 65,536 ways, and we look at every one. Then the pages say which results have to happen and which few results make it certain. In the NFL that is the last weekend, in college basketball the last week.${H.example ? ` <a href="${ctx.url(H.example)}">See it on a real week: SEC basketball, 3 March 2026</a>.` : ''} In soccer the last matchday has too many endings for that. There we work out for every team what a win, a draw and a defeat make sure of. We tried that rule on 154 old last days. It was never wrong.</p>
  <h2>When teams finish level</h2><p>Every league has its own rules: goal difference first in England, the games between the two teams first in Spain and Italy, seven steps and more in the NFL. We use them. On old seasons they gave the real playoff order in all 48 NFL conferences since 2002, all five NBA seasons and all four NHL seasons we checked, and 81 of 84 groups of level teams in Spain, Italy and France. The other three were settled by points taken away, an extra game or a rule that has changed since. College leagues keep some rules of their own, so there two level teams can come out the other way round.</p>
  <h2>What it cannot do</h2><p>It does not know the future. A 90 fails one time in ten. We chose a few settings on some of the same old seasons we tested on, so expect real life to be a little rougher than the lists below.</p></div></section>
  <section class="band paper"><div class="in">${weekly(H.weekly)}${honest(A)}<p class="note">The test covers ${Object.values(A.seasons).map(esc).join('; ')}.</p></div></section>
  <section class="band ground"><div class="in read"><h2 id="sources">Where the numbers come from</h2><ul class="src"><li>Soccer results in England, Spain, Italy, Germany and France: <a href="https://github.com/datasets/football-datasets">football-datasets</a>, public domain. Dates of coming games: <a href="https://github.com/openfootball/football.json">openfootball</a>, public domain.</li><li>Results of the European cups, of the other leagues in Europe, Africa and Brazil, squads and moves: <a href="https://en.wikipedia.org/">Wikipedia</a>, CC BY-SA 4.0. We show a league only while its list of results and its table agree.</li><li>NBA, NHL and college games: <a href="https://github.com/sportsdataverse/sportsdataverse-data">SportsDataverse</a>, CC BY 4.0. NFL games: <a href="https://github.com/nflverse/nfldata">nflverse</a>, CC BY 4.0.</li></ul>
  <p>We turn these lists into chances ourselves. Matchdesks is not connected with any league or club. It is not made for betting.</p>
  <h2>What we keep about you</h2><p>No account and no cookies. The results you set stay in your own browser. If we count visits, we do it without knowing who you are.</p>${H.contact ? `<h2>Found a mistake?</h2><p>Write to <a href="mailto:${esc(H.contact)}">${esc(H.contact)}</a>.</p>` : ''}</div></section>`;
}
/* the frame around every page. langs: [[name, address], ...] the same page in other languages */
export const frame = (inner, sk, ctx, here = '', langs = []) => `<div class="page ${sk}"><a class="skip" href="#main">${T.skip}</a><header class="hd"><a class="wm" href="${ctx.url('')}">Matchdesks</a><nav aria-label="${T.sports}">${T.menu.filter(([k]) => ctx.url(k)).map(([k, n]) => `<a href="${ctx.url(k)}"${here === k ? ' aria-current="page"' : ''}>${n}</a>`).join('')}</nav></header><main id="main">${inner}</main>
<footer class="ft"><div class="in"><p><a class="wm" href="${ctx.url('')}">Matchdesks</a></p><p>${T.how.foot}</p><p><a href="${ctx.howto || ctx.url('how-it-works')}">${T.how.link}</a></p>${langs.length ? `<p class="lang">${langs.map(([n, h, c]) => `<a href="${h}"${c ? ` lang="${c}" hreflang="${c}"` : ''}>${n}</a>`).join(' ')}</p>` : ''}</div></footer></div>`;
