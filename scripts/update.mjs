/* Gets the newest results, squads and moves. Run every day (GitHub does it, see .github/workflows/daily.yml).
   A source that does not answer, or whose numbers do not add up, changes nothing: the last good file stays. */
import fs from 'node:fs';
import { LEAGUES, NAMES, YEAR, SEASON } from '../leagues.mjs';
import { csvRows, nbaGames, nhlGames, nflGames, mbbGames } from './sources.mjs';
import { shapeSoccer, shapePro, shapeCollege, matcher, slug, POS4, euroStrength } from './shape.mjs';
import { getPages, grid, inTable, boxes, clubPoints, table, gate, frLeague, squad, movesTable, movesClubs, link1, plain } from './wiki.mjs';

const RAW = 'https://raw.githubusercontent.com/', SDV = 'https://github.com/sportsdataverse/sportsdataverse-data/releases/download/';
const get = async u => { for (let i = 0; ; i++) { try { const r = await fetch(u, { headers: { 'user-agent': 'matchdesks.com site builder' } }); if (!r.ok) throw new Error(r.status + ' ' + u); return await r.text() } catch (e) { if (i > 2) throw e; await new Promise(f => setTimeout(f, 3000 * (i + 1))) } } };
const read = f => { try { return JSON.parse(fs.readFileSync(f, 'utf8')) } catch { return null } };
fs.mkdirSync('data/leagues', { recursive: true }); fs.mkdirSync('data/squads', { recursive: true });
const status = read('data/status.json') || { leagues: {} }, log = [];

const MONTH = 'january february march april may june july august september october november december'.split(' '), MOIS = 'janvier février mars avril mai juin juillet août septembre octobre novembre décembre'.split(' ');
export const isoDate = s => { const m = (s || '').toLowerCase().match(/(\d{1,2})(?:er)?\s+([a-zéû]+)\s+(\d{4})/); if (!m) return ''; const k = Math.max(MONTH.indexOf(m[2]), MOIS.indexOf(m[2])); return k < 0 ? '' : `${m[3]}-${String(k + 1).padStart(2, '0')}-${m[1].padStart(2, '0')}` };

export function save(L, last, note = '') {
  const f = `data/leagues/${L.id}.json`, old = read(f), had = status.leagues[L.id];
  if (old && !process.env.NEW_SEASON) {
    if (old.teams.length !== L.teams.length || L.played.length < old.played.length - 2) { log.push(`${L.id}: kept the old file (${old.played.length} games before, ${L.played.length} now)`); return false }
  }
  L.last = last || (had && had.last) || ''; fs.writeFileSync(f, JSON.stringify(L));
  status.leagues[L.id] = { last: L.last, played: L.played.length, left: L.rem.length, note }; log.push(`${L.id}: ${L.played.length} games, ${L.rem.length} left, last ${L.last}`); return true;
}
export const nameOf = (n, def) => (def && def.names && def.names[n]) || NAMES[n] || n;

async function soccerCsv(def) {
  const rows = csvRows(await get(`${RAW}datasets/football-datasets/main/datasets/${def.src.key}/season-${SEASON.file}.csv`)).filter(r => r.HomeTeam && r.FTHG !== '');
  const games = rows.map(r => ({ h: nameOf(r.HomeTeam), a: nameOf(r.AwayTeam), x: +r.FTHG, y: +r.FTAG, t: r.Date }));
  let dates = []; try { dates = JSON.parse(await get(`${RAW}openfootball/football.json/master/${SEASON.dash}/${def.src.cal}.json`)).matches.map(m => ({ h: m.team1, a: m.team2, t: m.date, r: m.round })) } catch (e) { log.push(def.id + ': no calendar') }
  let adj = {}; const old = read(`data/leagues/${def.id}.json`); if (old) old.teams.forEach((t, i) => { if (old.adj[i]) adj[t.n] = old.adj[i] });
  if (def.table && !process.env.NO_WIKI) try { // points taken away by the league, from the table on Wikipedia
    const p = (await getPages([def.table]))[def.table], t = p && table(p.text); if (t) { const at = matcher([...new Set(games.flatMap(g => [g.h, g.a]))]), T = [...new Set(games.flatMap(g => [g.h, g.a]))]; adj = {}; for (const k in t.team) { const i = at(t.team[k].name || t.team[k].link || ''); if (i >= 0 && t.team[k].adjust_points) adj[T[i]] = t.team[k].adjust_points } }
  } catch (e) { log.push(def.id + ': table not read') }
  let last = games.reduce((m, g) => g.t > m ? g.t : m, ''), upto;
  if (def.table && !process.env.NO_WIKI) try {
    const p = (await getPages([def.table]))[def.table], x = p && newer(games, p.text);
    if (x && x.add.length) { games.push(...x.add); if (x.upd > last) last = x.upd; upto = last } if (x) log.push(`${def.id}: ${x.note}`);
  } catch (e) { log.push(def.id + ': newer results not read. ' + e.message) }
  save(shapeSoccer(def, { games, dates, adj, upto }), last);
}
/* The file of the five big leagues can be days behind. The results on Wikipedia fill the gap: only games the file does not have yet,
   and only when they agree with the table (if it has numbers of its own) and with the results we already know. */
