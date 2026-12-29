/* What happens after a tap: other goal, a result set by the visitor, the predictor, search. Pages work without it as plain text. */
import * as V from './views.js';
import { begin } from './calc.js';
import { fromText } from './exact.js';
import { favourites, oneSeason, findWay } from './path.js';
import { tableOf, reached } from './table.js';

export function start({ ctxOf, getLeague, getHome, getExact, getOld, defs, iso, single, words, map }) { // iso: the day on which the pages were made
  const root = document.getElementById('app'), cache = {}, memo = {}; let st = null, D = null, job = 0, list = null, lang = document.documentElement.lang.slice(0, 2) || 'en', ctx = null, loading = null;
  const speak = l => { lang = words[l] ? l : 'en'; V.setWords(words[lang]); ctx = ctxOf(words[lang]) }; speak(lang); V.useMyTime();
  const dayNo = y => Math.floor((Date.parse(iso + 'T12:00Z') - Date.UTC(y, 7, 1)) / 864e5);
  for (const x of root.querySelectorAll('time[datetime]')) x.textContent = V.myTime(new Date(x.getAttribute('datetime')), 'us' in x.dataset, x.dataset.head); for (const x of root.querySelectorAll('[data-mine]')) x.hidden = false; // the hours of the games in the visitor's own time
  const store = { get: k => { if (memo[k]) return memo[k]; try { return JSON.parse(sessionStorage.getItem('md:' + k)) } catch { return null } }, set: (k, v) => { memo[k] = v; try { sessionStorage.setItem('md:' + k, JSON.stringify(v)) } catch { } } };
  const keep = { get: k => { if (memo['p' + k] !== undefined) return memo['p' + k]; try { return localStorage.getItem('md:p:' + k) || '' } catch { return '' } }, set: (k, v) => { memo['p' + k] = v; try { v ? localStorage.setItem('md:p:' + k, v) : localStorage.removeItem('md:p:' + k) } catch { } } };
  async function open(id) {
    if (!cache[id]) { const j = await getLeague(id), d = { def: defs[id], L: { ...j.L, goals: defs[id].goals }, C: j.C, C0: j.C, S: j.S || null, H: j.H || null, today: dayNo(j.L.y), E: j.exact ? { team: {} } : null }; d.X = V.lines(d); cache[id] = d } const d = cache[id]; d.groups = null; return d;
  }
  /* results set by the visitor are kept as "home-away" so they survive new data */
  const packed = d => { const o = {}; for (const k in st.picks) { const r = d.L.rem[k]; o[r[0] + '-' + r[1]] = st.picks[k] } return o };
  const unpack = (d, o) => { const p = {}; if (o) d.L.rem.forEach((r, i) => { const v = o[r[0] + '-' + r[1]]; if (v !== undefined && Object.keys(p).length < 60) p[i] = v }); return p };
  /* the predictor keeps all games: two bits for every game of the season, in an order that does not change when games are played */
  const season = d => { const n = d.L.teams.length, a = d.L.played.map((g, i) => [g[0] * n + g[1], d.L.pd ? d.L.pd[i] : 0, -1]).concat(d.L.rem.map((g, i) => [g[0] * n + g[1], g[2] < 0 ? 999 : g[2], i])); return a.sort((p, q) => p[0] - q[0] || p[1] - q[1]) };
  const encode = (d, set) => { const s = season(d), b = new Uint8Array(Math.ceil(s.length / 4)); let any = false; s.forEach((x, i) => { const v = x[2] < 0 ? 0 : set[x[2]] + 1; if (v) any = true; b[i >> 2] |= v << (i & 3) * 2 }); return any ? btoa(String.fromCharCode(...b)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '') : '' };
  const decode = (d, t) => { const set = d.L.rem.map(() => -1); if (!t) return set; try { const b = Uint8Array.from(atob(t.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0)), s = season(d); if (b.length !== Math.ceil(s.length / 4)) return set; s.forEach((x, i) => { const v = b[i >> 2] >> (i & 3) * 2 & 3; if (x[2] >= 0 && v) set[x[2]] = v - 1 }) } catch { } return set };

  function morph(a, b) { // change the page in place, so dots grow and rows move
    if (a.nodeType !== b.nodeType || a.nodeName !== b.nodeName) { a.replaceWith(b); return }
    if (a.nodeType === 3) { if (a.data !== b.data) a.data = b.data; return } if (a.nodeType !== 1) return;
    for (const x of [...a.attributes]) if (!b.hasAttribute(x.name) && x.name !== 'open') a.removeAttribute(x.name);
    for (const x of b.attributes) if (a.getAttribute(x.name) !== x.value) a.setAttribute(x.name, x.value);
    const A = [...a.childNodes], B = [...b.childNodes]; B.forEach((n, i) => A[i] ? morph(A[i], n) : a.append(n)); for (let i = B.length; i < A.length; i++) A[i].remove();
    if (a.nodeName === 'SELECT') a.selectedIndex = [...a.options].findIndex(o => o.hasAttribute('selected'));
  }
  const hugs = window.CSS && CSS.supports('field-sizing', 'content');
  function hug() { if (hugs) return; for (const x of root.querySelectorAll('h1 select')) { const c = getComputedStyle(x), r = document.createElement('span'); r.style.cssText = `position:absolute;visibility:hidden;white-space:nowrap;font:${c.font};font-family:${c.fontFamily};font-size:${c.fontSize}`; r.textContent = x.selectedOptions[0] ? x.selectedOptions[0].text : ''; document.body.append(r); x.style.width = r.offsetWidth + Math.ceil(parseFloat(c.fontSize) * .44) + 'px'; r.remove() } }
  const body = () => ({ team: () => V.team(D, st.t, st, ctx), league: () => V.league(D, st, ctx), transfers: () => V.transfers(st.H, st.league, D, ctx), predictor: () => V.predictor(D, st, ctx), bracket: () => V.bracket(D, st, ctx), rules: () => V.rules(D, ctx), points: () => V.points(D, st.goal, st.O, ctx) })[st.view]();
  function draw() { const m = document.getElementById('main'), x = document.createElement('main'); x.id = 'main'; x.innerHTML = body(); morph(m, x); hug() }
  async function recalc() {
    const id = ++job, d = D; store.set(st.league, packed(d)); if (!Object.keys(st.picks).length) { d.C = d.C0; draw(); return }
    draw(); const c = begin(d.L, { today: d.today, picks: st.picks, focus: st.view === 'team' ? st.t : -1 });
    for (let k = 1; k <= 10; k++) { await new Promise(r => setTimeout(r)); if (id !== job) return; c.run(1000); if (k === 1 || k === 4 || k === 10) { d.C = c.out(); draw() } }
  }
  /* the predictor */
  const goalIndex = (d, id) => Math.max(0, d.def.goals.findIndex(g => g.id === id));
  async function way() {
    const id = ++job, d = D, t = st.me, P = words[lang].pre, name = words[lang].goal ? V.brief(d, t) : V.words(d, t).name, g = st.goal, X = tableOf(d.L, null), ahead = []; for (const p of X.nested ? X.parts.map(x => x.flat()) : X.parts) if (p.includes(t)) for (const q of p) { if (q === t) break; ahead.push(q) }
    st.msg = P.looking; draw(); await new Promise(r => setTimeout(r, 30)); const w = await findWay(d.L, t, g, ahead, { seed: 5 + job, fits: res => reached(d.L, tableOf(d.L, res), t, g), rest: () => new Promise(r => setTimeout(r)) }); if (id !== job) return;
    const short = V.bare(d.def, g); if (!w) { st.msg = P.noWay(name, short); draw(); return }
    let a = 0, b = 0, c = 0; d.L.rem.forEach((r, i) => { if (r[0] !== t && r[1] !== t) return; const o = w.res[i]; if (o === 1) b++; else if ((o === 0) === (r[0] === t)) a++; else c++ });
    const p = d.C0.goal[g][t]; st.title = P.title(name, short); st.set = w.res; st.msg = P.way(name, short, d.L.sport === 'soccer' ? P.rec.soccer(a, b, c) : P.rec.other(a, c)) + ' ' + (p > 0 ? P.odds(V.said(p)) : P.hard); save(); draw(); const m = root.querySelector('.msg'); if (m && m.getBoundingClientRect().top < 0) m.scrollIntoView({ block: 'center' });
  }
  const save = () => keep.set(st.league, encode(D, st.set));
  async function press(a, x) {
    const P = words[lang].pre; if (a === 'way') return way(); ++job; if (['fav', 'luck', 'clear'].includes(a)) st.title = '';
    if (a === 'fav') { const f = favourites(D.L); st.set = f; st.msg = P.favd } else if (a === 'luck') { st.set = oneSeason(D.L, Math.floor(Math.random() * 1e9)); st.msg = P.lucky } else if (a === 'clear') { st.set = st.set.map(() => -1); st.msg = '' }
    else if (a === 'copy') { try { await navigator.clipboard.writeText(location.href.split('#')[0] + '#p=' + encode(D, st.set)); x.textContent = words[lang].set.copied } catch { x.textContent = words[lang].set.noCopy } return } else if (a === 'pic') return picture(); save(); draw();
  }
  async function picture() { // the table as a picture for a chat
    const F = V.finalRows(D, st.set), T = words[lang], css = getComputedStyle(root.querySelector('.ground')), bg = css.getPropertyValue('--ground').trim(), ink = css.getPropertyValue('--ink').trim(), n = F.lists.length, W = 1080, pad = 60, cw = (W - pad * 2 - (n - 1) * 40) / n, rows = Math.max(...F.lists.map(l => l.blocks.reduce((s, b) => s + b.rows.length + (b.title ? 1 : 0), 0))), rh = n > 1 ? 50 : rows > 24 ? 40 : 58, top = 250, H = top + rows * rh + 110;
    const c = document.createElement('canvas'); c.width = W; c.height = H; const g = c.getContext('2d'); g.fillStyle = bg; g.fillRect(0, 0, W, H); g.fillStyle = ink; const big = 'League Gothic, "Arial Narrow", sans-serif', txt = '"Libre Franklin", Arial, sans-serif'; if (document.fonts) await Promise.all([document.fonts.load('80px "League Gothic"'), document.fonts.load('600 30px "Libre Franklin"')]).catch(() => { });
    const head = st.title || root.querySelector('h1').textContent; let fs = 92; g.font = `${fs}px ${big}`; while (g.measureText(head).width > W - pad * 2 && fs > 40) g.font = `${--fs}px ${big}`; g.fillText(head, pad, 130); g.font = `600 30px ${txt}`; g.fillText(st.set.some(x => x >= 0) ? T.pre.table : T.league.now, pad, 190);
    F.lists.forEach((l, q) => { const x = pad + q * (cw + 40); let y = top, place = 0; for (const b of l.blocks) { if (b.title) { g.font = `800 ${rh * .44}px ${txt}`; g.fillText(b.title, x, y + rh * .66); y += rh } b.rows.forEach((t, i) => { place++; if (t === st.me) { g.globalAlpha = .16; g.fillRect(x - 10, y, cw + 20, rh); g.globalAlpha = 1 } g.font = `600 ${rh * .5}px ${txt}`; g.fillText(String(place), x, y + rh * .68); let s = V.brief(D, t); while (g.measureText(s).width > cw - 190 && s.length > 4) s = s.slice(0, -2) + '…'; g.fillText(s, x + 56, y + rh * .68); g.font = `${rh * .72}px ${big}`; g.textAlign = 'right'; g.fillText(F.num(t), x + cw, y + rh * .74); g.textAlign = 'left'; y += rh; if ((b.cut || []).some(z => z[0] === i + 1)) g.fillRect(x, y - 2, cw, 4) }) } });
    g.font = `46px ${big}`; g.fillText('Matchdesks.com', pad, H - 40); const blob = await new Promise(r => c.toBlob(r, 'image/png')), f = new File([blob], `${st.league}-table.png`, { type: 'image/png' });
    if (single && window.claude && window.claude.use) { try { const d = await window.claude.use('downloads'); if (d) { await d.save({ filename: f.name, data: blob }); return } } catch { return } } // the preview inside Claude asks first
    if (matchMedia('(pointer:coarse)').matches && navigator.canShare && navigator.canShare({ files: [f] })) { try { await navigator.share({ files: [f] }); return } catch (e) { if (e.name === 'AbortError') return } } const u = URL.createObjectURL(blob), a = document.createElement('a'); a.href = u; a.download = f.name; a.click(); setTimeout(() => URL.revokeObjectURL(u), 9000);
  }

  /* one page for the preview, ready-made pages on the real site */
  async function show(view, league, team, H, extra = '') {
    ++job; st = { view, league, goal: 0, part: 0, picks: {}, H, mode: 0, set: [], me: -1, grp: '', msg: '' }; D = null; if (view === 'transfers') { D = await open(league); return } if (!defs[league]) return; D = await open(league);
    if (view === 'team' || view === 'league') { st.picks = unpack(D, store.get(league)); if (!Object.keys(st.picks).length) D.C = D.C0 } else D.C = D.C0;
    if (view === 'team') { st.t = D.L.teams.findIndex(x => x.u === team); if (st.t >= 0) { st.goal = V.openGoal(D, st.t); if (D.E && !D.E.team[st.t]) D.E.team[st.t] = (await getExact(league, team)).map(fromText) } } if (view === 'league') st.goal = V.openLeagueGoal(D);
    if (view === 'predictor') { Object.assign(st, V.freshPredictor(D)); st.set = decode(D, extra.startsWith('p=') ? extra.slice(2) : keep.get(league)); if (extra.startsWith('p=')) st.msg = words[lang].pre.shared }
    if (view === 'bracket') st.mode = V.freshMode(D); if (view === 'points') { st.O = await getOld(league); st.goal = goalIndex(D, extra); st.O = { ...st.O, s: st.O.goals[extra] } }
  }
  const wayFrom = x => { const [u, g] = x.split('.'), t = D.L.teams.findIndex(q => q.u === u); if (t < 0) return; st.me = t; st.goal = goalIndex(D, g); way() };
  if (single) {
    const go = async () => {
      let p = decodeURIComponent(location.hash.slice(1)).split('--'); speak(words[p[0]] && p[0] !== 'en' ? p.shift() : 'en'); const [a = '', b, c] = p, H = await getHome(lang), T = words[lang]; let sk = '', html, here = a, title = 'Matchdesks'; const [k, x] = (b || '').split('.');
      if (defs[a]) {
        const view = !b ? 'league' : ['predictor', 'bracket', 'points', 'rules'].includes(k) ? k : 'team'; await show(view, a, b, H, view === 'points' ? x : ''); if (view === 'team' && st.t < 0) { location.hash = a; return }
        sk = V.skin(defs[a].sport); html = body(); here = defs[a].sport === 'soccer' ? (lang === 'en' ? 'soccer' : a) : sk === 'basketball' ? 'basketball' : a; title = view === 'team' ? V.full(D, st.t) : V.leagueName(defs[a])
      } else {
        D = null; st = { view: a || 'home', H, picks: {} };
        if (a === 'transfers') { await show('transfers', b || H.transfers[0].id, null, H); sk = 'soccer'; html = body(); title = 'Transfers' } else if (a === 'soccer' || a === 'basketball') { sk = a; html = V.hub(H, a, ctx); title = V.cap(a) }
        else if (a === 'how-it-works') { html = V.how(H, ctx); title = 'How it works' } else if (a === 'escapes' || a === 'collapses') { html = V.records(await getOld('records'), a, ctx); sk = 'soccer'; title = 'Old seasons' } else if (a === 'week') { html = V.week(H, ctx); title = 'This week' } else html = lang === 'en' ? V.home(H, ctx) : V.homeIn(H, ctx);
      }
      document.documentElement.lang = lang; root.innerHTML = V.frame(html, sk, ctx, here, Object.values(words).filter(w => w.code !== lang).map(w => { const u = ctxOf(w).url(defs[a] ? a : '') || ctxOf(w).url(''); return [w.name, u, w.code] })); document.title = title; hug(); const jump = c === 'squad' && document.getElementById('squad'); if (jump) jump.scrollIntoView(); else scrollTo(0, 0);
      if (D && st.view === 'predictor' && c && c.startsWith('way.')) wayFrom(c.slice(4)); else if (D && st.picks && Object.keys(st.picks).length) recalc();
    };
    addEventListener('hashchange', go); go();
  } else {
    const b = document.body.dataset, h = location.hash, m = h.match(/^#set=(.+)$/); if (m && b.league) { const o = {}; m[1].split('_').forEach(x => { const [h, a, r] = x.split('-').map(Number); if (h >= 0 && a >= 0 && r >= 0 && r < 3) o[h + '-' + a] = r }); store.set(b.league, o) }
    hug(); if (document.fonts && document.fonts.ready) document.fonts.ready.then(hug);
    if (b.view === 'predictor') { if (h.startsWith('#p=') || h.startsWith('#way=') || keep.get(b.league)) ready().then(() => { if (h.startsWith('#way=')) wayFrom(h.slice(5)); else draw() }) }
    else if (b.league && ['team', 'league'].includes(b.view) && Object.keys(store.get(b.league) || {}).length) ready().then(() => { if (Object.keys(st.picks).length) recalc() });
  }
  function ready() { if (st) return Promise.resolve(); const b = document.body.dataset, h = location.hash.slice(1); return loading = loading || (async () => show(b.view, b.league, b.team, b.view === 'transfers' ? await getHome(lang) : null, h.startsWith('p=') ? h : ''))() }

  const KEYS = ['g', 'way', 'more', 'goalb', 'part', 'tl', 'clear', 'copy', 'p', 'me', 'step', 'mode', 'box'];
  root.addEventListener('click', async e => {
    const x = e.target.closest('button,a'); if (!x) return; const q = x.dataset;
    if (x.nodeName === 'A') { if (!q.jump) return; e.preventDefault(); if (single) location.hash = x.getAttribute('href').slice(1) + '--' + q.jump; else location.href = x.href + '#' + q.jump; return }
    if (!KEYS.some(k => k in q)) return; if ('box' in q) { try { await navigator.clipboard.writeText(q.box); x.textContent = words[lang].set.copied } catch { x.textContent = words[lang].set.noCopy } return } await ready();
    if (st.view === 'predictor') {
      if ('g' in q) { const g = +q.g, o = +q.o; ++job; st.set = st.set.slice(); st.set[g] = st.set[g] === o ? -1 : o; st.msg = st.title = ''; save(); draw() } else if ('p' in q) press(q.p, x); else if ('me' in q) { st.me = st.me === +q.me ? st.me : +q.me; draw() }
      else if ('step' in q) { const G = V.groupsOf(D), i = Math.max(0, G.findIndex(g => g.k === st.grp)) + +q.step; if (G[i]) { st.grp = G[i].k; draw(); const n = root.querySelector('.gnav'); if (n && n.getBoundingClientRect().top < 0) n.scrollIntoView() } } return;
    }
    if ('g' in q) { const g = +q.g, o = +q.o; if (st.picks[g] === o) delete st.picks[g]; else st.picks[g] = o; recalc() }
    else if ('way' in q) { for (const [g, o] of JSON.parse(q.way)) st.picks[g] = o; recalc() } else if ('more' in q) { st.more = true; draw() } else if ('goalb' in q) { st.goal = +q.goalb; draw() } else if ('part' in q) { st.part = +q.part; draw() } else if ('mode' in q) { st.mode = +q.mode; draw() } else if ('clear' in q) { st.picks = {}; recalc() }
    else if ('tl' in q) { st.league = q.tl; D = null; draw(); D = await open(st.league); draw() }
    else if ('copy' in q) { const s = Object.entries(packed(D)).map(([k, v]) => k + '-' + v).join('_'); try { await navigator.clipboard.writeText(location.href.split('#')[0] + '#set=' + s); x.textContent = words[lang].set.copied } catch { x.textContent = words[lang].set.noCopy } }
  });
  root.addEventListener('change', async e => { const q = e.target.dataset, v = e.target.value; if ('goal' in q) { await ready(); st.goal = +v; draw() } else if ('grp' in q) { await ready(); st.grp = v; draw() } else if ('pme' in q) { await ready(); st.me = +v; draw() } else if ('pgoal' in q) { await ready(); st.goal = +v; draw() } });
  /* the season line: a finger or a mouse shows the numbers of one week */
  const tip = async (e, box) => { await ready(); if (!D || st.view !== 'team') return; const P = V.storyPoints(D, st.t, st.goal), r = box.getBoundingClientRect(), x0 = P[0][0], x1 = P[P.length - 1][0], d = x0 + (e.clientX - r.left) / r.width * (x1 - x0); let i = 0; P.forEach((p, j) => { if (Math.abs(p[0] - d) < Math.abs(P[i][0] - d)) i = j }); const X = (P[i][0] - x0) / (x1 - x0), t = box.querySelector('.tip'); t.hidden = false; t.style.left = X * 100 + '%'; t.style.top = 100 - P[i][1] / 10 + '%'; t.className = 'tip' + (X > .6 ? ' r' : ''); t.innerHTML = `<b>${V.of100(P[i][1])}</b> ${V.T.date(V.dateOf(P[i][0], D.L.y), V.usa(D.L.sport))}` };
  root.addEventListener('pointermove', e => { const b = e.target.closest('[data-story]'); if (b) tip(e, b) }); root.addEventListener('pointerdown', e => { const b = e.target.closest('[data-story]'); if (b) tip(e, b) }); root.addEventListener('pointerout', e => { const b = e.target.closest('[data-story]'); if (b && !b.contains(e.relatedTarget)) b.querySelector('.tip').hidden = true });
  /* search */
  const norm = s => s.normalize('NFD').replace(/[\u0300-\u036f’'.]/g, '').toLowerCase();
  root.addEventListener('input', async e => {
    if (!('search' in e.target.dataset)) return; const box = root.querySelector('[data-hits]'), v = norm(e.target.value.trim()); if (!v) { box.innerHTML = ''; return }
    if (!list || list.lang !== lang) { list = (await ctx.search()).map(r => [r, norm(`${V.nameIn(r[0])} ${r[0]} ${r[4] || ''}`)]); list.lang = lang } const word = new RegExp('(^|[ -])' + v.replace(/[^a-z0-9 -]/g, ''));
    const hit = list.filter(r => word.test(r[1]) && ctx.url(r[0][1], r[0][2])).sort((a, b) => a[1].indexOf(v) - b[1].indexOf(v) || a[1].length - b[1].length).slice(0, 7);
    if (e.target.value.trim() && norm(e.target.value.trim()) !== v) return;
    box.innerHTML = hit.length ? hit.map(([r]) => `<a class="b-${r[3]}" href="${ctx.url(r[1], r[2])}"><i></i><b>${V.esc(V.nameIn(r[0]))}</b><span>${V.esc(V.leagueName(defs[r[1]]))}</span></a>`).join('') : `<p>${words[lang].home.none}</p>`;
  });
  root.addEventListener('keydown', e => {
    if (!('search' in e.target.dataset)) return; const a = [...root.querySelectorAll('[data-hits] a')]; if (!a.length) return; let i = a.findIndex(x => x.classList.contains('at'));
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); if (i >= 0) a[i].classList.remove('at'); i = e.key === 'ArrowDown' ? (i + 1) % a.length : (i - 1 + a.length) % a.length; a[i].classList.add('at'); a[i].scrollIntoView({ block: 'nearest' }) } else if (e.key === 'Enter') { e.preventDefault(); a[Math.max(0, i)].click() }
  });
}
