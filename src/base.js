/* Small pieces every page uses. T holds the sentences of the page's language. */
export let T = null; export const setWords = x => { T = x };
export const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');
let year = 2026; export const setYear = y => { year = y }; // the season on the site
export const dateOf = (d, y = year) => new Date(Date.UTC(y, 7, 1 + d));
export const usa = s => s !== 'soccer';
export const day = (d, us, y) => d < 0 ? T.noDate : T.day(dateOf(d, y), us);
export const longDay = (iso, us) => T.date(new Date(iso + 'T12:00Z'), us);
/* The day and the hour of a game. r[4] = the start in minutes after 1 August (UTC), 0 = only the day is fixed, -1 = the league has not fixed the day yet: then we say "around".
   The ready-made pages write the hour in the time of the league. In the browser myTime() turns it into the time of the visitor. */
let mine = false; export const useMyTime = () => { mine = true };
export const isMine = () => mine;
export const myTime = (x, us, head) => { if (Date.now() - x > 9e6) return T.watch.late; const d = new Date(Date.UTC(x.getFullYear(), x.getMonth(), x.getDate())), h = x.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }), t = T.day(d, us); return head === t ? h : `${t}, ${h}` };
export function when(L, r, grouped) { // grouped: the day already stands above the game
  if (r[2] < 0) return T.noDate; const us = usa(L.sport), d = day(r[2], us, L.y); if (r[4] === -1) return grouped ? '' : T.about(d); if (!r[4]) return grouped ? '' : d;
  const x = new Date(Date.UTC(L.y, 7, 1) + r[4] * 6e4), h = mine ? myTime(x, us, grouped ? d : '') : `${grouped ? '' : d + ', '}${x.toLocaleTimeString(us ? 'en-US' : 'en-GB', { hour: 'numeric', minute: '2-digit', timeZone: L.tz, timeZoneName: 'short' })}`;
  return `<time datetime="${x.toISOString().slice(0, 16)}Z"${us ? ' data-us' : ''}${grouped ? ` data-head="${esc(d)}"` : ''}>${h}</time>`;
}
export const skin = s => s === 'nba' || s === 'college' ? 'basketball' : s;
export const of100 = p => p <= 0 ? '0' : p >= 1000 ? '100' : p < 5 ? T.under : p > 994 ? T.over : String(Math.round(p / 10));
export const tight = p => p <= 0 ? '0' : p >= 1000 ? '100' : p < 5 ? '<1' : p > 994 ? '>99' : String(Math.round(p / 10));
export const said = p => T.of(of100(p));
export const cap = s => s ? s[0].toUpperCase() + s.slice(1) : s;

/* names: a club can be called something else in another language */
export const nameIn = n => (T.names && T.names[n]) || n;
const shortIn = t => (T.shorts && T.shorts[t.n]) || (T.names && T.names[t.n]) || t.s;
export const full = (D, t) => nameIn(D.L.teams[t].n);
export const brief = (D, t) => shortIn(D.L.teams[t]);
export function words(D, t) { // the forms of a team's name
  const x = D.L.teams[t], s = D.L.sport, pro = s === 'nba' || s === 'nfl' || s === 'hockey', col = s === 'college', n = nameIn(x.n), sh = shortIn(x);
  return { full: (pro ? 'the ' : '') + n, name: (pro ? 'the ' : '') + (pro || T.goal ? sh : n), Name: (pro ? 'The ' : '') + (pro ? sh : n), label: pro ? sh : n, do: col ? 'does' : 'do', Do: col ? 'Does' : 'Do', need: col ? 'needs' : 'need', have: col ? 'has' : 'have', get: col ? 'gets' : 'get', are: col ? 'is' : 'are', They: col ? 'It' : 'They', they: col ? 'it' : 'they', their: col ? 'its' : 'their', them: col ? 'it' : 'them' };
}
/* goals: English lives in leagues.mjs, the others in their word file */
export const verb = (d, g) => { const G = d.goals[g]; return T.goal ? (T.goal[d.id + '/' + G.id] || T.goal[G.id])[0] : G.verb };
export const bare = (d, g) => { const G = d.goals[g]; if (!T.goal) return G.verb; const x = T.goal[d.id + '/' + G.id] || T.goal[G.id]; return x[2] || x[0] };
export const brand = (d, g) => { const G = d.goals[g]; return T.goal ? (T.goal[d.id + '/' + G.id] || T.goal[G.id])[1] : G.short };
export const why = (d, g) => { const G = d.goals[g]; return T.why ? T.why[d.id + '/' + G.id] || '' : G.why };
export const leagueName = d => (T.leagues && T.leagues[d.id]) || d.name;
export const inThe = d => T.inLeague ? T.inLeague(leagueName(d), d) : (['la-liga', 'serie-a', 'serie-b', 'ligue-1', 'botola', 'league-one', 'league-two'].includes(d.id) ? '' : 'the ') + (d.long || d.name).replace(/, 3 March 2026/, '');
export const more = (u, n) => u === 'point' ? T.morePoints(n) : T.moreWins(n);

export const dots = (k, n = 10) => `<span class="ds" aria-hidden="true">${Array.from({ length: n }, (_, i) => `<i${i < k ? ' class="on"' : ''}></i>`).join('')}</span>`;
export const board = p => { const k = Math.round(p / 10); return `<div class="board" role="img" aria-label="${said(p)}">${Array.from({ length: 100 }, (_, i) => `<i${i < k ? ' class="on"' : ''}></i>`).join('')}</div>` };
export const enough = (a, level) => { for (let m = 0; m < a.length; m++) if (a[m] >= level) return m; return -1 };
export const partOf = (D, t) => D.L.groups ? D.L.groups.findIndex(g => g.includes(t)) : 0;
export const partTeams = (D, part) => D.L.groups ? D.L.groups[part] : D.L.teams.map((x, i) => i);
export const tabs = (label, items, on, attr) => `<div class="tabs" role="group" aria-label="${label}">${items.map(([k, n]) => `<button type="button" data-${attr}="${k}" aria-pressed="${k === on}">${esc(n)}</button>`).join('')}</div>`;
export const link = (href, html, cls = '') => href ? `<a${cls ? ` class="${cls}"` : ''} href="${href}">${html}</a>` : `<span>${html}</span>`;

/* the goal a page opens with: the one that is still the most open */
export const openGoal = (D, t) => { let b = 0, best = -1; D.L.goals.forEach((g, i) => { const p = (D.C0 || D.C).goal[i][t], v = p * (1000 - p) + (p > 0 ? 1 : 0) * (10 - i); if (v > best) { best = v; b = i } }); return b };
export const openLeagueGoal = D => { let b = 0, best = -1; D.L.goals.forEach((g, i) => { const v = (D.C0 || D.C).goal[i].reduce((s, p) => s + p * (1000 - p), 0); if (v > best) { best = v; b = i } }); return b };
