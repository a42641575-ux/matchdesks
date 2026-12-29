/* Turns lists of games into the small file each league page works with. */
import fs from 'node:fs';
import { DIVISIONS, NFL_NAMES, YEAR } from '../leagues.mjs';
import { fitSoccer, fitMargin } from './fit.mjs'; import { minute, base } from './time.mjs';

export const slug = s => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/ø/g, 'o').replace(/ß/g, 'ss').replace(/['’.()&]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const SHORT = { 'Manchester City': 'Man City', 'Manchester United': 'Man United', 'Nottingham Forest': 'Forest', 'Newcastle United': 'Newcastle', 'Coventry City': 'Coventry', 'Hull City': 'Hull', 'Ipswich Town': 'Ipswich', 'Leeds United': 'Leeds', 'Crystal Palace': 'C. Palace', 'Paris Saint-Germain': 'PSG', 'Borussia Dortmund': 'Dortmund', Mönchengladbach: 'Gladbach', 'Eintracht Frankfurt': 'Frankfurt', 'Bayer Leverkusen': 'Leverkusen', 'Bayern Munich': 'Bayern', 'Werder Bremen': 'Bremen', 'Deportivo La Coruña': 'Deportivo', 'Racing Santander': 'Racing', 'Real Sociedad': 'R. Sociedad', 'Rayo Vallecano': 'Rayo', 'Athletic Bilbao': 'Athletic', 'Atlético Madrid': 'Atlético', 'Celta Vigo': 'Celta', 'Real Betis': 'Betis', 'Inter Milan': 'Inter', 'Vitória de Guimarães': 'Vitória', 'Estrela da Amadora': 'Estrela', 'Académico de Viseu': 'Académico', 'Estoril Praia': 'Estoril', 'PSV Eindhoven': 'PSV', 'NEC Nijmegen': 'NEC', 'AZ Alkmaar': 'AZ', 'Go Ahead Eagles': 'GA Eagles', 'Sparta Rotterdam': 'Sparta', 'Fortuna Sittard': 'Fortuna', 'Espérance de Tunis': 'Espérance', 'PS Sakiet Eddaïer': 'Sakiet Eddaïer', 'ES Hammam Sousse': 'Hammam Sousse', 'CS Hammam-Lif': 'Hammam-Lif', 'US Ben Guerdane': 'Ben Guerdane', 'Raja Casablanca': 'Raja', 'Wydad Casablanca': 'Wydad', 'FUS Rabat': 'FUS', 'Maghreb de Fès': 'MAS Fès', 'Hassania Agadir': 'Hassania', 'Ittihad Tanger': 'Ittihad', 'Difaâ El Jadida': 'Difaâ', 'Moghreb Tétouan': 'Tétouan', 'CODM Meknès': 'Meknès', 'Renaissance Zemamra': 'Zemamra', 'Kawkab Marrakech': 'Kawkab', 'Union Touarga': 'Touarga', 'Widad Témara': 'Témara',
  'Mississippi State': 'Miss. State', 'South Carolina': 'S. Carolina', 'North Carolina': 'N. Carolina', 'Boston College': 'Boston Coll.', 'Wake Forest': 'Wake Forest', 'Michigan State': 'Mich. State', 'Northwestern': 'N’western', 'Oklahoma State': 'Okla. State', 'West Virginia': 'W. Virginia', 'Arizona State': 'Ariz. State', 'George Washington': 'G. Washington', 'Loyola Chicago': 'Loyola Chi.', 'Saint Joseph\'s': 'St. Joseph’s', 'St. Bonaventure': 'Bonaventure', 'Central Michigan': 'C. Michigan', 'Eastern Michigan': 'E. Michigan', 'Western Michigan': 'W. Michigan', 'Bowling Green': 'Bowl. Green', 'Massachusetts': 'UMass', 'Florida Atlantic': 'FAU', 'Washington State': 'Wash. State', 'San Diego State': 'San Diego St.', 'Colorado State': 'Colo. State', 'Trail Blazers': 'Blazers', 'Golden Knights': 'Knights', 'Blue Jackets': 'Blue Jackets', 'Maple Leafs': 'Maple Leafs', 'Virginia Tech': 'Va. Tech', 'Georgia Tech': 'Ga. Tech', 'Florida State': 'Florida St.', 'Grand Canyon': 'Gr. Canyon', 'San José State': 'San José St.' };
Object.assign(SHORT, { 'Sheffield United': 'Sheff Utd', 'Sheffield Wednesday': 'Sheff Wed', 'Bristol City': 'Bristol City', 'Bristol Rovers': 'Bristol R.', 'Notts County': 'Notts Co', 'Leyton Orient': 'Orient', 'Peterborough United': 'Peterboro', 'AFC Wimbledon': 'Wimbledon', 'Crewe Alexandra': 'Crewe', 'Accrington Stanley': 'Accrington', 'Plymouth Argyle': 'Plymouth', 'Preston North End': 'Preston', 'Oxford United': 'Oxford', 'Cambridge United': 'Cambridge', 'Real Oviedo': 'Oviedo', 'Real Sociedad B': 'R. Sociedad B', 'Sporting Gijón': 'Sporting', 'Celta Fortuna': 'Celta B', 'Hellas Verona': 'Verona', 'Virtus Entella': 'Entella', 'Sporting CP': 'Sporting', 'Shakhtar Donetsk': 'Shakhtar', 'Slavia Prague': 'Slavia', 'Slovan Bratislava': 'Slovan', 'Club Brugge': 'Brugge', 'AEK Athens': 'AEK', 'Bodø/Glimt': 'Bodø', "Hapoel Be'er Sheva": 'Be’er Sheva', 'Jagiellonia Białystok': 'Jagiellonia', 'Union Saint-Gilloise': 'Union SG', 'Viktoria Plzeň': 'Plzeň', 'Ararat-Armenia': 'Ararat', 'Sparta Prague': 'Sparta', 'Dinamo Zagreb': 'D. Zagreb', 'Levski Sofia': 'Levski', 'Lech Poznań': 'Lech', 'Sturm Graz': 'Sturm', 'Novorizontino': 'Novorizont.', 'Internacional': 'Inter-RS', 'Corinthians': 'Corinthians', 'Chapecoense': 'Chape' });
const ENGLISH = / (City|Town|United|Rovers|Athletic|Wanderers|County)$/;
export const short = (n, eng) => SHORT[n] || (eng ? n.replace(ENGLISH, '') : n);
export const dayOf = (t, y = YEAR) => Math.floor((Date.parse(t) - base(y)) / 864e5); // days since 1 August
const DROP = new Set('fc cf afc sc ac as ss us ssc rcd ca ud cd club de la calcio cp sv vfb vfl tsg fsv 1 1899 1900 1901 1904 1907 1909 1913 1919 1963 04 05 07 29 63 65 the bc sco osc rc ogc aj es estac losc stade futebol gd cs sbv fk if ii futbol balompie praia sad a coruna'.split(' '));
const ALIAS = { 'wolverhampton wanderers': 'wolves', 'west bromwich albion': 'west brom', 'queens park rangers': 'qpr', 'milton keynes dons': 'mk dons', 'internazionale milano': 'inter milan', 'milan': 'ac milan', 'bayern munchen': 'bayern munich', 'sport lisboa e benfica': 'benfica', 'sporting clube braga': 'braga', 'sporting clube portugal': 'sporting', 'sporting': 'sporting', 'olympique lyonnais': 'lyon', 'olympique marseille': 'marseille', 'brestois': 'brest', 'rennais': 'rennes', 'racing lens': 'lens', 'strasbourg alsace': 'strasbourg', 'athletic': 'athletic bilbao', 'atletico madrid': 'atletico madrid', 'espanyol barcelona': 'espanyol', 'rayo vallecano madrid': 'rayo vallecano', 'real racing santander': 'racing santander', 'racing santander': 'racing santander', 'psv': 'psv eindhoven', 'nec': 'nec nijmegen', 'az': 'az alkmaar', 'cambuur leeuwarden': 'cambuur', 'feyenoord rotterdam': 'feyenoord', 'excelsior rotterdam': 'excelsior', 'willem tilburg': 'willem', 'vitoria': 'vitoria guimaraes', 'borussia monchengladbach': 'monchengladbach', 'brighton hove albion': 'brighton', 'tottenham hotspur': 'tottenham', 'hellas verona': 'hellas verona', 'deportivo alaves': 'alaves', 'deportivo': 'deportivo', 'atalanta bergamasca': 'atalanta', 'como': 'como', 'troyes': 'troyes', 'hamburger': 'hamburg', 'troyes aube champagne': 'troyes', 'havre': 'havre', 'spezia': 'spezia', 'paris saint germain': 'paris saint germain' };
export const key = n => { const s = n.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/ø/g, 'o').replace(/&/g, ' ').replace(/\bhove albion\b/, 'hove albion').replace(/[^a-z0-9]+/g, ' ').trim().split(' ').filter(w => !DROP.has(w)).join(' '); return ALIAS[s] || s };
export function matcher(teams) { // finds our team for a name written another way
  const m = new Map(teams.map((t, i) => [key(t), i]));
  return n => { const k = key(n); if (m.has(k)) return m.get(k); const w = k.split(' '); let best = -1, hits = 0; for (const [q, i] of m) { const a = q.split(' '); if (a.every(x => w.includes(x)) || w.every(x => a.includes(x))) { hits++; best = i } } return hits === 1 ? best : -1 };
}
const prior = id => { try { return JSON.parse(fs.readFileSync(new URL(`../data/prior/${id}.json`, import.meta.url))) } catch { return null } };

