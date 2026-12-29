/* The last matchday of a soccer season, when every team has one game left. What does a win, a draw or a defeat make sure of, whatever the others do?
   Every other game can only end in three ways and no team plays twice, so the worst and the best case can be added up game by game. */
export const isLast = (L, now) => L.sport === 'soccer' && L.rem.length > 0 && now.every(x => x.left <= 1);
export function lastDay(L, now, t, k) { // [win, draw, defeat]: 'sure', 'level', 'open' or 'out'. Nothing when the team has already finished.
  const me = L.rem.findIndex(r => r[0] === t || r[1] === t); if (me < 0) return null; const home = L.rem[me][0] === t, foe = L.rem[me][home ? 1 : 0], P = now.map(x => x.pts);
  return [3, 1, 0].map(mine => {
    const my = P[t] + mine, fp = P[foe] + (mine === 3 ? 0 : mine === 1 ? 1 : 3), count = (list) => { let over = 0, level = 0; for (const p of list) { if (p > my) over++; else if (p === my) level++ } return [over, level] };
    let worst = 0, worstLevel = 0, best = 0; const add = opts => { worst += Math.max(...opts.map(o => o[0])); worstLevel += Math.max(...opts.map(o => o[0] + o[1])); best += Math.min(...opts.map(o => o[0])) };
    add([count([fp])]); const busy = new Set([t, foe]);
    L.rem.forEach((r, i) => { if (i === me) return; busy.add(r[0]); busy.add(r[1]); add([[3, 0], [1, 1], [0, 3]].map(([x, y]) => count([P[r[0]] + x, P[r[1]] + y]))) });
    P.forEach((p, i) => { if (!busy.has(i)) add([count([p])]) });
    return best + 1 > k ? 'out' : worstLevel + 1 <= k ? 'sure' : worst + 1 <= k ? 'level' : 'open';
  });
}
