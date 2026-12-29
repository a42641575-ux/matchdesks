/* Gets the newest results, every three hours, and once a day also the squads, the moves and the exact days of the coming games (GitHub does it, see .github/workflows/daily.yml).
   A source that does not answer, or whose numbers do not add up, changes nothing: the last good file stays.
   A new season begins by itself: from the day in leagues.mjs (TURN) on every run looks for it, and until it is there the last season goes on. */
import fs from 'node:fs';
import { LEAGUES, NAMES, TODAY, leagueAt } from '../leagues.mjs';
import { csvRows, nbaGames, nhlGames, nflGames, mbbGames } from './sources.mjs';
import { shapeSoccer, shapePro, shapeCollege, matcher, slug, POS4, euroStrength } from './shape.mjs';
import { getPages, grid, inTable, boxes, clubPoints, clubGames, table, gate, frLeague, squad, movesTable, movesClubs, link1, plain } from './wiki.mjs';
import { closeSeason, moved, strength, over } from './season.mjs'; import { moment, dayIn } from './time.mjs'; import { fitMargin, spread } from './fit.mjs';

const RAW = 'https://raw.githubusercontent.com/', SDV = 'https://github.com/sportsdataverse/sportsdataverse-data/releases/download/';
const get = async u => { for (let i = 0; ; i++) { try { const r = await fetch(u, { headers: { 'user-agent': 'matchdesks.com site builder' } }); if (!r.ok) throw new Error(r.status + ' ' + u); return await r.text() } catch (e) { if (i > 2) throw e; await new Promise(f => setTimeout(f, 3000 * (i + 1))) } } };
const read = f => { try { return JSON.parse(fs.readFileSync(f, 'utf8')) } catch { return null } };
fs.mkdirSync('data/leagues', { recursive: true }); fs.mkdirSync('data/squads', { recursive: true });
const status = read('data/status.json') || { leagues: {} }, log = [];

const MONTH = 'january february march april may june july august september october november december'.split(' '), MOIS = 'janvier février mars avril mai juin juillet août septembre octobre novembre décembre'.split(' ');
export const isoDate = s => { const m = (s || '').toLowerCase().match(/(\d{1,2})(?:er)?\s+([a-zéû]+)\s+(\d{4})/); if (!m) return ''; const k = Math.max(MONTH.indexOf(m[2]), MOIS.indexOf(m[2])); return k < 0 ? '' : `${m[3]}-${String(k + 1).padStart(2, '0')}-${m[1].padStart(2, '0')}` };

const fileOf = id => `data/leagues/${id}.json`, waiting = def => { const c = read(fileOf(def.id)); return c && c.y < def.y ? c : null }; // the last season, when the source should have the next one
export function save(L, last, note = '') {
  const f = fileOf(L.id), old = read(f), had = status.leagues[L.id], all = L.played.length + L.rem.length;
  if (old && old.y > L.y) return false;
  if (old && old.y < L.y) { if (L.teams.length < old.teams.length - 4 || all < (old.played.length + old.rem.length) * .7) { log.push(`${L.id}: the new season is not complete in the source yet (${L.teams.length} teams, ${all} games)`); return false } moved(L.id, old, L); log.push(`${L.id}: the season ${L.y}-${String(L.y + 1).slice(2)} begins`) }
  else if (old && (old.teams.length !== L.teams.length || L.played.length < old.played.length - 2)) { log.push(`${L.id}: kept the old file (${old.played.length} games before, ${L.played.length} now)`); return false }
  L.last = last || (old && old.y === L.y && had && had.last) || ''; const text = JSON.stringify(L); if (JSON.stringify(old) !== text) fs.writeFileSync(f, text);
  status.leagues[L.id] = { last: L.last, played: L.played.length, left: L.rem.length, note }; log.push(`${L.id}: ${L.played.length} games, ${L.rem.length} left, last ${L.last}`); return true;
}
/* before the first numbers of a new season are worked out, the last one is closed: its strengths are where the new one starts */
const close = def => { const c = waiting(def); if (!c) return; if (!over(c) && c.last > dayIn(Date.parse(TODAY + 'T12:00Z') - 40 * 864e5, 'UTC')) throw new Error('the last season is still being played'); const x = closeSeason(leagueAt(def.id, c.y), c); if (x) log.push(`${def.id}: last season closed (${x})`) };
/* the name we use for a club, also when it comes from another league */
function ourName(def, x) {
  if (def.names && def.names[x.name]) return def.names[x.name]; if (NAMES[x.name]) return NAMES[x.name]; const known = [...new Set([def, leagueAt(def.above || def.id, def.y), ...LEAGUES.filter(l => l.above === def.id)].flatMap(l => ((read(fileOf(l.id)) || {}).teams || []).map(t => t.n)).concat(Object.values(NAMES)))];
  if (known.includes(x.name)) return x.name; const at = matcher(known), i = x.name ? at(x.name) : -1, j = i < 0 && x.link ? at(x.link) : i; return j >= 0 ? known[j] : x.name.replace(/\s*\(.*\)$/, '');
}
export const nameOf = (n, def) => (def && def.names && def.names[n]) || NAMES[n] || n;

