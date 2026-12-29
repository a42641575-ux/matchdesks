/* Reads Wikipedia pages: result grids, tables, squads and transfer lists.
   Text on Wikipedia is CC BY-SA 4.0. The site names it as a source on every page that uses it. */

export function block(c, re) { // the {{ ... }} that starts at the first match of re
  const i = c.search(re); if (i < 0) return null;
  let d = 0, j = i;
  for (; j < c.length; j++) {
    if (c.startsWith('{{', j)) { d++; j++ }
    else if (c.startsWith('}}', j)) { d--; j++; if (!d) break }
  }
  return c.slice(i, j + 1);
}
export const clean = v => v.replace(/<!--[\s\S]*?-->/g, '').replace(/<ref[^>]*\/>/g, '').replace(/<ref[\s\S]*?<\/ref>/g, '');
export function split(s) { // split on | outside links and templates
  const out = []; let a = 0, b = 0, st = 0;
  for (let i = 0; i < s.length; i++) {
    const t = s.substr(i, 2);
    if (t === '[[') { a++; i++ } else if (t === ']]') { a--; i++ }
    else if (t === '{{') { b++; i++ } else if (t === '}}') { b--; i++ }
    else if (s[i] === '|' && a < 1 && b < 1) { out.push(s.slice(st, i)); st = i + 1 }
  }
  out.push(s.slice(st)); return out;
}
export function params(g) { // {{name|a|k=v}} -> {1:'a', k:'v'}
  const o = {}; let n = 0;
  split(clean(g).slice(2, -2)).forEach((p, i) => {
    if (!i) return; const k = p.indexOf('=');
    if (k > 0 && !/[\[{]/.test(p.slice(0, k))) o[p.slice(0, k).trim()] = p.slice(k + 1).trim(); else o[++n] = p.trim();
  });
  return o;
}
export const plain = v => { // wikitext to plain words
  let s = clean(v).replace(/\[https?:\/\/\S+\s+([^\]]*)\]/g, '$1').replace(/\[\[(?:[^|\]]*\|)?([^\]]*)\]\]/g, '$1');
  s = s.replace(/\{\{\s*(?:nowrap|nobr)\s*\|([^{}|]*)\}\}/gi, '$1'); for (let i = 0; i < 3; i++) s = s.replace(/\{\{[^{}]*\}\}/g, '');
  return s.replace(/<[^>]+>/g, '').replace(/'''?/g, '').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim();
};
export const link1 = v => ((v.match(/\[\[([^|\]#]+)/) || [])[1] || '').trim();

export function grid(c) { // {{#invoke:sports results}}
  const g = block(c, /\{\{\s*#invoke:\s*sports results/i); if (!g) return null;
  const p = params(g), team = {}, res = [];
  for (const k in p) {
    let m;
    if (m = k.match(/^name_([^_=\s]+)$/u)) team[m[1]] = { name: plain(p[k]), link: link1(p[k]) };
    else if (m = k.match(/^match_([^_=\s]+)_([^_=\s]+)$/u)) {
      const s = plain(p[k]).match(/^(\d+)\s*[–\-−]\s*(\d+)/); if (s) res.push([m[1], m[2], +s[1], +s[2]]);
    }
  }
  return { team, res, upd: p.update };
}
export function table(c) { // {{#invoke:sports table}}
  const g = block(c, /\{\{\s*#invoke:\s*sports table/i); if (!g) return null;
  const p = params(g), team = {}; let order = (p.team_order || '').split(/[,\s]+/).filter(Boolean);
  for (const k in p) {
    const m = k.match(/^(win|draw|loss|gf|ga|adjust_points|name)_([^_=\s]+)$/u); if (!m) continue;
    const t = team[m[2]] = team[m[2]] || { win: 0, draw: 0, loss: 0, gf: 0, ga: 0, adjust_points: 0 };
    if (m[1] === 'name') { t.name = plain(p[k]); t.link = link1(p[k]) } else t[m[1]] = parseInt(p[k].replace('−', '-')) || 0;
  }
  if (!order.length) for (let i = 1; i <= 30; i++) if (p['team' + i]) order.push(p['team' + i]);
  const zone = {}; for (const k in p) { const m = k.match(/^result(\d+)$/); if (m) zone[m[1]] = p[k] }
  return { team, order, zone, rules: plain(p.class_rules || ''), upd: p.update };
}
export function inTable(c) { // England's lower divisions and Italy's second write the results into the table itself
  const g = block(c, /\{\{\s*#invoke:\s*sports table/i); if (!g) return null;
  const p = params(g), team = {}, res = []; let m;
  for (const k in p) {
    if (m = k.match(/^name_([^_=\s]+)$/u)) team[m[1]] = { name: plain(p[k]), link: link1(p[k]) };
    else if (m = k.match(/^match_([^_=\s]+)_([^_=\s]+)$/u)) { const s = plain(p[k]).match(/^(\d+)\s*[–\-−]\s*(\d+)/); if (s) res.push([m[1], m[2], +s[1], +s[2]]) }
  }
  return res.length ? { team, res, upd: p.update } : null;
}
/* European league phases: one {{football box}} for every game, and a list of clubs with their UEFA points */
export function boxes(c) {
  const heads = [...c.matchAll(/^===\s*Matchday (\d+)\s*===/gm)].map(x => [x.index, +x[1]]), out = [], re = /\{\{\s*(?:#invoke:\s*)?football box(?: collapsible)?\s*\|/gi; let m;
  while (m = re.exec(c)) {
    const b = block(c.slice(m.index), /\{\{/), f = k => (b.match(new RegExp('\\|\\s*' + k + '\\s*=([^\\n]*)', 'i')) || ['', ''])[1].replace(/<!--.*?-->/g, ''), md = heads.filter(h => h[0] < m.index).pop(); if (!md) continue;
    const club = s => { const a = s.match(/\[\[([^\]|]*)(?:\|([^\]]*))?\]\]/), k = s.match(/fbaicon\|([A-Z]{3})/); return a ? { name: (a[2] || a[1]).trim(), c: k ? k[1] : '' } : null }, h = club(f('team1')), a = club(f('team2')), d = f('date').match(/(\d{4})\|(\d+)\|(\d+)/), s = plain(f('score')).match(/^(\d+)\s*[–\-−‒—]\s*(\d+)/);
    if (h && a && d) out.push({ h: h.name, a: a.name, hc: h.c, ac: a.c, r: md[1], hour: wikiHour(f('time')), t: `${d[1]}-${d[2].padStart(2, '0')}-${d[3].padStart(2, '0')}`, x: s ? +s[1] : null, y: s ? +s[2] : null });
  }
  return out;
}
/* The page of one club's season ("2026–27 FC Barcelona season") has a {{football box}} for every game, with the day and, once it is fixed, the hour. Cups and friendlies are told apart by their headings. */
const MON = 'jan feb mar apr may jun jul aug sep oct nov dec'.split(' '), iso3 = (y, m, d) => m > 0 && m < 13 && d > 0 && d < 32 ? `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}` : '';
export function wikiDay(v) { // '3 January 2027', 'January 3, 2027', '{{Start date|2027|1|3|df=y}}', '2027-01-03'
  v = v.replace(/\{\{\s*(?:date|small|nowrap|nobr)\s*\|([^{}|]*)\}\}/gi, '$1'); let m = v.match(/\|\s*(20\d\d)\s*\|\s*(\d{1,2})\s*\|\s*(\d{1,2})/); if (m) return iso3(m[1], +m[2], +m[3]); const s = plain(v).toLowerCase(), mon = x => MON.indexOf(x.slice(0, 3)) + 1;
  if (m = s.match(/(\d{1,2})\s+([a-z]{3,9})\.?,?\s+(20\d\d)/)) return iso3(m[3], mon(m[2]), +m[1]); if (m = s.match(/([a-z]{3,9})\.?\s+(\d{1,2}),?\s+(20\d\d)/)) return iso3(m[3], mon(m[1]), +m[2]); return (s.match(/20\d\d-\d\d-\d\d/) || [''])[0];
}
export function wikiHour(v) { // '21:00 [[Central European Time|CET]] ([[UTC+01:00|UTC+1]])', '{{UTZ|16:15|1}}', '--:-- CET' (not fixed yet)
  const s = clean(v).replace(/UTC\s*[+−–-]?\s*\d{1,2}(:\d\d)?/gi, ''), m = s.match(/(?:^|[^\d:.])(\d{1,2})[:.](\d\d)(?!\d)\s*([ap])?\.?m?\b/i); if (!m) return ''; let h = +m[1]; if (/p/i.test(m[3] || '') && h < 12) h += 12; if (/a/i.test(m[3] || '') && h === 12) h = 0; if (h > 23 || +m[2] > 59 || (!h && !+m[2])) return ''; return String(h).padStart(2, '0') + ':' + m[2];
}
const NOT_LEAGUE = /\bcups?\b|copa|coupe|pokal|coppa|beker|ta[çc]a|super|champions league|europa|conference|friendl|pre-?season|mid-?season|trophy|shield|trof[eé]o|troph[eé]e|play-?offs?|tournament|tour\b|women|under-|reserve|academy|\bu\d\d/i;
export function clubGames(c) { // [{day, hour, h, a, x, y}]
  const heads = [...c.matchAll(/^(={2,5})\s*(.+?)\s*\1\s*(?:<!--.*)?$/gm)].map(m => [m.index, m[1].length, plain(m[2])]), out = [], re = /\{\{\s*(?:#invoke:\s*)?football\s?box[^|{}]*\|/gi; let m, k = 0; const path = [];
  while (m = re.exec(c)) {
    while (k < heads.length && heads[k][0] < m.index) { const [, l, t] = heads[k++]; path.length = l - 2; path[l - 2] = t } if (path.some(t => t && NOT_LEAGUE.test(t))) continue;
    const b = block(c.slice(m.index, m.index + 6000), /\{\{/); if (!b) continue; const p = params(b), club = v => ({ name: plain(v || ''), link: link1(v || '') }), day = wikiDay(p.date || ''), h = club(p.team1), a = club(p.team2), s = plain(p.score || '').match(/^(\d+)\s*[–\-−‒—]\s*(\d+)/);
    if (day && h.name && a.name) out.push({ day, hour: wikiHour(p.time || ''), h, a, x: s ? +s[1] : null, y: s ? +s[2] : null });
  }
  return out;
}
/* The Spanish Wikipedia has one page for every big league with a table for every round: Local, Resultado, Visitante, Estadio, Fecha, Hora.
   The hour is the time in the country of the league. One cell can stand for several rows (rowspan), and a round that is not planned yet says T.B.D. */
const MES = 'ene feb mar abr may jun jul ago sep oct nov dic'.split(' ');
const cellsOf = seg => { // the cells of one row of a wikitable: [{head, text, rows, cols}]
  const out = []; for (const line of seg.split('\n')) { const m = line.match(/^\s*([|!])(?![-}+])(.*)$/s); if (!m) { if (out.length) out[out.length - 1].raw += '\n' + line; continue }
    let s = m[2], a = 0, b = 0, st = 0; const parts = []; for (let i = 0; i < s.length; i++) { const t = s.substr(i, 2); if (t === '[[') { a++; i++ } else if (t === ']]') { a--; i++ } else if (t === '{{') { b++; i++ } else if (t === '}}') { b--; i++ } else if (a < 1 && b < 1 && (t === '||' || (m[1] === '!' && t === '!!'))) { parts.push(s.slice(st, i)); st = i + 2; i++ } } parts.push(s.slice(st));
    for (const raw of parts) out.push({ head: m[1] === '!', raw }) }
  return out.map(({ head, raw }) => { const p = split(raw), at = p.length > 1 && /^[^[\]{}]*$/.test(p[0]) && (/=/.test(p[0]) || !p[0].trim()) ? p[0] : null, n = k => +((at || '').match(new RegExp(k + '\\s*=\\s*["\']?\\s*(\\d+)', 'i')) || [0, 1])[1]; return { head, text: at === null ? raw : raw.slice(p[0].length + 1), rows: n('rowspan'), cols: n('colspan') } });
};
export function rounds(c) { // [{r, h, a, mon, day, year, hour, x, y, off}]
  const out = [], text = clean(c), re = /\{\|[\s\S]*?\n\s*\|\}/g; let m; while (m = re.exec(text)) {
    const t = m[0].replace(/\n\s*\|\}$/, ''), r = +(plain((t.match(/(?:Jornada|Fecha)\s+\d{1,2}\b/) || [''])[0]).match(/\d+/) || [0])[0]; if (!r) continue; let cols = null; const carry = [];
    for (const seg of t.split(/\n\s*\|-[^\n]*/)) {
      const cells = cellsOf(seg), heads = cells.filter(x => x.head && x.cols < 4).map(x => plain(x.text).toLowerCase()); if (heads.includes('local') && heads.includes('visitante')) { cols = heads.includes('fecha') && heads.includes('hora') ? heads : null; carry.length = 0; continue } const own = cells.filter(x => !x.head); if (!cols || !own.length) continue;
      const row = []; let i = 0; for (let k = 0; k < cols.length; k++) { if (carry[k] && carry[k].n > 0) { carry[k].n--; row[k] = carry[k].v; continue } const x = own[i++]; if (!x) { row[k] = ''; continue } for (let j = 0; j < x.cols && k + j < cols.length; j++) { row[k + j] = x.text; if (x.rows > 1) carry[k + j] = { n: x.rows - 1, v: x.text } } k += x.cols - 1 }
      const f = n => row[cols.indexOf(n)] || '', club = v => ({ name: plain(v), link: link1(v) }), h = club(f('local')), a = club(f('visitante')); if (!h.name || !a.name) continue;
      const res = plain(f('resultado')), s = res.match(/^(\d{1,2})\s*[–\-−‒—:]\s*(\d{1,2})(?!\d)/), D = f('fecha').match(/\{\{\s*fecha\s*\|\s*(\d{1,2})\s*\|\s*(\d{1,2})\s*\|\s*(20\d\d)/i), d = plain(f('fecha')).toLowerCase().match(/^(?:[a-záé]+,?\s+)?(\d{1,2})\.?º?\s+(?:de\s+)?([a-z]{3,10})\.?(?:\s+(?:de\s+|del\s+)?(20\d\d))?$/), mon = D ? +D[2] : d ? MES.indexOf(d[2].slice(0, 3)) + 1 : 0;
      out.push({ r, h, a, mon, day: mon ? +(D ? D[1] : d[1]) : 0, year: D ? +D[3] : d && d[3] ? +d[3] : 0, hour: wikiHour(f('hora')), x: s ? +s[1] : null, y: s ? +s[2] : null, off: /apla|posp|suspend/i.test(res + ' ' + plain(f('fecha')) + ' ' + plain(f('hora'))) });
    }
  }
  return out;
}
export function clubPoints(c) { // {club: UEFA points}
  const i = c.search(/^==[ \t]*Teams[^\n=]*==/m), out = {}; if (i < 0) return out; const e = c.slice(i + 10).search(/^==[^=]/m); // the heading, not a sentence that begins with "Teams"
  for (const r of clean(c.slice(i, e < 0 ? c.length : i + 10 + e)).split(/\n\|-/)) { const n = r.match(/\[\[([^\]|]*)(?:\|([^\]]*))?\]\]/), v = r.match(/(?:^|\|)\s*(\d{1,3}\.\d{3})/m); if (n && v) out[(n[2] || n[1]).trim()] = +v[1] }
  return out;
}
export function record(res) { // table made from results
  const t = {}; const z = k => t[k] = t[k] || { win: 0, draw: 0, loss: 0, gf: 0, ga: 0 };
  for (const [h, a, x, y] of res) {
    const H = z(h), A = z(a); H.gf += x; H.ga += y; A.gf += y; A.ga += x;
    if (x > y) { H.win++; A.loss++ } else if (x < y) { A.win++; H.loss++ } else { H.draw++; A.draw++ }
  }
  return t;
}
/* A league is shown only when its result grid agrees with its table.
   The grid may be a little ahead of the table (somebody typed today's result there first) and one game behind. */
export function gate(res, tab) {
  const g = record(res), bad = []; let ahead = 0, behind = 0;
  for (const k in tab) {
    const a = tab[k], b = g[k] || { win: 0, draw: 0, loss: 0 }, d = [b.win - a.win, b.draw - a.draw, b.loss - a.loss];
    const plus = d.reduce((s, x) => s + Math.max(0, x), 0), minus = d.reduce((s, x) => s + Math.max(0, -x), 0);
    if (minus > 1 || (minus && plus) || plus > 2) bad.push(k + ' ' + d.join('/')); else { ahead += plus; behind += minus }
  }
  return { ok: !bad.length && ahead <= 8 && behind <= 2, bad, ahead: ahead / 2 };
}

export function frLeague(c) { // French pages: {{Foot classement}} and {{Foot résultat}}
  const team = {}, order = [], res = []; let m;
  const re = /\{\{\s*Foot classement\s*\|/gi;
  while (m = re.exec(c)) {
    const p = params(block(c.slice(m.index), /\{\{/)), k = plain(p[2] || ''); if (!k) continue;
    order.push(k); team[k] = { name: k, link: link1(p[2]), win: +p[5], draw: +p[6], loss: +p[7], gf: +p[8], ga: +p[9], adjust_points: +p[3] - (+p[5] * 3 + +p[6]) };
  }
  const rows = []; const r2 = /\{\{\s*Foot résultat\s*\|/gi;
  while (m = r2.exec(c)) { const p = params(block(c.slice(m.index), /\{\{/)); rows.push([plain(p[1] || ''), Object.keys(p).filter(k => +k > 1).map(k => p[k])]) }
  rows.forEach(([h, v]) => v.forEach((x, i) => { const s = plain(x).match(/^(\d+)\s*[–\-−]\s*(\d+)/); if (s && rows[i]) res.push([h, rows[i][0], +s[1], +s[2]]) }));
  const u = c.match(/mise à jour\s*=\s*([^|}]+)/);
  return { team, order, res, upd: u ? u[1].trim() : '' };
}

const POS = { G: 'GK', D: 'DF', M: 'MF', F: 'FW' };
const PLAYER = /\{\{\s*(?:fs|fs2|efs|football squad|football squad2|extended football squad)\s+player2?\s*\|/i;
export function squad(c) { // first-team squad and players out on loan, from a club's article
  const now = [], loan = []; let mode = '', deep = 2, base = '', loanDone = false;
  for (const line of c.split('\n')) {
    const h = line.match(/^(={2,5})\s*([^=].*?)\s*\1\s*(?:<!--.*)?$/);
    if (h) {
      const lv = h[1].length, t = plain(h[2]).toLowerCase();
      if (/loan/.test(t)) mode = lv > deep ? (base ? 'loan' : '') : loan.length ? '' : 'loan';
      else if (/^(goalkeepers?|defenders?|midfielders?|forwards?|attackers?|strikers?|wingers?)$/.test(t)) { /* keep */ }
      else if (/(first[- ]?team|first|current|senior|main)\b.*(squad|roster|team)|^squad$|^players$|^current players|^first[- ]team$/.test(t) && !/women|under|u-?\d\d|reserve|academy|staff|coach/.test(t) && !now.length) { mode = base = 'now'; deep = lv }
      else { mode = base = ''; deep = lv }
      continue;
    }
    if (/^\s*(;|''')/.test(line) && /loan/i.test(line) && !/fs player/i.test(line)) { if (mode === 'now') mode = 'loan'; continue }
    if (!mode) continue;
    let s = line, i;
    while ((i = s.search(PLAYER)) >= 0) {
      const b = block(s.slice(i), /\{\{/); const p = params(b); s = s.slice(i + b.length);
      const pos = POS[(p.pos || '').replace(/[^A-Za-z]/g, '').slice(0, 1).toUpperCase()] || '', name = plain(p.name || '');
      if (name) (mode === 'now' ? now : loan).push([name, pos, mode === 'loan' ? plain(p.other || '').replace(/^at\s+/i, '').replace(/\s*until.*$/i, '') : '']);
    }
  }
  return { now, loan };
}

