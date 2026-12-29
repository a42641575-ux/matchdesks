/* The rounds of a league from the Spanish Wikipedia: one page for the whole season, with the day, the hour and the result of every game, and it is looked after every day.
   We read it on every run, for two things: the exact kick-off of the coming games, and a second look at the results.
   The page has to prove itself first: all its clubs have to be our clubs, nobody plays twice in a round, and its results have to be our results. */
import { rounds } from './wiki.mjs'; import { matcher, key } from './shape.mjs'; import { moment } from './time.mjs';

const WORD = { colonia: 'Köln', hamburgo: 'Hamburg', friburgo: 'Freiburg', augsburgo: 'Augsburg', francfort: 'Frankfurt', maguncia: 'Mainz', brema: 'Bremen', nuremberg: 'Nürnberg', roterdam: 'Rotterdam', haya: 'Haag', estrasburgo: 'Strasbourg', marsella: 'Marseille', niza: 'Nice', burdeos: 'Bordeaux', bolonia: 'Bologna', napoles: 'Napoli', genova: 'Genoa', turin: 'Torino', venecia: 'Venezia', oporto: 'Porto' };
const WHOLE = { 'sporting lisboa': 'Sporting CP', 'sporting braga': 'Braga' }, low = s => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
export function spanish(n) { // 'R. C. D. Espanyol' -> 'RCD Espanyol', 'Colonia' -> 'Köln'
  const out = []; let one = false; for (const w of n.replace(/["“”«»]/g, '').split(/\s+/)) { const single = /^[A-ZÁÉÍÓÚÑ]\.?$/.test(w); if (single && one) out[out.length - 1] += w[0]; else out.push(single ? w[0] : WORD[low(w)] || w); one = single }
  const s = out.join(' '); return WHOLE[low(s).replace(/ de /g, ' ')] || s;
}
const pairs = s => { const o = []; for (let i = 0; i < s.length - 1; i++) o.push(s.slice(i, i + 2)); return o }, like = (p, q) => { const a = pairs(p), b = pairs(q); let n = 0; for (const x of a) { const i = b.indexOf(x); if (i >= 0) { n++; b.splice(i, 1) } } return 2 * n / Math.max(1, pairs(p).length + pairs(q).length) };
export function pair(count, T) { // {name on the page: number of games} -> which of our clubs it is
  const at = matcher(T), who = {}, names = Object.keys(count).sort((p, q) => count[q] - count[p]); for (const n of names) { const i = at(spanish(n)); if (i >= 0) who[n] = i }
  const free = () => T.map((t, i) => i).filter(i => !Object.values(who).includes(i)), lost = () => names.filter(n => who[n] === undefined && count[n] > 2);
  const C = lost().flatMap(n => free().map(i => [like(key(spanish(n)), key(T[i])), n, i])).sort((p, q) => q[0] - p[0]); for (const [v, n, i] of C) if (v >= .5 && who[n] === undefined && !Object.values(who).includes(i)) who[n] = i; // nearly the same letters
  if (lost().length === 1 && free().length === 1) who[lost()[0]] = free()[0]; return { who, lost: lost(), free: free().map(i => T[i]) };
}
export function checkRounds(def, text, games, T) { // games: the results we have, T: our clubs. {at: {'home|away': {day, ms, x, y, off}}, note}
  const G = rounds(text); if (G.length < T.length / 2) return { note: 'no rounds on the Spanish page' }; const count = {}; for (const g of G) for (const n of [g.h.name, g.a.name]) count[n] = (count[n] || 0) + 1;
  const { who, lost, free } = pair(count, T); if (lost.length || free.length) return { note: `the Spanish page has other clubs (${lost.slice(0, 4).join(', ')} / ${free.slice(0, 4).join(', ')})` };
  const at = new Map(), two = new Set(), seen = new Set(); let twice = 0; for (const g of G) {
    const h = who[g.h.name], a = who[g.a.name]; if (h === undefined || a === undefined || h === a) continue; for (const t of [h, a]) { const k = g.r + '|' + t; if (seen.has(k)) twice++; seen.add(k) } const k = T[h] + '|' + T[a]; if (at.has(k)) { two.add(k); continue }
    const y = g.year || def.y + (def.country === 'Brazil' || g.mon < 7 ? 1 : 0), d = g.mon ? new Date(Date.UTC(y, g.mon - 1, g.day)) : null, day = d && d.getUTCMonth() === g.mon - 1 && g.day ? d.toISOString().slice(0, 10) : ''; at.set(k, { h: T[h], a: T[a], day: g.off ? '' : day, ms: day && g.hour && !g.off ? moment(day, g.hour, def.tz) : 0, x: g.x, y: g.y, off: g.off });
  }
  for (const k of two) at.delete(k); if (twice > 4) return { note: `the Spanish page has clubs twice in a round (${twice})` };
  const have = new Map(games.map(g => [g.h + '|' + g.a, g])), other = []; let same = 0; for (const [k, e] of at) { const q = have.get(k); if (!q || e.x === null) continue; if (q.x === e.x && q.y === e.y) same++; else other.push(`${k} ${q.x}-${q.y}, there ${e.x}-${e.y}`) }
  if (other.length > Math.max(2, same * .04)) return { note: `the Spanish page has too many other results (${same} the same, ${other.length} not: ${other.slice(0, 3).join('; ')})` };
  return { at, note: `Spanish page: ${same} results the same${other.length ? `, not the same: ${other.join('; ')}` : ''}, ${[...at.values()].filter(e => e.ms && e.x === null).length} coming games with the hour` };
}
/* Puts the two sources together. A result is final 110 minutes after the kick-off, not before. When two pages have two results, the game waits, unless ours adds up with a table (sure) or comes from the results file (it has a day). */
const OVER = 110 * 6e4;
export function mergeRounds(games, at, { sure = false, now = Date.now() } = {}) {
  const out = [], have = new Set(), wait = []; let more = 0; for (const g of games) {
    const k = g.h + '|' + g.a, e = at.get(k); have.add(k); if (!e || g.t) { out.push(g); continue }
    if (e.ms && now < e.ms + OVER) { wait.push(`${k} is not over yet`); continue } if (e.x !== null && (e.x !== g.x || e.y !== g.y) && !sure) { wait.push(`${k} ${g.x}-${g.y} or ${e.x}-${e.y}`); continue } out.push(e.day ? { ...g, t: e.day } : g);
  }
  for (const [k, e] of at) if (!have.has(k) && e.x !== null && e.ms && now >= e.ms + OVER) { out.push({ h: e.h, a: e.a, x: e.x, y: e.y, t: e.day }); more++ }
  return { games: out, more, wait };
}