const calendarOf = async def => def.src.cal ? JSON.parse(await get(`${RAW}openfootball/football.json/master/${def.s.dash}/${def.src.cal}.json`)).matches.map(m => ({ h: m.team1, a: m.team2, t: m.date, r: m.round })) : [];
export async function soccerCsv(def) {
  const start = !!waiting(def) || !read(fileOf(def.id)); let rows = [], page = null, dates = [];
  try { rows = csvRows(await get(`${RAW}datasets/football-datasets/main/datasets/${def.src.key}/season-${def.s.file}.csv`)).filter(r => r.HomeTeam && r.FTHG !== '') } catch (e) { if (!start) throw e } // in August the calendar is there before the first results
  if (def.table && !process.env.NO_WIKI) try { page = (await getPages([def.table]))[def.table] } catch (e) { log.push(def.id + ': Wikipedia did not answer') }
  try { dates = await calendarOf(def) } catch (e) { log.push(def.id + ': no calendar') }
  const t = page && table(page.text); let games = rows.map(r => ({ h: nameOf(r.HomeTeam), a: nameOf(r.AwayTeam), x: +r.FTHG, y: +r.FTAG, t: r.Date })), names, adj = {}; const old = read(fileOf(def.id)); if (old && old.y === def.y) old.teams.forEach((x, i) => { if (old.adj[i]) adj[x.n] = old.adj[i] });
  const want = old ? old.teams.length : 0; if (start || new Set(games.flatMap(g => [g.h, g.a])).size < want) { // not every team has played yet: the table knows them all
    names = t ? Object.values(t.team).filter(x => x.name).map(x => ourName(def, x)) : old && !start ? old.teams.map(x => x.n) : []; if (names.length < 16) throw new Error('the teams of the season are not known yet');
    const at = matcher(names), fix = n => { const i = names.includes(n) ? names.indexOf(n) : at(n); if (i < 0) throw new Error('a team in the results that is not in the table: ' + n); return names[i] }; games = games.map(g => ({ ...g, h: fix(g.h), a: fix(g.a) }));
  }
  if (start) close(def); if (t) { const T = names || [...new Set(games.flatMap(g => [g.h, g.a]))], at = matcher(T); adj = {}; for (const k in t.team) { const i = at(t.team[k].name || t.team[k].link || ''); if (i >= 0 && t.team[k].adjust_points) adj[T[i]] = t.team[k].adjust_points } } // points taken away by the league
  let last = games.reduce((m, g) => g.t > m ? g.t : m, ''), upto;
  if (page) { const x = newer(games, page.text, names); if (x.add.length) { games.push(...x.add); if (x.upd > last) last = x.upd; upto = last } log.push(`${def.id}: ${x.note}`) }
  save(shapeSoccer(def, { games, dates, adj, upto, names }), last);
}
/* The file of the five big leagues can be days behind. The results on Wikipedia fill the gap: only games the file does not have yet,
   and only when they agree with the table (if it has numbers of its own) and with the results we already know. */
