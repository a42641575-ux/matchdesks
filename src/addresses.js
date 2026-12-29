/* Every address on the site. M says which pages exist: {home: {en: 1}, league: {en: [...]}, team: {en: {id: 1 or [slugs]}}, predictor: {en: [...]}, bracket, points: {en: {id: [goals]}}, rules, single: [...]}
   A page that does not exist (or is not open yet) gives an empty address, and the views leave the link out. */
export function addresses(M, T, { preview = false, site = '' } = {}) {
  const L = T.code, slug = id => (T.slug && T.slug[id]) || id, W = T.word, at = (...p) => preview ? '#' + (L === 'en' ? '' : L + '--') + (p.filter(Boolean).join('--') || 'home') : (T.path || '') + '/' + p.filter(Boolean).map(x => x + '/').join('');
  const has = (k, id) => M[k] && M[k][L] && M[k][L].includes(id), word = (k, x) => preview ? k + (x ? '.' + x : '') : k === 'points' ? W.points[x] : W[k];
  const url = (a, b) => { if (!a) return at(); if (b) { const x = M.team[L] && M.team[L][a]; return x === 1 || (x && x.includes(b)) ? at(preview ? a : slug(a), b) : '' } if (M.single.includes(a)) return L === 'en' ? at(a) : ''; return has('league', a) ? at(preview ? a : slug(a)) : '' };
  const go = (k, id, x) => { if (!id) return M.single.includes(k) && L === 'en' ? at(k) : ''; if (k === 'points') return M.points[L] && M.points[L][id] && M.points[L][id].includes(x) ? at(preview ? id : slug(id), word(k, x)) : ''; return has(k, id) ? at(preview ? id : slug(id), word(k)) : '' };
  return { url, go, jump: (a, b) => { const u = url(a, b); return u && (preview ? u + '--squad' : u + '#squad') }, way: (id, u, goal) => { const p = go('predictor', id); return p && (preview ? `${p}--way.${u}.${goal}` : `${p}#way=${u}.${goal}`) }, share: !preview, howto: preview ? '#how-it-works' : '/how-it-works/',
    ics: preview ? null : (id, u) => `webcal://matchdesks.com/calendar/${id}/${u}.ics`, box: (id, u) => `<iframe src="${site}/box/${id}/${u}/" width="320" height="250" style="border:0" title="Matchdesks" loading="lazy"></iframe>` };
}
