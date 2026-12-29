/* Two small jobs around going online. Both do nothing until matchdesks.com shows this site.
   start: the first time the domain shows this site, that day becomes day 0 of the plan (data/live.json). From then on the pages of plan.mjs open by themselves.
   tell:  waits until the new pages are online, then tells the search engines that listen (Bing, Yandex, Naver, Seznam) which pages changed. Google reads the sitemap. */
import fs from 'node:fs'; import { versionOf } from '../plan.mjs';
const SITE = 'https://matchdesks.com', f = 'data/live.json', read = p => { try { return JSON.parse(fs.readFileSync(p, 'utf8')) } catch { return null } }, sleep = s => new Promise(r => setTimeout(r, s * 1000));
const online = async () => { try { const r = await fetch(SITE + '/version.txt?' + Date.now(), { signal: AbortSignal.timeout(15000) }), t = r.ok ? (await r.text()).trim() : ''; return (t.match(/^matchdesks ([0-9a-f]{12})$/) || [])[1] || '' } catch { return '' } };
const what = process.argv[2], pages = read('data/pages.json') || {}, day = read(f);
if (what === 'start') {
  if (day) console.log('online since ' + day.day); else if (await online()) { fs.writeFileSync(f, JSON.stringify({ day: new Date().toISOString().slice(0, 10) })); console.log('matchdesks.com shows this site: today is day 0') } else console.log('matchdesks.com does not show this site yet');
} else if (what === 'tell') {
  if (!day) { console.log('not online yet, nobody to tell'); process.exit() }
  const want = versionOf(pages); for (let i = 0; i < 40 && await online() !== want; i++) await sleep(20); // the build at Cloudflare takes a few minutes
  if (await online() !== want) { console.log('the new pages are not online after 13 minutes, nothing told'); process.exit() }
  const key = fs.readdirSync('public').map(x => (x.match(/^([0-9a-f]{32})\.txt$/) || [])[1]).find(Boolean), last = Object.values(pages).reduce((m, p) => p[1] > m ? p[1] : m, ''), list = Object.keys(pages).filter(u => pages[u][1] === last).map(u => SITE + u);
  for (let i = 0; i < list.length; i += 5000) { try { const r = await fetch('https://api.indexnow.org/indexnow', { method: 'POST', headers: { 'content-type': 'application/json; charset=utf-8' }, body: JSON.stringify({ host: 'matchdesks.com', key, keyLocation: `${SITE}/${key}.txt`, urlList: list.slice(i, i + 5000) }), signal: AbortSignal.timeout(30000) }); console.log(`${list.length} changed pages told, answer ${r.status}`) } catch (e) { console.log('nobody answered: ' + e.message) } }
} else console.log('node scripts/live.mjs start | tell');