export function newer(games, text, names) {
  const none = note => ({ add: [], note }), g = [grid(text), inTable(text)].filter(Boolean).sort((a, b) => b.res.length - a.res.length)[0], t = table(text); if (!g || !t) return none('no results or no table on Wikipedia');
  const T = names || [...new Set(games.flatMap(x => [x.h, x.a]))], at = matcher(T), find = x => { const i = at(x.name || ''); return i >= 0 ? i : at(x.link || '') }, who = {};
  for (const k in g.team) { const i = find(g.team[k]); if (i < 0) return none('Wikipedia has a team we do not know: ' + g.team[k].name); who[k] = T[i] }
  if (new Set(Object.values(who)).size !== T.length) return none('the teams on Wikipedia are not our teams');
  const res = g.res.map(([h, a, x, y]) => [who[h], who[a], x, y]), rows = Object.values(t.team);
  if (rows.some(x => x.win + x.draw + x.loss)) { const link = {}; for (const x of rows) { const i = find(x); if (i >= 0) link[T[i]] = x } const ok = gate(res, link); if (!ok.ok) return none(`Wikipedia's results and table differ (${ok.bad.slice(0, 3).join(', ')})`) }
  const have = new Map(games.map(x => [x.h + '|' + x.a, x])), add = [], other = []; let same = 0; for (const [h, a, x, y] of res) { const q = have.get(h + '|' + a); if (!q) add.push({ h, a, x, y, t: '' }); else if (q.x !== x || q.y !== y) other.push(`${h} ${q.x}-${q.y} ${a}, there ${x}-${y}`); else same++ }
  if (other.length > 2 || same < games.length * .9 || add.length > 45) return none(`too different from Wikipedia (${same} of ${games.length} the same, ${other.length} other results, ${add.length} new)`);
  return { add, upd: isoDate(t.upd || g.upd), note: `${add.length} newer results from Wikipedia${other.length ? '. Not the same: ' + other.join('; ') : ''}` };
}
/* res: [[home, away, x, y]] with codes, team: {code: {name, link}} */
export function fromWiki(def, { team, res, tab, upd, bare }, dates = []) { // bare: the table has no numbers of its own to compare with
  const g = bare ? { ok: true } : gate(res, tab); if (!g.ok) { log.push(`${def.id}: results and table differ, old file stays (${g.bad.slice(0, 3).join(', ')})`); return false }
  const name = k => nameOf((team[k].name || '').replace(/\s*\(.*\)$/, ''), def), adj = {}; for (const k in tab) if (tab[k].adjust_points && team[k]) adj[name(k)] = tab[k].adjust_points;
  return save(shapeSoccer(def, { games: res.map(([h, a, x, y]) => ({ h: name(h), a: name(a), x, y })), adj, dates, names: Object.keys(team).map(name), upto: isoDate(upd) }), isoDate(upd));
}
export async function soccerWiki(def) {
  const p = (await getPages([def.src.page], def.src.host))[def.src.page]; if (!p) throw new Error('page missing'); const start = !!waiting(def);
  let dates = []; try { dates = await calendarOf(def) } catch { }
  const begin = team => { const names = Object.values(team).filter(x => x.name).map(x => nameOf(x.name.replace(/\s*\(.*\)$/, ''), def)); if (names.length < 12) throw new Error('the teams of the season are not known yet'); if (start) close(def); return save(shapeSoccer(def, { games: [], dates, names }), '') }; // the table of a season without a game
  if (def.src.host) { const f = frLeague(p.text); if (!f.res.length && Object.values(f.team).every(x => !(x.win + x.draw + x.loss))) return begin(f.team); if (start) close(def); return fromWiki(def, { team: f.team, res: f.res, tab: f.team, upd: f.upd }, dates) }
  const t = table(p.text), g = [grid(p.text), inTable(p.text)].filter(Boolean).sort((a, b) => b.res.length - a.res.length)[0]; if ((!g || !g.res.length) && t && Object.values(t.team).every(x => !(x.win + x.draw + x.loss))) return begin(t.team); if (!g || !t) throw new Error('no grid on the page');
  const byLink = {}; for (const k in t.team) byLink[t.team[k].link || t.team[k].name] = k; // grid and table may use other codes
  const team = {}, tab = {}; for (const k in g.team) { const j = byLink[g.team[k].link || g.team[k].name] || k; if (!t.team[j]) throw new Error('team without a row: ' + k); team[k] = { ...g.team[k], name: t.team[j].name || g.team[k].name }; tab[k] = t.team[j] }
  if (start) close(def); return fromWiki(def, { team, res: g.res, tab, upd: g.upd || t.upd, bare: Object.values(t.team).every(x => !(x.win + x.draw + x.loss)) }, dates);
}
export function fromBoxes(def, games, points) {
  const land = {}; for (const g of games) { land[nameOf(g.h)] = g.hc; land[nameOf(g.a)] = g.ac } const pts = Object.fromEntries(Object.entries(points).map(([k, v]) => [nameOf(k), v])), lost = Object.keys(land).filter(t => !pts[t]); if (Object.keys(land).length !== 36 || games.length !== 144 || lost.length) throw new Error(`league phase not complete on the page: ${Object.keys(land).length} clubs, ${games.length} games, no points for ${lost.join(', ')}`);
  const G = games.map(g => ({ ...g, h: nameOf(g.h), a: nameOf(g.a), k: g.hour ? moment(g.t, g.hour, def.tz) : 0 })), done = G.filter(g => g.x !== null);
  return save(shapeSoccer(def, { games: done, names: Object.keys(land), fixtures: G.filter(g => g.x === null), land, strength: euroStrength(pts, land) }), done.reduce((m, g) => g.t > m ? g.t : m, ''));
}
export async function soccerUefa(def) { const p = (await getPages([def.src.page]))[def.src.page]; if (!p) throw new Error('page missing'); return fromBoxes(def, boxes(p.text), clubPoints(p.text)) }

