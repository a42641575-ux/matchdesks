import crypto from 'node:crypto';
/* The year, built in one week and opened step by step.
   A brand-new site with a thousand pages looks strange to Google, so the best pages come first and the others follow by themselves.
   day = days after the first day online (data/live.json). Change a number here to open something earlier. */
const BIG = ['premier-league', 'championship', 'champions-league', 'la-liga', 'serie-a', 'bundesliga', 'ligue-1', 'botola', 'nfl', 'nba', 'nhl', 'big-ten', 'sec', 'acc', 'big-12', 'big-east'];
export const WAVES = [
  { day: 0, name: 'The big leagues in English', has: (k, l, id) => l === 'en' && (['single', 'box'].includes(k) ? !['escapes', 'collapses', 'week'].includes(id) : ['league', 'team', 'predictor'].includes(k) ? BIG.includes(id) : k === 'bracket' && ['nfl', 'nba', 'nhl'].includes(id)) },
  { day: 7, name: 'How many points, the rules, the brackets, the smaller leagues', has: (k, l, id) => l === 'en' && !['escapes', 'collapses'].includes(id) },
  { day: 14, name: 'Spanish and Portuguese', has: (k, l) => ['es', 'pt'].includes(l) },
  { day: 21, name: 'German, French, Italian and the old seasons', has: () => true },
];
/* The address for visitors who find a mistake. Empty = nothing is shown. Example: 'hello@matchdesks.com' */
export const CONTACT = '';
/* A short name for what is online, so the daily job can see when the new pages have arrived. */
export const versionOf = pages => crypto.createHash('sha1').update(Object.keys(pages).sort().map(u => u + pages[u][0]).join('\n')).digest('hex').slice(0, 12);
/* The moments of the year. Pages with a date in the future are already built, the others come later. */
export const YEAR_PLAN = [
  ['2027-01-09', 'NFL, last weekend: who needs what', 'nfl'], ['2027-01-19', 'Champions League, last two matchdays (19/20 and 27 January)', 'champions-league'], ['2027-01-27', 'Brasileirão starts', 'brasileirao'], ['2027-02-01', 'Transfer window closes', 'transfers'],
  ['2027-02-05', 'Six Nations rugby', ''], ['2027-03-07', 'College basketball: last week, then the league tournaments', 'sec'], ['2027-03-26', 'Euro 2028 qualifying starts', ''], ['2027-03-27', 'IPL cricket starts', ''], ['2027-04-11', 'NBA and NHL: last days of the season', 'nba'], ['2027-05-01', 'Championship: last matchday and play-offs', 'championship'], ['2027-05-23', 'Soccer in Europe: titles, places in Europe, relegation', 'premier-league'],
  ['2027-06-19', 'Africa Cup of Nations', ''], ['2027-06-24', 'Women’s World Cup', ''], ['2027-08-14', 'New soccer season', 'premier-league'], ['2027-09-09', 'NFL starts, baseball goes into its last month', 'nfl'], ['2027-11-07', 'Brasileirão: the last month', 'brasileirao'], ['2027-12-23', 'Asian Cup', ''],
];
