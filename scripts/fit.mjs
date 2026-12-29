/* How strong is every team? Two small models, both checked on past seasons (see replay.mjs).
   Soccer: goals for and against, pulled towards last season and the league average.
   Win or lose sports: points margin per game, pulled towards last season. */

/* games: [home, away, goals home, goals away, weight]. prior: {att:[], def:[]} as multipliers around 1. */
export function fitSoccer(games, n, prior, { k = 12, lift = 0, tau = .12, homeK = 250 } = {}) {
  let sh = 0, sa = 0, sw = 0; for (const [, , x, y, w = 1] of games) { sh += x * w; sa += y * w; sw += w }
  // goals in a game, steadied with 60 ordinary games; the edge of playing at home moves slowly, so it is steadied with more
  const all = (sh + sa + 60 * 2.7) / (sw + 60), edge = (sh + homeK * 1.5) / (sa + homeK * 1.2), ma = all / (1 + edge), mh = all - ma;
  const att = prior.att.slice(), def = prior.def.slice();
  for (let it = 0; it < 60; it++) {
    const gf = new Float64Array(n), ef = new Float64Array(n), gc = new Float64Array(n), ec = new Float64Array(n);
    for (const [h, a, x, y, w = 1] of games) {
      gf[h] += w * x; ef[h] += w * mh * def[a]; gc[a] += w * x; ec[a] += w * mh * att[h];
      gf[a] += w * y; ef[a] += w * ma * def[h]; gc[h] += w * y; ec[h] += w * ma * att[a];
    }
    let d = 0;
    for (let i = 0; i < n; i++) {
      const A = (gf[i] + k * prior.att[i]) / (ef[i] + k), D = (gc[i] + k * prior.def[i]) / (ec[i] + k);
      d += Math.abs(A - att[i]) + Math.abs(D - def[i]); att[i] = (att[i] + A) / 2; def[i] = (def[i] + D) / 2;
    }
    if (d < 1e-6) break;
  }
  const r4 = x => +x.toFixed(4);
  return { mu: r4(Math.log(ma)), home: r4(Math.log(mh / ma)), att: att.map(x => r4(Math.log(x))), def: def.map(x => r4(Math.log(x))), tau, draw: lift };
}

/* games: [home, away, margin, neutral, weight]. prior: ratings in points. */
export function fitMargin(games, n, prior, { k = 6, cap = 99, home = 3, fixHome = false } = {}) {
  const r = Float64Array.from(prior), by = Array.from({ length: n }, () => []); let H = home;
  const c = m => m > cap ? cap + (m - cap) * .3 : m < -cap ? -cap + (m + cap) * .3 : m;
  for (const g of games) { const m = c(g[2]), w = g[4] === undefined ? 1 : g[4]; by[g[0]].push([g[1], m, 1, g[3] ? 0 : 1, w]); by[g[1]].push([g[0], -m, -1, g[3] ? 0 : 1, w]) }
  for (let it = 0; it < 80; it++) {
    let d = 0;
    for (let i = 0; i < n; i++) { let s = k * prior[i], w = k; for (const [o, m, sg, hm, wt] of by[i]) { s += wt * (m - sg * hm * H + r[o]); w += wt } const v = s / w; d += Math.abs(v - r[i]); r[i] = v }
    if (!fixHome) { let s = 200 * home, w = 200; for (const g of games) if (!g[3]) { s += c(g[2]) - r[g[0]] + r[g[1]]; w++ } H = s / w }
    if (d < 1e-5) break;
  }
  return { rate: Array.from(r, x => +x.toFixed(3)), home: +H.toFixed(3) };
}
export const spread = (games, m) => { let s = 0, k = 0; for (const [h, a, x, neutral] of games) { const e = x - (m.rate[h] - m.rate[a] + (neutral ? 0 : m.home)); s += e * e; k++ } return Math.sqrt(s / k) };