/* ---------- squads and moves ---------- */
export function shapeSquads(def, L, clubs, lists) { // clubs: {team index: {art, now, loan}}, lists: {summer: [...], winter: [...]}
  const old = read(`data/squads/${def.id}.json`) || { teams: {} }, out = { date: new Date().toISOString().slice(0, 10), windows: Object.keys(lists), teams: {} }, at = matcher(L.teams.map(t => t.n));
  L.teams.forEach((t, i) => {
    const c = clubs[i], good = c && c.now.length >= 14 && c.now.length <= 48 && c.now.some(p => p[1] === 'GK');
    if (good) { const now = {}; for (const k of POS4) now[k] = c.now.filter(p => p[1] === k).map(p => p[0]); out.teams[t.u] = { art: c.art, now, loan: c.loan.map(p => [p[0], p[2].replace(/^on loan (at|to)\s+/i, '')]), moves: {} } }
    else if (old.teams[t.u]) out.teams[t.u] = { ...old.teams[t.u], moves: {} }; else out.teams[t.u] = { now: null, loan: [], moves: {} };
  });
  for (const w in lists) {
    const seen = new Set(); for (const t of L.teams) out.teams[t.u].moves[w] = { in: [], out: [] };
    for (const m of lists[w]) { // {name, from, to, fee, kind}
      const f = m.fi !== undefined ? m.fi : at(m.from || ''), t = m.ti !== undefined ? m.ti : at(m.to || ''), id = m.name + f + t; if (seen.has(id)) continue; seen.add(id);
      if (t >= 0) out.teams[L.teams[t].u].moves[w].in.push([m.name, f >= 0 ? L.teams[f].n : m.from, m.fee || '', m.kind || '']);
      if (f >= 0) out.teams[L.teams[f].u].moves[w].out.push([m.name, t >= 0 ? L.teams[t].n : m.to, m.fee || '', m.kind || '']);
    }
  }
  return out;
}
export function clubLists(byClub, L) { // {club: {in, out}} to one list; a move between two clubs of the league appears once
  const at = matcher(L.teams.map(t => t.n)), out = [];
  for (const c in byClub) { const i = at(byClub[c].link || c) >= 0 ? at(byClub[c].link || c) : at(c); if (i < 0) continue; for (const p of byClub[c].in) out.push({ name: p.name, from: p.club, ti: i, fi: at(p.club || '-'), to: '', fee: '', kind: p.kind }); for (const p of byClub[c].out) out.push({ name: p.name, to: p.club || p.note, fi: i, ti: at(p.club || '-'), from: '', fee: '', kind: p.kind }) }
  return out;
}
export async function squads(def) {
  const L = read(`data/leagues/${def.id}.json`); if (!L) return; const at = matcher(L.teams.map(t => t.n)), tp = def.table || def.src.page, page = (await getPages([tp]))[tp], t = table(page.text), art = {};
  for (const k in t.team) { const i = at(t.team[k].name || '') >= 0 ? at(t.team[k].name) : at(t.team[k].link || ''); if (i >= 0) art[i] = t.team[k].link || t.team[k].name }
  const P = await getPages(Object.values(art)), clubs = {}; for (const i in art) { const p = P[art[i]]; if (p) clubs[i] = { art: p.title, ...squad(p.text) } }
  const lists = {}, T = { winter: `List of ${def.moves} football transfers winter ${def.s.wiki}`, summer: `List of ${def.moves} football transfers summer ${def.y}` }, Q = await getPages(Object.values(T));
  for (const w in T) { const p = Q[T[w]]; if (!p) continue; const a = movesTable(p.text); lists[w] = a.length > 20 ? a : clubLists(movesClubs(p.text), L); if (!lists[w].length) delete lists[w] }
  const S = shapeSquads(def, L, clubs, lists); fs.writeFileSync(`data/squads/${def.id}.json`, JSON.stringify(S)); log.push(`${def.id}: squads of ${Object.values(S.teams).filter(x => x.now).length} clubs, moves ${Object.entries(lists).map(([w, a]) => w + ' ' + a.length).join(', ')}`);
}