export function newer(games, text) {
  const none = note => ({ add: [], note }), g = [grid(text), inTable(text)].filter(Boolean).sort((a, b) => b.res.length - a.res.length)[0], t = table(text); if (!g || !t) return none('no results or no table on Wikipedia');
  const T = [...new Set(games.flatMap(x => [x.h, x.a]))], at = matcher(T), find = x => { const i = at(x.name || ''); return i >= 0 ? i : at(x.link || '') }, who = {};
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
  const p = (await getPages([def.src.page], def.src.host))[def.src.page]; if (!p) throw new Error('page missing');
  let dates = []; if (def.src.cal) try { dates = JSON.parse(await get(`${RAW}openfootball/football.json/master/${SEASON.dash}/${def.src.cal}.json`)).matches.map(m => ({ h: m.team1, a: m.team2, t: m.date, r: m.round })) } catch { }
  if (def.src.host) { const f = frLeague(p.text); return fromWiki(def, { team: f.team, res: f.res, tab: f.team, upd: f.upd }, dates) }
  const t = table(p.text), g = [grid(p.text), inTable(p.text)].filter(Boolean).sort((a, b) => b.res.length - a.res.length)[0]; if (!g && t && Object.values(t.team).every(x => !(x.win + x.draw + x.loss))) { log.push(def.id + ': the season has not started'); return false } if (!g || !t) throw new Error('no grid on the page');
  const byLink = {}; for (const k in t.team) byLink[t.team[k].link || t.team[k].name] = k; // grid and table may use other codes
  const team = {}, tab = {}; for (const k in g.team) { const j = byLink[g.team[k].link || g.team[k].name] || k; if (!t.team[j]) throw new Error('team without a row: ' + k); team[k] = { ...g.team[k], name: t.team[j].name || g.team[k].name }; tab[k] = t.team[j] }
  return fromWiki(def, { team, res: g.res, tab, upd: g.upd || t.upd, bare: Object.values(t.team).every(x => !(x.win + x.draw + x.loss)) }, dates);
}
export function fromBoxes(def, games, points) {
  const land = {}; for (const g of games) { land[nameOf(g.h)] = g.hc; land[nameOf(g.a)] = g.ac } const pts = Object.fromEntries(Object.entries(points).map(([k, v]) => [nameOf(k), v])), lost = Object.keys(land).filter(t => !pts[t]); if (Object.keys(land).length !== 36 || games.length !== 144 || lost.length) throw new Error(`league phase not complete on the page: ${Object.keys(land).length} clubs, ${games.length} games, no points for ${lost.join(', ')}`);
  const G = games.map(g => ({ ...g, h: nameOf(g.h), a: nameOf(g.a) })), done = G.filter(g => g.x !== null);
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
  const lists = {}, T = { winter: `List of ${def.moves} football transfers winter ${SEASON.wiki}`, summer: `List of ${def.moves} football transfers summer ${YEAR}` }, Q = await getPages(Object.values(T));
  for (const w in T) { const p = Q[T[w]]; if (!p) continue; const a = movesTable(p.text); lists[w] = a.length > 20 ? a : clubLists(movesClubs(p.text), L); if (!lists[w].length) delete lists[w] }
  const S = shapeSquads(def, L, clubs, lists); fs.writeFileSync(`data/squads/${def.id}.json`, JSON.stringify(S)); log.push(`${def.id}: squads of ${Object.values(S.teams).filter(x => x.now).length} clubs, moves ${Object.entries(lists).map(([w, a]) => w + ' ' + a.length).join(', ')}`);
}

async function main() {
  const step = async (name, f) => { try { await f() } catch (e) { log.push(`${name}: FAILED, old file stays. ${e.message}`) } }, only = process.argv.slice(2), want = id => !only.length || only.includes(id);
  for (const d of LEAGUES.filter(l => l.sport === 'soccer' && want(l.id))) { if (d.src.kind === 'csv') await step(d.id, () => soccerCsv(d)); else if (!process.env.NO_WIKI) await step(d.id, () => d.src.kind === 'uefa' ? soccerUefa(d) : soccerWiki(d)) }
  const by = id => LEAGUES.find(l => l.id === id), lastOf = g => { const t = g.filter(q => q.x !== null).reduce((m, q) => q.t > m ? q.t : m, ''); return !t ? '' : t.length > 11 ? new Date(Date.parse(t) - 5 * 36e5).toISOString().slice(0, 10) : t }; // American evening games carry the next day's date in UTC
  if (want('nba')) await step('nba', async () => { const g = nbaGames(await get(SDV + `espn_nba_schedules/nba_schedule_${SEASON.end}.csv`)); save(shapePro(by('nba'), g), lastOf(g)) });
  if (want('nhl')) await step('nhl', async () => { const g = nhlGames(await get(SDV + `nhl_schedules/nhl_schedule_${SEASON.end}.csv`), await get(SDV + `nhl_shots_by_period/shots_by_period_${SEASON.end}.csv`)); save(shapePro(by('nhl'), g), lastOf(g)) });
  if (want('nfl')) await step('nfl', async () => { const g = nflGames(await get(RAW + 'nflverse/nfldata/master/data/games.csv'), YEAR); save(shapePro(by('nfl'), g), lastOf(g)) });
  const C = LEAGUES.filter(l => l.sport === 'college' && want(l.id));
  if (C.length) await step('college', async () => { const g = mbbGames(await get(SDV + `espn_mens_college_basketball_schedules/mbb_schedule_${SEASON.end}.csv`)); const last = lastOf(g); for (const L of shapeCollege(C, g)) save(L, last) });
  if (!process.env.NO_WIKI) for (const d of LEAGUES.filter(l => l.moves && want(l.id))) await step(d.id + ' squads', () => squads(d));
  status.built = new Date().toISOString(); status.log = log; fs.writeFileSync('data/status.json', JSON.stringify(status, null, 1)); console.log(log.join('\n'));
  if (log.filter(l => /FAILED/.test(l)).length > 8) process.exitCode = 1;
}
export { status, log };
if (process.argv[1] && process.argv[1].endsWith('update.mjs')) main();