/* games: [{h, a, x, y, t}] with the names people use. dates: [{h, a, t, r}] calendar of the season, if there is one.
   fixtures: the games left, for a league phase in which not everybody meets everybody.
   A game that is left is [home, away, day, round, kick-off]: kick-off in minutes after 1 August (UTC), 0 = the day is fixed but not the time, -1 = the league has not fixed the day yet. */
export function shapeSoccer(def, { games, adj = {}, dates = [], names, fixtures, land = {}, strength, upto }) {
  const y0 = def.y || YEAR, day = t => dayOf(t + 'T12:00Z', y0), T = (names || [...new Set(games.flatMap(g => [g.h, g.a]))]).slice().sort((a, b) => a.localeCompare(b, 'en')), n = T.length, ix = Object.fromEntries(T.map((t, i) => [t, i])), pr = strength || prior(def.id);
  const played = games.map(g => [ix[g.h], ix[g.a], g.x, g.y]), done = new Set(played.map(g => g[0] * n + g[1])), when = new Map(), at = matcher(T);
  for (const d of dates) { const h = at(d.h), a = at(d.a); if (h >= 0 && a >= 0) when.set(h * n + a, [day(d.t), parseInt(String(d.r || '').replace(/\D+/g, '')) || 0]) }
  const pd = games.map((g, i) => { if (g.t) return day(g.t); const w = when.get(played[i][0] * n + played[i][1]); return w && (!upto || w[0] <= day(upto)) ? w[0] : -1 }), last = upto ? day(upto) : Math.max(0, ...pd); // days of the games played
  const rem = []; if (fixtures) for (const f of fixtures) rem.push([ix[f.h], ix[f.a], day(f.t), f.r, f.k ? minute(f.k, y0) : 0]);
  else for (let h = 0; h < n; h++) for (let a = 0; a < n; a++) if (h !== a && !done.has(h * n + a)) { const w = when.get(h * n + a); rem.push([h, a, w ? (w[0] <= last - 4 ? -1 : w[0]) : -1, w ? w[1] : 0, -1]) } // day -1: no date, or put off
  rem.sort((p, q) => (p[2] < 0 ? 999 : p[2]) - (q[2] < 0 ? 999 : q[2]) || p[0] - q[0]);
  const higher = def.above ? prior(def.above) : null, at0 = t => pr && pr.teams[t] ? pr.teams[t] : higher && higher.teams[t] ? [1.05, .9] : def.fresh || [.8, 1.15]; // unknown teams came down from the league above, or up from below
  const model = fitSoccer(played, n, { att: T.map(t => at0(t)[0]), def: T.map(t => at0(t)[1]) }, { k: 32, tau: .09, ...def.model });
  const eng = ['championship', 'league-one', 'league-two'].includes(def.id);
  return { id: def.id, y: y0, sport: 'soccer', teams: T.map(t => ({ n: t, s: short(t, eng), u: slug(t), ...(land[t] ? { c: land[t] } : {}) })), played, pd: pd.some(d => d >= 0) ? pd : undefined, rem, adj: T.map(t => adj[t] || 0), rules: def.rules, playoff: def.playoff || [], goals: def.goals, model, prior: T.map(t => at0(t).map(v => +v.toFixed(3))), dated: when.size > 0 || !!fixtures };
}
/* the days and hours that were found on the clubs' own pages. K: {'home|away': [day, moment or '']}. now: today as a number of days */
export const byDay = (p, q) => (p[2] < 0 ? 999 : p[2]) - (q[2] < 0 ? 999 : q[2]) || (p[4] > 0 && q[4] > 0 ? p[4] - q[4] : 0) || p[0] - q[0];
export function withDays(L, def, K = {}, now = 0) {
  if (L.sport !== 'soccer') return 0; let hit = 0; for (const r of L.rem) {
    if (r[4] === undefined) r[4] = def.phase ? 0 : -1; const q = K[`${L.teams[r[0]].u}|${L.teams[r[1]].u}`]; if (!q) continue; if (!q[0]) { r[2] = r[4] = -1; hit++; continue } // put off
    const d = dayOf(q[0] + 'T12:00Z', L.y); if (d < now - 3) continue; r[2] = d; r[4] = q[1] ? minute(Date.parse(q[1]), L.y) : -1; hit++; // an old day: the game was put off and the new day is not out
  }
  L.rem.sort(byDay); if (!L.dated && L.rem.length && L.rem.filter(r => r[2] >= 0).length >= L.rem.length * .9) L.dated = true; return hit;
}
/* the same league as it stood before a given day: used for the line "the season so far" */
export function before(def, L, d) {
  const keep = L.played.map((g, i) => i).filter(i => L.pd[i] >= 0 && L.pd[i] < d), rest = L.played.map((g, i) => i).filter(i => !(L.pd[i] >= 0 && L.pd[i] < d)), played = keep.map(i => L.played[i]), n = L.teams.length; let model;
  if (L.sport === 'soccer') model = fitSoccer(played.map(g => g.slice(0, 4)), n, { att: L.prior.map(p => p[0]), def: L.prior.map(p => p[1]) }, { k: 32, tau: .09, ...def.model });
  else { const o = SET[def.src.kind], m = fitMargin(played.map(g => [g[0], g[1], (g[2] - g[3]) * (g[4] ? .3 : 1), 0]), n, L.prior, o); model = { ...L.model, rate: m.rate, home: m.home } }
  return { ...L, played, rem: rest.map(i => [L.played[i][0], L.played[i][1], L.pd[i], 0]).concat(L.rem), model, dated: true };
}
/* European league phases: UEFA points say how strong a club was over five years; clubs from the five big countries are better than their points.
   The two numbers were fitted on 576 games of 2024-26. */