/* ---------- the exact days and hours of the coming games ---------- */
const DAYS = 'data/days.json';
export async function days(def) { // every game stands on the season pages of both clubs. A page that knows the hour counts. When the two pages have different days, the game was moved and only one page knows: the one that left the old calendar
  const L = read(fileOf(def.id)); if (!L || !L.rem.length) return; const tp = def.table || def.src.page, page = (await getPages([tp]))[tp], t = page && table(page.text); if (!t) return; const at = matcher(L.teams.map(x => x.n)), who = x => { const i = at(x.name || ''); return i >= 0 ? i : x.link ? at(x.link) : -1 };
  const clubs = Object.values(t.team).filter(x => x.link).map(x => `${def.s.wiki} ${x.link} season`), P = await getPages(clubs), found = {}; let read_ = 0;
  for (const c of clubs) { const p = P[c]; if (!p) continue; const G = clubGames(p.text); if (G.length) read_++; for (const g of G) { const h = who(g.h), a = who(g.a); if (h < 0 || a < 0 || h === a) continue; (found[`${L.teams[h].u}|${L.teams[a].u}`] = found[`${L.teams[h].u}|${L.teams[a].u}`] || []).push({ ...g, time: p.time }) } }
  const D = read(DAYS) || {}, now = {}, was = D[def.id] && D[def.id].y === L.y ? D[def.id].d : {}; let exact = 0, differ = [];
  for (const r of L.rem) { const k = `${L.teams[r[0]].u}|${L.teams[r[1]].u}`, F = (found[k] || []).filter(x => x.day >= dayIn(Date.parse(TODAY + 'T12:00Z') - 3 * 864e5, 'UTC')).sort((a, b) => a.time < b.time ? 1 : -1), H = F.filter(x => x.hour), plan = r[2] >= 0 ? new Date(Date.UTC(L.y, 7, 1 + r[2])).toISOString().slice(0, 10) : ''; if (H.length > 1 && H.some(x => x.day !== H[0].day)) { const m = H.findIndex(x => x.day !== plan); if (m > 0) H.unshift(...H.splice(m, 1)); differ.push(`${k} ${H.map(x => x.day.slice(5)).join(' or ')}`) } if (H.length) { exact++; now[k] = [H[0].day, new Date(moment(H[0].day, H[0].hour, def.tz)).toISOString().slice(0, 16) + 'Z'] } else if (F.length > 1 && F.every(x => x.day === F[0].day)) now[k] = [F[0].day, '']; else if (was[k] && !F.length) now[k] = was[k] }
  D[def.id] = { y: L.y, d: now }; fs.writeFileSync(DAYS, JSON.stringify(D)); log.push(`${def.id}: ${read_} of ${clubs.length} season pages, exact hour for ${exact} of ${L.rem.length} coming games${differ.length ? `, two days for ${differ.slice(0, 3).join(', ')}` : ''}`);
}
const DIV = { E0: 'premier-league', E1: 'championship', E2: 'league-one', E3: 'league-two', SP1: 'la-liga', SP2: 'segunda', I1: 'serie-a', I2: 'serie-b', D1: 'bundesliga', F1: 'ligue-1', N1: 'eredivisie', P1: 'primeira-liga' };
export function nextDays(text) { // the list of the next few days (football-data.co.uk), hours in British time
  const D = read(DAYS) || {}, at = {}, n = {}, other = [], lost = new Set(); let rows = 0; for (const r of csvRows(text)) {
    const id = DIV[(r.Div || '').trim()], L = id && (at[id] ? at[id].L : read(fileOf(id))), d = (r.Date || '').match(/^(\d{1,2})\/(\d{1,2})\/(\d{2,4})$/); if (!L || !d || !/^\d{1,2}:\d\d$/.test(r.Time || '')) continue; if (!at[id]) at[id] = { L, f: matcher(L.teams.map(x => x.n)) };
    const h = at[id].f(nameOf(r.HomeTeam)), a = at[id].f(nameOf(r.AwayTeam)), def = leagueAt(id, L.y); rows++; if (h < 0) lost.add(r.HomeTeam); if (a < 0) lost.add(r.AwayTeam); if (h < 0 || a < 0 || !L.rem.some(q => q[0] === h && q[1] === a)) continue; const ms = moment(`${d[3].length === 2 ? '20' + d[3] : d[3]}-${d[2].padStart(2, '0')}-${d[1].padStart(2, '0')}`, r.Time.padStart(5, '0'), 'Europe/London'), k = `${L.teams[h].u}|${L.teams[a].u}`;
    if (!D[id] || D[id].y !== L.y) D[id] = { y: L.y, d: {} }; const v = [dayIn(ms, def.tz), new Date(ms).toISOString().slice(0, 16) + 'Z'], w = D[id].d[k]; if (w && w[1] && w[1] !== v[1]) other.push(`${k} ${w[1]} / ${v[1]}`); D[id].d[k] = v; n[id] = (n[id] || 0) + 1;
  }
  fs.writeFileSync(DAYS, JSON.stringify(D)); log.push(`next days: ${rows} games in the list, ${Object.entries(n).map(([k, v]) => k + ' ' + v).join(', ') || 'none of them still to come'}${lost.size ? '. Names we do not know: ' + [...lost].slice(0, 12).join(', ') : ''}${other.length ? '. Not the same as Wikipedia: ' + other.slice(0, 4).join('; ') : ''}`);
}

