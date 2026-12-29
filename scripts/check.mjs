/* Looks at the finished pages before they go out. Any problem stops the update, and yesterday's site stays online. */
import fs from 'node:fs'; import path from 'node:path';
import { LEAGUES } from '../leagues.mjs';
const SITE = 'https://matchdesks.com', bad = [], root = 'dist', files = []; const walk = d => { for (const f of fs.readdirSync(d)) { const p = path.join(d, f); fs.statSync(p).isDirectory() ? walk(p) : files.push(p) } }; walk(root);
const have = new Set(files.map(f => '/' + path.relative(root, f).split(path.sep).join('/'))), page = u => u.endsWith('/') ? u + 'index.html' : u, exists = u => have.has(page(decodeURI(u))), text = f => fs.readFileSync(f, 'utf8'), all = [...have].filter(f => f.endsWith('.html')), pages = all.filter(f => !f.startsWith('/box/')), boxes = all.filter(f => f.startsWith('/box/'));
const title = new Map(), desc = new Map(), open = new Map(), twins = {}; let links = 0;
for (const f of pages) {
  const h = text(root + f), words = h.replace(/<script[\s\S]*?<\/script>/g, '').replace(/<[^>]+>/g, ' '), t = (h.match(/<title>([^<]*)/) || [])[1], d = (h.match(/name="description" content="([^"]*)/) || [])[1], own = f.replace(/index\.html$/, ''), lang = (h.match(/<html lang="([^"]+)/) || [])[1], hidden = /name="robots" content="noindex/.test(h);
  const broken = words.match(/.{0,30}(undefined|NaN|\[object|\bnull\b|\$\{|\b(the|to|of|with|in) \2\b).{0,30}/); if (broken) bad.push(`${f}: broken text "${broken[0].trim()}"`); if ((h.match(/<h1/g) || []).length !== 1) bad.push(f + ': needs one main heading');
  if (lang.slice(0, 2) !== ((f.match(/^\/(es|pt|de|fr|it)\//) || [])[1] || 'en')) bad.push(`${f}: says it is ${lang}`);
  if (!t || t.length > 100) bad.push(f + ': title ' + (t || '').length); if (!/404/.test(f) && (!d || d.length < 60 || d.length > 270)) bad.push(f + ': description ' + (d || '').length);
  if (!hidden) { if (title.has(t)) bad.push(`${f}: same title as ${title.get(t)}`); title.set(t, f); if (desc.has(d)) bad.push(`${f}: same description as ${desc.get(d)}`); desc.set(d, f); open.set(own, 0) }
  const c = (h.match(/rel="canonical" href="([^"]+)/) || [])[1]; if (c !== SITE + own) bad.push(`${f}: canonical ${c}`); twins[own] = [...h.matchAll(/rel="alternate" hreflang="([^"]+)" href="([^"]+)"/g)].map(m => [m[1], m[2].replace(SITE, '')]);
  const img = (h.match(/og:image" content="([^"]+)/) || [])[1].replace(SITE, ''); if (!process.env.NO_PICTURES && !have.has(img)) bad.push(`${f}: picture missing ${img}`);
  for (const m of h.matchAll(/(?:href|src)="(\/[^"#?]*)/g)) { links++; if (!exists(m[1])) bad.push(`${f}: dead link ${m[1]}`) }
}
for (const u in twins) for (const [l, x] of twins[u]) { if (!exists(x)) bad.push(`${u}: its ${l} page ${x} is missing`); else if (l !== 'x-default' && !(twins[x] || []).some(y => y[1] === u)) bad.push(`${u} points to ${x}, but not back`) }
const maps = [...text(root + '/sitemap.xml').matchAll(/<loc>([^<]+)/g)].map(m => m[1].replace(SITE, '')); for (const m of maps) for (const [, u, d] of text(root + m).matchAll(/<loc>([^<]+)<\/loc><lastmod>([^<]*)/g)) { const x = u.replace(SITE, ''); if (!open.has(x)) bad.push(`${m}: ${x} is not a page for Google`); else open.set(x, open.get(x) + 1); if (isNaN(Date.parse(d)) || Date.parse(d) > (process.env.TODAY ? Date.parse(process.env.TODAY + 'T23:00Z') : Date.now()) + 36e5) bad.push(`${m}: date ${d}`) }
for (const [u, n] of open) if (n !== 1) bad.push(`${u}: ${n} times in the sitemaps`);
for (const f of boxes) { const h = text(root + f), u = (h.match(/<a href="https:\/\/matchdesks\.com([^"]+)/) || [])[1]; if (!u || !exists(u) || /undefined|NaN/.test(h) || !/noindex/.test(h)) bad.push(f + ': box') }
for (const f of pages) for (const m of text(root + f).matchAll(/(?:webcal|https):\/\/matchdesks\.com(\/(?:calendar|box)\/[^"&<\s]+)/g)) if (!exists(m[1])) bad.push(`${f}: ${m[1]} is missing`); // calendars and boxes the pages offer
let dates = 0; for (const f of have) if (f.endsWith('.ics')) { const L = text(root + f).split('\r\n'), n = L.filter(x => x === 'BEGIN:VEVENT').length; dates += n; if (L[0] !== 'BEGIN:VCALENDAR' || L[L.length - 2] !== 'END:VCALENDAR' || n !== L.filter(x => x === 'END:VEVENT').length || L.some(x => Buffer.byteLength(x) > 75) || /undefined|NaN/.test(L.join())) bad.push(f + ': calendar'); const ids = L.filter(x => x.startsWith('UID:')); if (new Set(ids).size !== ids.length) bad.push(f + ': the same game twice') }
let teams = 0; for (const l of LEAGUES) {
  let j; try { j = JSON.parse(text(`${root}/data/${l.id}.json`)) } catch { console.log('not on the site today:', l.id); continue }
  const n = j.L.teams.length, parts = j.L.groups ? j.L.groups.length : 1; teams += n; if (n < 8) bad.push(l.id + ': only ' + n + ' teams');
  j.C.place.forEach((r, i) => { const s = r.reduce((a, b) => a + b, 0); if (Math.abs(s - 1000) > Math.max(12, n / 2)) bad.push(`${l.id} ${j.L.teams[i].n}: places add up to ${s}`) });
  l.goals.forEach((g, i) => { const s = j.C.goal[i].reduce((a, b) => a + b, 0) / 1000, want = g.k ? g.k * parts : l.id === 'nfl' ? { playoffs: 14, division: 8, first: 2 }[g.id] : { playoffs: 16, division: 4, first: 2 }[g.id]; if (Math.abs(s - want) > .06) bad.push(`${l.id} ${g.id}: ${s.toFixed(2)} teams instead of ${want}`) });
  const games = Array(n).fill(0); for (const r of [...j.L.played, ...j.L.rem]) { games[r[0]]++; games[r[1]]++ } if (new Set(games).size > (l.sport === 'college' ? 2 : 1)) bad.push(`${l.id}: teams play different numbers of games (${[...new Set(games)].join(', ')})`);
}
if (pages.length < 280) bad.push('only ' + pages.length + ' pages');
console.log(`${pages.length} pages in ${maps.length} languages, ${links} links, ${teams} teams, ${boxes.length} boxes, ${dates} calendar dates looked at.`); if (bad.length) { console.log(bad.slice(0, 40).join('\n')); console.log(bad.length + ' problems'); process.exit(1) } console.log('All good.');