const kindOf = t => /loan return|return(ed|s|ing)? from loan|end of loan|recalled/i.test(t) ? 'back' : /loan/i.test(t) ? 'loan' : /free|unattached|released|end of contract/i.test(t) ? 'free' : '';
export function movesTable(c) { // English, Italian, Portuguese lists: one row per move
  const out = [];
  for (const tb of clean(c).split(/^\{\|/m).slice(1)) {
    const rows = tb.split(/\n\|\}/)[0].split(/\n\|-[^\n]*/); let head = null, span = [];
    for (const r of rows) {
      const th = [...r.matchAll(/^!(.*)$/gm)].flatMap(m => m[1].split('!!')).map(x => plain(x.replace(/^[^|\[{]*\|(?!\|)/, '')).toLowerCase());
      if (th.length > 3) { head = th; span = []; continue }
      if (!head) continue;
      const cells = []; ('\n' + r).split(/\n\|(?![-}])/).slice(1).forEach(x => { // "||" on one line too
        let d = 0, st = 0; for (let i = 0; i < x.length; i++) { const t = x.substr(i, 2); if (t === '{{' || t === '[[') { d++; i++ } else if (t === '}}' || t === ']]') { d--; i++ } else if (t === '||' && !d) { cells.push(x.slice(st, i)); st = i + 2; i++ } } cells.push(x.slice(st)) });
      if (!cells.length) continue;
      const row = []; let q = 0;
      for (let k = 0; k < head.length; k++) {
        if (span[k] && span[k].n > 0) { row[k] = span[k].v; span[k].n--; continue }
        let v = cells[q++]; if (v === undefined) break; const a = v.match(/^\s*((?:rowspan|colspan|style|align|class|data-sort-value|scope|nowrap)[^|\[{]*)\|(?!\|)/i); let n = 0;
        if (a) { const m = a[1].match(/rowspan\s*=\s*"?(\d+)/i); if (m) n = +m[1] - 1; v = v.slice(a[0].length) }
        row[k] = v; if (n) span[k] = { n, v };
      }
      const col = re => { const i = head.findIndex(x => re.test(x)); return i < 0 ? '' : row[i] || '' };
      const pl = col(/player|^name/), from = plain(col(/from/)), to = plain(col(/moving to|^to$|to club|^to /)), fee = plain(col(/fee/));
      const sn = pl.match(/\{\{\s*sort ?name\s*\|([^{}]*)\}\}/i); let name;
      if (sn) { const p = params('{{x|' + sn[1] + '}}'); name = [p[1], p[2]].filter(Boolean).join(' ') } else { const l = [...clean(pl).matchAll(/\[\[(?:[^|\]]*\|)?([^\]]*)\]\]/g)]; name = l.length ? l[l.length - 1][1] : plain(pl.replace(/\{\{\s*sort\s*\|[^|]*\|/i, '').replace(/\{\{[^{}]*\}\}/g, '').replace(/\}\}/g, '')) }
      if (!name || (!from && !to)) continue;
      const loan = head.some(x => /start date|end date|loan/.test(x)) || /loan/i.test(fee);
      const d = col(/date/), dd = d.match(/\{\{\s*(?:dts|date table sorting)[^{}]*?\|(\d{4})\|(\d+)\|(\d+)/i);
      out.push({ name: plain(name), from, to, fee: loan ? 'loan' : fee.replace(/^undisclosed.*/i, ''), date: dd ? `${dd[1]}-${dd[2].padStart(2, '0')}-${dd[3].padStart(2, '0')}` : plain(d), kind: loan ? 'loan' : kindOf(fee) });
    }
  }
  return out;
}
export function movesClubs(c) { // Spanish, German, French, Dutch lists: In and Out for each club
  const out = {}; let club = '', side = 'in', starts = 0;
  for (const line of clean(c).split('\n')) {
    const h = line.match(/^(={2,5})\s*([^=].*?)\s*\1\s*$/);
    if (h) { club = h[1].length > 2 ? plain(h[2]) : ''; starts = 0; side = 'in'; if (club) out[club] = out[club] || { link: link1(h[2]), in: [], out: [] }; continue }
    if (!club) continue;
    if (/\{\{\s*fs start/i.test(line)) { side = starts++ ? 'out' : 'in' }
    if (/^\W*in:?\W*$/i.test(plain(line))) side = 'in'; if (/^\W*out:?\W*$/i.test(plain(line)) && starts) side = 'out';
    let s = line, i;
    while ((i = s.search(PLAYER)) >= 0) {
      const b = block(s.slice(i), /\{\{/), p = params(b); s = s.slice(i + b.length);
      const o = plain(p.other || ''), m = o.match(/\b(from|to)\b\s+(.*)$/i), w = m ? (m[1].toLowerCase() === 'from' ? 'in' : 'out') : side;
      out[club][w].push({ name: plain(p.name || ''), pos: POS[(p.pos || '').slice(0, 1).toUpperCase()] || '', club: m ? m[2].replace(/,?\s*(previously|was on loan|formerly|made permanent|making).*$/i, '').replace(/\s*\(.*$/, '').trim() : '', kind: kindOf(o.replace(/,?\s*previously.*$/i, '')) || (/retire/i.test(o) ? 'end' : /academy|own youth|promoted|reserve/i.test(o) ? 'youth' : ''), note: m ? '' : o });
    }
  }
  return out;
}

const UA = 'matchdesks.com site builder (https://matchdesks.com/how-it-works/)';
export async function getPages(titles, host = 'en.wikipedia.org') {
  const out = {};
  for (let i = 0; i < titles.length; i += 10) {
    const b = titles.slice(i, i + 10);
    const u = `https://${host}/w/api.php?action=query&prop=revisions&rvprop=content|timestamp&rvslots=main&redirects=1&format=json&formatversion=2&maxlag=5&titles=${encodeURIComponent(b.join('|'))}`;
    let r; for (let k = 0; k < 4 && !r; k++) { try { const x = await fetch(u, { headers: { 'user-agent': UA } }); if (x.ok) { const j = await x.json(); if (j.query) r = j } } catch (e) { } if (!r) await new Promise(f => setTimeout(f, 2000 * (k + 1))) }
    if (!r) throw new Error('Wikipedia did not answer for ' + b[0]);
    const back = {}; for (const x of [...(r.query.normalized || []), ...(r.query.redirects || [])]) back[x.to] = back[x.from] || x.from;
    for (const p of r.query.pages) { const v = p.missing ? null : { title: p.title, text: p.revisions[0].slots.main.content, time: p.revisions[0].timestamp }; out[p.title] = v; if (back[p.title]) out[back[p.title]] = v }
  }
  return out;
}