async function main() {
  const full = process.env.FULL !== '0', only = process.argv.slice(2), want = id => !only.length || only.includes(id), wiki = !process.env.NO_WIKI;
  const step = async (name, f) => { try { await f(); return true } catch (e) { log.push(`${name}: FAILED, old file stays. ${e.message}`); return false } };
  /* a league: the season of today, and when that is not there yet, the last one as long as it has games left */
  const league = async (def, f) => { const c = waiting(def); if (!c) return step(def.id, () => f(def)); try { await f(def) } catch (e) { log.push(`${def.id}: the season ${def.season} is not there yet (${e.message})`) } if (waiting(def) && c.rem.length) await step(def.id, () => f(leagueAt(def.id, c.y))) };
  for (const d of LEAGUES.filter(l => l.sport === 'soccer' && want(l.id))) { if (d.src.kind === 'csv') await league(d, soccerCsv); else if (wiki) await league(d, d.src.kind === 'uefa' ? soccerUefa : soccerWiki) }
  const by = id => LEAGUES.find(l => l.id === id), lastOf = g => { const t = g.filter(q => q.x !== null).reduce((m, q) => q.t > m ? q.t : m, ''); return !t ? '' : t.length > 11 ? new Date(Date.parse(t) - 5 * 36e5).toISOString().slice(0, 10) : t }; // American evening games carry the next day's date in UTC
  const PRO = { nba: async s => nbaGames(await get(SDV + `espn_nba_schedules/nba_schedule_${s.end}.csv`)), nhl: async (s, y) => { let p = 'game_id,period_type\n'; try { p = await get(SDV + `nhl_shots_by_period/shots_by_period_${s.end}.csv`) } catch (e) { if (new Date(TODAY) > new Date(`${y}-10-20`)) throw e } return nhlGames(await get(SDV + `nhl_schedules/nhl_schedule_${s.end}.csv`), p) }, nfl: async (s, y) => nflGames(await get(RAW + 'nflverse/nfldata/master/data/games.csv'), y) };
  for (const id in PRO) if (want(id)) await league(by(id), async def => { const g = await PRO[id](def.s, def.y); if (g.length < 100) throw new Error('no games in the file'); if (waiting(def)) close(def); save(shapePro(def, g), lastOf(g)) });
  const C = LEAGUES.filter(l => l.sport === 'college' && want(l.id)), college = async defs => {
    const s = defs[0].s, g = mbbGames(await get(SDV + `espn_mens_college_basketball_schedules/mbb_schedule_${s.end}.csv`)); if (g.length < 2000) throw new Error('no games in the file');
    if (waiting(defs[0])) { const was = read('data/prior/mbb.json'), end = s.end - 1; if (!was || was.y !== end) { const G = mbbGames(await get(SDV + `espn_mens_college_basketball_schedules/mbb_schedule_${end}.csv`)).filter(q => q.x !== null), T = [...new Set(G.flatMap(q => [q.h, q.a]))], ix = Object.fromEntries(T.map((t, i) => [t, i])), P = G.map(q => [ix[q.h], ix[q.a], q.m, q.n]), m = fitMargin(P, T.length, T.map(() => 0), { k: 4, cap: 20, home: 3.2 }); fs.writeFileSync('data/prior/mbb.json', JSON.stringify({ y: end, teams: Object.fromEntries(T.map((t, i) => [t, +m.rate[i].toFixed(2)])), sigma: +spread(P, m).toFixed(3) })); log.push(`college: strength of ${T.length} teams from last season`) } }
    const last = lastOf(g); for (const L of shapeCollege(defs, g)) save(L, last);
  };
  if (C.length) { const c = waiting(C[0]); if (!c) await step('college', () => college(C)); else { try { await college(C) } catch (e) { log.push(`college: the season ${C[0].season} is not there yet (${e.message})`) } if (waiting(C[0]) && c.rem.length) await step('college', () => college(C.map(d => leagueAt(d.id, c.y)))) } }
  const now = d => { const c = read(fileOf(d.id)); return c && c.y !== d.y ? leagueAt(d.id, c.y) : d }; // squads and days belong to the season that is on the site
  if (full && wiki) { for (const d of LEAGUES.filter(l => l.moves && want(l.id))) await step(d.id + ' squads', () => squads(now(d))); for (const d of LEAGUES.filter(l => l.sport === 'soccer' && !l.phase && !l.src.host && l.country !== 'Tunisia' && l.country !== 'Brazil' && want(l.id))) await step(d.id + ' days', () => days(now(d))) }
  if (wiki && !only.length) await step('next days', async () => nextDays(await get('https://www.football-data.co.uk/fixtures.csv')));
  status.built = new Date().toISOString(); status.full = full ? status.built : status.full; status.log = log; fs.writeFileSync('data/status.json', JSON.stringify(status, null, 1)); console.log(log.join('\n'));
  if (log.filter(l => /FAILED/.test(l)).length > 8) process.exitCode = 1;
}
export { status, log, main };
if (process.argv[1] && process.argv[1].endsWith('update.mjs')) main();
