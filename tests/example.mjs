/* The example week: SEC basketball on the morning of 3 March 2026. node tests/example.mjs <mbb_schedule_2026.csv> <mbb_schedule_2025.csv> */
import fs from 'node:fs'; import { EXAMPLE, YEAR } from '../leagues.mjs'; import { mbbGames } from '../scripts/sources.mjs'; import { shapeCollege } from '../scripts/shape.mjs';
const g = mbbGames(fs.readFileSync(process.argv[2], 'utf8')).filter(q => q.t.slice(0, 10) < '2026-03-10'), cut = '2026-03-03T10:00Z';
for (const q of g) if (q.t > cut) { q.x = null } const L = shapeCollege([EXAMPLE], g, '2026-03-08')[0]; L.y = 2025; L.last = '2026-03-02'; L.rem.forEach(r => r[2] += Math.round((Date.UTC(YEAR, 7, 1) - Date.UTC(2025, 7, 1)) / 864e5));
fs.writeFileSync('data/leagues/sec-2026.json', JSON.stringify(L)); console.log(L.teams.length, L.played.length, L.rem.length, L.rem.map(r => L.teams[r[0]].a.split(' ')[0] + '-' + L.teams[r[1]].a.split(' ')[0]).join(' '));