export function euroStrength(points, land) {
  const big = new Set(['ENG', 'ESP', 'GER', 'ITA', 'FRA']), T = Object.keys(points), f = t => .228 * Math.log(points[t] + 10) + (big.has(land[t]) ? .284 : 0), m = T.reduce((s, t) => s + f(t), 0) / T.length;
  return { teams: Object.fromEntries(T.map(t => [t, [+Math.exp(f(t) - m).toFixed(3), +Math.exp(m - f(t)).toFixed(3)]])) };
}

const SET = { nba: { k: 6, cap: 20, home: 2.5, w: .8, tau: 3.5 }, nhl: { k: 15, cap: 5, home: .25, w: .9, tau: .28, ot: .29 }, nfl: { k: 7, cap: 14, home: 2, w: .4, tau: 1.5, sf: 1.1 }, mbb: { k: 1, cap: 20, home: 3.2, w: 1, tau: 2, sf: 1.04 } };
const r3 = x => +x.toFixed(3);
export function shapePro(def, games) { // NBA, NHL, NFL
  const kind = def.src.kind, D = DIVISIONS[kind], codes = D.flat(2), ix = Object.fromEntries(codes.map((c, i) => [c, i])), full = {}, o = SET[kind], pr = prior(kind);
  for (const g of games) { if (g.hn) full[g.h] = g.hn; if (g.an) full[g.a] = g.an } if (kind === 'nfl') Object.assign(full, NFL_NAMES);
  const G = games.filter(g => ix[g.h] !== undefined && ix[g.a] !== undefined), pl = G.filter(g => g.x !== null), left = G.filter(g => g.x === null);
  const m = fitMargin(pl.map(g => [ix[g.h], ix[g.a], g.m, g.n]), codes.length, codes.map(c => (pr.teams[c] || 0) * o.w), o);
  const nick = f => { const w = f.split(' '); return /Trail Blazers|Golden Knights|Blue Jackets|Maple Leafs|Red Wings|Red Sox/.test(f) ? w.slice(-2).join(' ') : w[w.length - 1] };
  const row = kind === 'nhl' ? g => [ix[g.h], ix[g.a], g.x, g.y, g.o] : g => [ix[g.h], ix[g.a], g.x, g.y], dy = t => dayOf(t.length > 11 ? new Date(Date.parse(t) - 5 * 36e5).toISOString() : t, def.y), kick = g => g.open ? -1 : g.k ? minute(g.k, def.y) : 0;
  return { id: def.id, y: def.y, sport: def.sport, teams: codes.map(c => ({ n: full[c], s: short(nick(full[c])), u: slug(full[c]), a: c })), groups: D.map(c => c.flat().map(t => ix[t])), divs: D.map(c => c.map(d => d.map(t => ix[t]))), played: pl.map(row), pd: pl.map(g => dy(g.t)), rem: left.sort((p, q) => p.t < q.t ? -1 : 1).map(g => { return [ix[g.h], ix[g.a], dy(g.t), g.n ? 1 : 0, kick(g)] }), goals: def.goals, model: { rate: m.rate.map(r3), home: r3(m.home), sigma: r3(pr.sigma * (o.sf || 1)), tau: o.tau, ot: o.ot || 0 }, prior: codes.map(c => r3((pr.teams[c] || 0) * o.w)), dated: true };
}
/* all college leagues share one file of games, so the strength of schedule is seen across the whole country */
export function shapeCollege(defs, games, lastDay = `${defs[0].y + 1}-03-08`) {
  const y = defs[0].y;
  const o = SET.mbb, pr = prior('mbb'), conf = {}, name = {}; for (const g of games) { conf[g.h] = g.hc; conf[g.a] = g.ac; name[g.h] = [g.hn, g.hs, g.hb]; name[g.a] = [g.an, g.as, g.ab] }
  const ids = [...new Set(games.flatMap(g => [g.h, g.a]))], ix = Object.fromEntries(ids.map((t, i) => [t, i])), cm = {};
  for (const t of ids) if (pr.teams[t] !== undefined) (cm[conf[t]] = cm[conf[t]] || []).push(pr.teams[t]);
  const p0 = ids.map(t => pr.teams[t] !== undefined ? pr.teams[t] * o.w : cm[conf[t]] ? cm[conf[t]].reduce((a, b) => a + b) / cm[conf[t]].length * o.w : -18), pl = games.filter(g => g.x !== null);
  const m = fitMargin(pl.map(g => [ix[g.h], ix[g.a], g.m, g.n]), ids.length, p0, o);
  return defs.map(def => {
    const c = String(def.src.conf); let g = games.filter(q => q.hc === c && q.ac === c && q.ty !== 'TRNMNT' && !/tournament/i.test(q.note) && new Date(Date.parse(q.t) - 5 * 36e5).toISOString().slice(0, 10) <= lastDay);
    const count = () => { const k = {}; for (const q of g) { k[q.h] = (k[q.h] || 0) + 1; k[q.a] = (k[q.a] || 0) + 1 } return k };
    let k = count(); const usual = Object.values(k).sort((a, b) => a - b)[Object.keys(k).length >> 1]; g = g.filter(q => !(q.n && q.x !== null && k[q.h] > usual && k[q.a] > usual)); // extra games on a neutral court do not count for the league
    const T = [...new Set(g.flatMap(q => [q.h, q.a]))].sort((a, b) => name[a][0].localeCompare(name[b][0], 'en')), jx = Object.fromEntries(T.map((t, i) => [t, i]));
    return { id: def.id, y, sport: 'college', teams: T.map(t => ({ n: name[t][0], s: short(name[t][0]), u: slug(name[t][0]), a: name[t][2] })), played: g.filter(q => q.x !== null).map(q => [jx[q.h], jx[q.a], q.x, q.y]), pd: g.filter(q => q.x !== null).map(q => dayOf(new Date(Date.parse(q.t) - 5 * 36e5).toISOString(), y)), rem: g.filter(q => q.x === null).sort((p, q) => p.t < q.t ? -1 : 1).map(q => [jx[q.h], jx[q.a], dayOf(new Date(Date.parse(q.t) - 5 * 36e5).toISOString(), y), q.n ? 1 : 0, q.k ? minute(q.k, y) : 0]), goals: def.goals, model: { rate: T.map(t => r3(m.rate[ix[t]])), home: r3(m.home), sigma: r3(pr.sigma * o.sf), tau: o.tau }, dated: true };
  });
}
export const POS4 = ['GK', 'DF', 'MF', 'FW'];
