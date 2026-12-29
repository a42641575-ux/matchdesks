/* Turns the downloaded files into plain lists of games. x = null means the game is still to come. */
import { moment } from './time.mjs';
export function csvRows(s) {
  s = s.replace(/^\ufeff/, ''); const rows = []; let f = [], v = '', q = false;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (q) { if (c === '"') { if (s[i + 1] === '"') { v += '"'; i++ } else q = false } else v += c }
    else if (c === '"') q = true; else if (c === ',') { f.push(v); v = '' }
    else if (c === '\n' || c === '\r') { if (c === '\r' && s[i + 1] === '\n') i++; f.push(v); v = ''; if (f.length > 1) rows.push(f); f = [] } else v += c;
  }
  if (v || f.length) { f.push(v); if (f.length > 1) rows.push(f) }
  const h = rows.shift() || []; return rows.map(r => Object.fromEntries(h.map((k, i) => [k, r[i] === undefined ? '' : r[i]])));
}
const yes = v => /^true$/i.test(v), once = k => { const s = new Set(); return x => !s.has(x[k]) && s.add(x[k]) };

const known = r => r.time_valid === undefined || yes(r.time_valid) ? Date.parse(r.date) || 0 : 0; // the start, once the time is fixed
/* k = the start as a moment, 0 = the time is not fixed, open = not even the day is fixed */
export const nbaGames = t => csvRows(t).filter(once('id')).filter(r => r.season_type === '2' && r.type_abbreviation === 'STD' && !/championship/i.test(r.notes_headline))
  .map(r => ({ h: r.home_abbreviation, a: r.away_abbreviation, hn: r.home_location + ' ' + r.home_name, an: r.away_location + ' ' + r.away_name, x: yes(r.status_type_completed) && (+r.home_score || +r.away_score) ? +r.home_score : null, y: +r.away_score, m: r.home_score - r.away_score, n: yes(r.neutral_site), t: r.date, k: known(r), o: 0 }));

export function nhlGames(t, periods) { // the period file says which games went past sixty minutes
  const ot = {}; for (const r of csvRows(periods)) if (r.period_type !== 'REG') ot[r.game_id] = Math.max(ot[r.game_id] || 0, r.period_type === 'SO' ? 2 : 1);
  const known = new Set(csvRows(periods).map(r => r.game_id)), fix = c => c === 'ARI' ? 'UTA' : c;
  return csvRows(t).filter(once('game_id')).filter(r => r.game_type === 'R').map(r => {
    const over = /OFF|FINAL/.test(r.game_state) && r.home_score !== '' && known.has(r.game_id), o = ot[r.game_id] || 0, d = r.home_score - r.away_score;
    return { h: fix(r.home_team_abbr), a: fix(r.away_team_abbr), hn: r.home_team_name, an: r.away_team_name, x: over ? +r.home_score : null, y: +r.away_score, m: o ? d * .3 : d, n: false, t: r.game_time || r.game_date, k: r.game_time ? Date.parse(r.game_time) || 0 : 0, o };
  });
}
export function nflGames(t, season) {
  const old = { OAK: 'LV', SD: 'LAC', STL: 'LA' }, G = csvRows(t).filter(r => r.season === String(season) && r.game_type === 'REG').map(r => ({ h: old[r.home_team] || r.home_team, a: old[r.away_team] || r.away_team, x: r.home_score === '' || r.home_score === 'NA' ? null : +r.home_score, y: +r.away_score, m: r.home_score - r.away_score, n: r.location === 'Neutral', t: r.gameday + 'T' + (r.gametime || '18:00') + ':00-05:00', k: r.gametime ? moment(r.gameday, r.gametime.padStart(5, '0'), 'America/New_York') : 0, o: 0, w: +r.week }));
  const same = {}; for (const g of G) if (g.x === null) (same[g.w + g.t] = same[g.w + g.t] || []).push(g); for (const l of Object.values(same)) if (l.length > 12) for (const g of l) g.open = true; // a whole week at the same hour: the league has not chosen the days yet (last weekend)
  return G;
}

export const mbbGames = t => csvRows(t).filter(once('id')).map(r => ({ h: r.home_id, a: r.away_id, hn: r.home_location, an: r.away_location, hs: r.home_short_display_name || r.home_location, as: r.away_short_display_name || r.away_location, hb: r.home_abbreviation + ' ' + r.home_name, ab: r.away_abbreviation + ' ' + r.away_name, hc: r.home_conference_id, ac: r.away_conference_id, x: yes(r.status_type_completed) && +r.home_score + +r.away_score > 0 ? +r.home_score : null, y: +r.away_score, m: r.home_score - r.away_score, n: yes(r.neutral_site), t: r.date, k: known(r), o: 0, ty: r.type_abbreviation, note: r.notes_headline || '' }));
