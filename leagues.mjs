/* Every league on the site: where the results come from, the tie rules and the goals people ask about.
   k = the place a team has to reach. verb goes into "What do Arsenal need to …".

   The season: nothing has to be changed by hand. From the day in TURN (month-day) on, the update looks for the next season of a league.
   Until that season has its teams and games, the last table stays on the site. */
export const TODAY = process.env.TODAY || new Date().toISOString().slice(0, 10);
const TURN = { soccer: '07-10', phase: '08-28', brasileirao: '12-27', nfl: '05-20', nba: '08-20', hockey: '07-20', college: '10-10' };
export const yearAt = (turn, day = TODAY) => +day.slice(0, 4) - (day.slice(5) < turn ? 1 : 0); // the year in which the season starts
export const YEAR = yearAt(TURN.soccer);
const two = n => String(n).slice(2), seasonOf = y => ({ file: two(y) + two(y + 1), dash: `${y}-${two(y + 1)}`, wiki: `${y}–${two(y + 1)}`, fr: `${y}-${y + 1}`, end: y + 1 });
const top = (k, id, verb, short, why) => ({ id, k, verb, short, why });
const title = (why = '') => top(1, 'title', 'win the league', 'Champions', why);

const FD = (key, of) => ({ kind: 'csv', key, cal: of });
const WIKI = (page, cal, host) => ({ kind: 'wiki', page, cal, host });
const UEFA = page => ({ kind: 'uefa', page });
const up = (k, places) => top(k, 'up', 'win automatic promotion', 'Promoted', places);

/* all leagues as they are in the season that starts in the year YEAR. Brazil plays from January to December, so its season is the next calendar year */
function season(YEAR) {
  const y1 = YEAR + 1, BRAZIL = y1, SEASON = seasonOf(YEAR), soccer = (id, name, country, goals, o) => ({ id, name, sport: 'soccer', country, season: SEASON.dash, unit: 'point', langs: ['en'], goals, ...o });
  const list = [
  soccer('premier-league', 'Premier League', 'England', [title(), top(4, 'top4', 'finish in the top four', 'Top four', 'The top four play in the Champions League.'), top(17, 'stay', 'stay up', 'Safe', 'The bottom three go down.')],
    { src: FD('premier-league', 'en.1'), rules: ['gd', 'gf', 'hp'], table: `${SEASON.wiki} Premier League`, window: [`${y1}-01-01`, `${y1}-02-01`], moves: 'English' }),
  soccer('la-liga', 'La Liga', 'Spain', [title(), top(4, 'top4', 'finish in the top four', 'Top four', 'The top four play in the Champions League.'), top(17, 'stay', 'stay up', 'Safe', 'The bottom three go down.')],
    { langs: ['en', 'es'], src: FD('la-liga', 'es.1'), rules: ['hp', 'hd', 'gd', 'gf'], table: `Template:${SEASON.wiki} La Liga table`, window: [`${y1}-01-02`, `${y1}-02-01`], moves: 'Spanish' }),
  soccer('serie-a', 'Serie A', 'Italy', [title('If two teams finish level at the top, they play one more game.'), top(4, 'top4', 'finish in the top four', 'Top four', 'The top four play in the Champions League.'), top(17, 'stay', 'stay up', 'Safe', 'The bottom three go down. A tie for the last safe place is settled by two more games.')],
    { langs: ['en', 'it'], src: FD('serie-a', 'it.1'), rules: ['hp', 'hd', 'gd', 'gf'], playoff: [1, 17], table: `${SEASON.wiki} Serie A`, window: [`${y1}-01-02`, `${y1}-02-01`], moves: 'Italian' }),
  soccer('bundesliga', 'Bundesliga', 'Germany', [title(), top(4, 'top4', 'finish in the top four', 'Top four', 'The top four play in the Champions League.'), top(15, 'stay', 'stay up', 'Safe', 'The bottom two go down. Sixteenth has to win two extra games to stay, so we count only the top fifteen as safe.')],
    { langs: ['en', 'de'], src: FD('bundesliga', 'de.1'), rules: ['gd', 'gf', 'hp'], table: `Template:${SEASON.wiki} Bundesliga table`, window: [`${y1}-01-01`, `${y1}-02-01`], moves: 'German' }),
  soccer('ligue-1', 'Ligue 1', 'France', [title(), top(3, 'top3', 'finish in the top three', 'Top three', 'The top three go straight into the Champions League. Fourth has to qualify in the summer.'), top(15, 'stay', 'stay up', 'Safe', 'The bottom two go down. Sixteenth plays extra games to stay, so we count only the top fifteen as safe.')],
    { langs: ['en', 'fr'], src: FD('ligue-1', 'fr.1'), rules: ['gd', 'hp', 'hd', 'gf', 'w'], table: `Template:${SEASON.wiki} Ligue 1 table`, window: [`${y1}-01-01`, `${y1}-02-01`], moves: 'French' }),
  soccer('eredivisie', 'Eredivisie', 'the Netherlands', [title('The champions go straight into the Champions League.'), top(2, 'top2', 'finish in the top two', 'Top two', 'Second place goes into Champions League qualifying.'), top(15, 'stay', 'stay up', 'Safe', 'The bottom two go down. Sixteenth plays extra games to stay, so we count only the top fifteen as safe.')],
    { src: WIKI(`${SEASON.wiki} Eredivisie`, 'nl.1'), rules: ['gd', 'gf', 'hp'], window: [`${y1}-01-04`, `${y1}-02-02`], moves: 'Dutch' }),
  soccer('primeira-liga', 'Primeira Liga', 'Portugal', [title(), top(2, 'top2', 'finish in the top two', 'Top two', 'The top two go straight into the Champions League.'), top(15, 'stay', 'stay up', 'Safe', 'The bottom two go down. Sixteenth plays extra games to stay, so we count only the top fifteen as safe.')],
    { src: WIKI(`${SEASON.wiki} Primeira Liga`, 'pt.1'), rules: ['hp', 'hd', 'gd', 'w', 'gf'], moves: 'Portuguese' }),
  soccer('botola', 'Botola Pro', 'Morocco', [title(), top(2, 'top2', 'finish in the top two', 'Top two', 'The top two play in the African Champions League.'), top(12, 'stay', 'stay up', 'Safe', 'The bottom two go down. Thirteenth and fourteenth play extra games to stay, so we count only the top twelve as safe.')],
    { langs: ['en', 'fr'], src: WIKI(`Championnat du Maroc de football ${SEASON.fr}`, null, 'fr.wikipedia.org'), rules: ['hp', 'hd', 'gd', 'gf'] }),
  soccer('tunisia', 'Tunisian Ligue 1', 'Tunisia', [title(), top(2, 'top2', 'finish in the top two', 'Top two', 'The top two play in the African Champions League.'), top(13, 'stay', 'stay up', 'Safe', 'The bottom three go down.')],
    { langs: ['en', 'fr'], src: WIKI(`${SEASON.wiki} Tunisian Ligue Professionnelle 1`, null), rules: ['hp', 'hd', 'gd', 'gf'] }),

  soccer('championship', 'Championship', 'England', [up(2, 'The top two go up to the Premier League.'), top(8, 'playoffs', 'reach the play-offs', 'Play-offs', 'New this season: third to eighth play for the last place in the Premier League.'), top(21, 'stay', 'stay up', 'Safe', 'The bottom three go down.')],
    { above: 'premier-league', fresh: [.95, 1.12], src: WIKI(`${SEASON.wiki} EFL Championship`, 'en.2'), rules: ['gd', 'gf', 'hp', 'w'] }),
  soccer('league-one', 'League One', 'England', [up(2, 'The top two go up to the Championship.'), top(6, 'playoffs', 'reach the play-offs', 'Play-offs', 'Third to sixth play for one more place in the Championship.'), top(20, 'stay', 'stay up', 'Safe', 'The bottom four go down.')],
    { above: 'championship', fresh: [.95, 1.12], src: WIKI(`${SEASON.wiki} EFL League One`, null), rules: ['gd', 'gf', 'hp', 'w'] }),
  soccer('league-two', 'League Two', 'England', [up(3, 'The top three go up to League One.'), top(7, 'playoffs', 'reach the play-offs', 'Play-offs', 'Fourth to seventh play for one more place in League One.'), top(22, 'stay', 'stay up', 'Safe', 'The bottom two leave the league.')],
    { above: 'league-one', fresh: [.95, 1.12], src: WIKI(`${SEASON.wiki} EFL League Two`, null), rules: ['gd', 'gf', 'hp', 'w'] }),
  soccer('champions-league', 'Champions League', 'Europe', [top(8, 'top8', 'finish in the top eight', 'Top eight', 'The top eight go straight to the last sixteen.'), top(24, 'top24', 'stay in the competition', 'Top 24', 'Ninth to 24th play one more round for the last sixteen. The others are out.')],
    { src: UEFA(`${SEASON.wiki} UEFA Champions League league phase`), rules: ['gd', 'gf', 'ag', 'w', 'aw'], langs: ['en', 'es', 'de', 'fr', 'it'], phase: true, model: { k: 14, tau: .2 } }),
  soccer('europa-league', 'Europa League', 'Europe', [top(8, 'top8', 'finish in the top eight', 'Top eight', 'The top eight go straight to the last sixteen.'), top(24, 'top24', 'stay in the competition', 'Top 24', 'Ninth to 24th play one more round for the last sixteen. The others are out.')],
    { src: UEFA(`${SEASON.wiki} UEFA Europa League league phase`), rules: ['gd', 'gf', 'ag', 'w', 'aw'], langs: ['en', 'es', 'de', 'fr', 'it'], phase: true, model: { k: 14, tau: .2 } }),
  soccer('segunda', 'Segunda División', 'Spain', [up(2, 'The top two go up to La Liga.'), top(6, 'playoffs', 'reach the play-offs', 'Play-offs', 'Third to sixth play for one more place in La Liga.'), top(18, 'stay', 'stay up', 'Safe', 'The bottom four go down.')],
    { above: 'la-liga', fresh: [.95, 1.12], src: WIKI(`${SEASON.wiki} Segunda División`, null), rules: ['hp', 'hd', 'gd', 'gf'], langs: ['es'] }),
  soccer('serie-b', 'Serie B', 'Italy', [up(2, 'The top two go up to Serie A.'), top(8, 'playoffs', 'reach the play-offs', 'Play-offs', 'Third to eighth play for one more place in Serie A.'), top(15, 'stay', 'stay up', 'Safe', 'The bottom three go down. The two teams above them can be sent into two extra games, so we count only the top fifteen as safe.')],
    { above: 'serie-a', fresh: [.95, 1.12], src: WIKI(`${SEASON.wiki} Serie B`, null), rules: ['hp', 'hd', 'gd', 'gf'], langs: ['it'] }),
  soccer('brasileirao', 'Brasileirão', 'Brazil', [title(), top(5, 'libertadores', 'reach the Libertadores', 'Libertadores', 'The top five play in the Copa Libertadores.'), top(16, 'stay', 'stay up', 'Safe', 'The bottom four go down.')],
    { fresh: [.88, 1.1], src: WIKI(`${BRAZIL} Campeonato Brasileiro Série A`, null), rules: ['w', 'gd', 'gf', 'hp'], langs: ['pt'], names: { 'Vitória': 'Vitória' }, season: String(BRAZIL), model: { k: 32, tau: .12 } }),

  { id: 'nba', name: 'NBA', sport: 'nba', season: SEASON.dash, unit: 'win', src: { kind: 'nba' }, parts: ['Eastern Conference', 'Western Conference'], partShort: ['East', 'West'],
    goals: [top(6, 'top6', 'reach the playoffs directly', 'Top six', 'The top six of each conference go straight into the playoffs.'), top(10, 'top10', 'reach at least the play-in', 'Top ten', 'Seventh to tenth play extra games for the last two playoff places.'), top(1, 'first', 'finish first in the conference', 'First', 'First place plays at home in the first three rounds.')] },
  { id: 'nhl', name: 'NHL', sport: 'hockey', season: SEASON.dash, unit: 'point', src: { kind: 'nhl' }, parts: ['Eastern Conference', 'Western Conference'], partShort: ['East', 'West'],
    goals: [{ id: 'playoffs', verb: 'make the playoffs', short: 'Playoffs', why: 'The first three of each division get in, and the next two best of each conference.' }, { id: 'division', verb: 'win the division', short: 'Division', why: '' }, { id: 'first', verb: 'finish first in the conference', short: 'First', why: '' }] },
  { id: 'nfl', name: 'NFL', sport: 'nfl', season: String(YEAR), unit: 'win', src: { kind: 'nfl' }, parts: ['AFC', 'NFC'], partShort: ['AFC', 'NFC'],
    goals: [{ id: 'playoffs', verb: 'make the playoffs', short: 'Playoffs', why: 'Four division winners and the next three best teams of each conference get in.' }, { id: 'division', verb: 'win the division', short: 'Division', why: 'A division winner plays its first playoff game at home.' }, { id: 'first', verb: 'finish first in the conference', short: 'First', why: 'Only first place skips the first round.' }] },

  ...[
    ['big-ten', 'Big Ten', 7, 'Big Ten', [4, 'Top four', 'finish in the top four', 'The top four start in the quarter-finals of the league tournament.'], [8, 'Top eight', 'finish in the top eight', 'The top eight skip the first two rounds of the league tournament.']],
    ['sec', 'SEC', 23, 'SEC', [4, 'Top four', 'finish in the top four', 'The top four start in the quarter-finals of the league tournament.'], [8, 'Top eight', 'finish in the top eight', 'The top eight skip the first day of the league tournament.']],
    ['acc', 'ACC', 2, 'ACC', [4, 'Top four', 'finish in the top four', 'The best seeds get the longest rest in the league tournament.'], [15, 'Top fifteen', 'reach the league tournament', 'Only fifteen of the eighteen teams play in the league tournament.']],
    ['big-12', 'Big 12', 8, 'Big 12', [4, 'Top four', 'finish in the top four', 'The top four start in the quarter-finals of the league tournament.'], [8, 'Top eight', 'finish in the top eight', 'The top eight skip the first round of the league tournament.']],
    ['big-east', 'Big East', 4, 'Big East', [5, 'Top five', 'finish in the top five', 'In 2026 the top five skipped the first round of the league tournament.']],
    ['atlantic-10', 'Atlantic 10', 3, 'Atlantic 10', [4, 'Top four', 'finish in the top four', 'In 2026 the top four started in the quarter-finals of the league tournament.']],
    ['mac', 'MAC', 14, 'MAC', [2, 'Top two', 'finish in the top two', 'New in 2027: the top two start in the semi-finals of the league tournament.'], [8, 'Top eight', 'reach the league tournament', 'Only the top eight play in the league tournament.']],
    ['american', 'American', 62, 'American Conference', [2, 'Top two', 'finish in the top two', 'The top two start in the semi-finals of the league tournament.'], [10, 'Top ten', 'reach the league tournament', 'Only the top ten play in the league tournament.']],
    ['pac-12', 'Pac-12', 21, 'Pac-12', [4, 'Top four', 'finish in the top four', '']],
    ['mountain-west', 'Mountain West', 44, 'Mountain West', [4, 'Top four', 'finish in the top four', '']],
  ].map(([id, name, conf, long, ...g]) => ({ id, name, long, sport: 'college', season: SEASON.dash, unit: 'win', src: { kind: 'mbb', conf },
    goals: [top(1, 'first', 'finish first', 'First', ''), ...g.map(([k, short, verb, why]) => top(k, 'top' + k, verb, short, why))] })),
  ];
  for (const l of list) { l.rounds = (ROUNDS[l.id] || '').replace('*', SEASON.dash).replace('#', BRAZIL); l.pop = POP[l.id] || .35; l.langs = l.langs || ['en']; l.y = YEAR; l.s = SEASON; l.tz = ZONE[l.id] || (l.sport === 'soccer' ? 'Europe/Paris' : 'America/New_York') } return list;
}

/* the page of the season on the Spanish Wikipedia: every round with the day, the hour and the result. *: 2026-27, #: 2027 */
const ROUNDS = { 'premier-league': 'Premier League *', 'la-liga': 'Primera División de España *', 'serie-a': 'Serie A (Italia) *', bundesliga: '1. Bundesliga *', 'ligue-1': 'Ligue 1 *', eredivisie: 'Eredivisie *', 'primeira-liga': 'Primeira Liga *', championship: 'English Football League Championship *', segunda: 'Segunda División de España *', 'serie-b': 'Serie B (Italia) *', brasileirao: 'Campeonato Brasileño de Fútbol Serie A #' };
/* how much a league counts when the front page picks its games */
const POP = { 'champions-league': 1.1, 'europa-league': .7, championship: .75, 'league-one': .45, 'league-two': .4, segunda: .5, 'serie-b': .5, brasileirao: .8, nfl: 1, nba: 1.3, nhl: 1.2, 'premier-league': 1, 'la-liga': 1, 'serie-a': .9, bundesliga: .9, 'ligue-1': .8, eredivisie: .6, 'primeira-liga': .6, botola: .6, tunisia: .4, 'big-ten': .7, sec: .7, acc: .7, 'big-12': .7, 'big-east': .65 };
/* the clocks of a league: kick-off times are written in this time and shown in the time of the visitor */
const ZONE = { 'premier-league': 'Europe/London', championship: 'Europe/London', 'league-one': 'Europe/London', 'league-two': 'Europe/London', 'la-liga': 'Europe/Madrid', segunda: 'Europe/Madrid', 'serie-a': 'Europe/Rome', 'serie-b': 'Europe/Rome', bundesliga: 'Europe/Berlin', 'ligue-1': 'Europe/Paris', eredivisie: 'Europe/Amsterdam', 'primeira-liga': 'Europe/Lisbon', botola: 'Africa/Casablanca', tunisia: 'Africa/Tunis', brasileirao: 'America/Sao_Paulo' };
const years = {}; export const seasonAt = y => years[y] || (years[y] = season(y));
export const leagueAt = (id, y) => seasonAt(y).find(l => l.id === id); // a league in another season
export const LEAGUES = seasonAt(YEAR).map(l => leagueAt(l.id, yearAt(TURN[l.id] || TURN[l.phase ? 'phase' : l.sport])));
/* a finished week to show what the last days look like */
export const EXAMPLE = { ...leagueAt('sec', 2025), id: 'sec-2026', name: 'SEC, 3 March 2026', season: '2025-26', example: true };

export const SPORTS = { // words and order of the four desks
  soccer: { name: 'Soccer', path: 'soccer', leagues: ['premier-league', 'champions-league', 'la-liga', 'serie-a', 'bundesliga', 'ligue-1', 'championship', 'europa-league', ...LEAGUES.filter(l => l.sport === 'soccer').map(l => l.id)].filter((x, i, a) => a.indexOf(x) === i) },
  nfl: { name: 'NFL', path: 'nfl', leagues: ['nfl'] },
  basketball: { name: 'Basketball', path: 'basketball', leagues: ['nba', ...LEAGUES.filter(l => l.sport === 'college').map(l => l.id)] },
  hockey: { name: 'Hockey', path: 'hockey', leagues: ['nhl'] },
};

export const DIVISIONS = {
  nba: [[['BOS', 'BKN', 'NY', 'PHI', 'TOR'], ['CHI', 'CLE', 'DET', 'IND', 'MIL'], ['ATL', 'CHA', 'MIA', 'ORL', 'WSH']], [['DEN', 'MIN', 'OKC', 'POR', 'UTAH'], ['GS', 'LAC', 'LAL', 'PHX', 'SAC'], ['DAL', 'HOU', 'MEM', 'NO', 'SA']]],
  nhl: [[['BOS', 'BUF', 'DET', 'FLA', 'MTL', 'OTT', 'TBL', 'TOR'], ['CAR', 'CBJ', 'NJD', 'NYI', 'NYR', 'PHI', 'PIT', 'WSH']], [['CHI', 'COL', 'DAL', 'MIN', 'NSH', 'STL', 'UTA', 'WPG'], ['ANA', 'CGY', 'EDM', 'LAK', 'SEA', 'SJS', 'VAN', 'VGK']]],
  nfl: [[['BUF', 'MIA', 'NE', 'NYJ'], ['BAL', 'CIN', 'CLE', 'PIT'], ['HOU', 'IND', 'JAX', 'TEN'], ['DEN', 'KC', 'LAC', 'LV']], [['DAL', 'NYG', 'PHI', 'WAS'], ['CHI', 'DET', 'GB', 'MIN'], ['ATL', 'CAR', 'NO', 'TB'], ['ARI', 'LA', 'SEA', 'SF']]],
};
export const DIVISION_NAMES = {
  nba: [['Atlantic', 'Central', 'Southeast'], ['Northwest', 'Pacific', 'Southwest']],
  nhl: [['Atlantic', 'Metropolitan'], ['Central', 'Pacific']],
  nfl: [['AFC East', 'AFC North', 'AFC South', 'AFC West'], ['NFC East', 'NFC North', 'NFC South', 'NFC West']],
};
export const NFL_NAMES = { ARI: 'Arizona Cardinals', ATL: 'Atlanta Falcons', BAL: 'Baltimore Ravens', BUF: 'Buffalo Bills', CAR: 'Carolina Panthers', CHI: 'Chicago Bears', CIN: 'Cincinnati Bengals', CLE: 'Cleveland Browns', DAL: 'Dallas Cowboys', DEN: 'Denver Broncos', DET: 'Detroit Lions', GB: 'Green Bay Packers', HOU: 'Houston Texans', IND: 'Indianapolis Colts', JAX: 'Jacksonville Jaguars', KC: 'Kansas City Chiefs', LA: 'Los Angeles Rams', LAC: 'Los Angeles Chargers', LV: 'Las Vegas Raiders', MIA: 'Miami Dolphins', MIN: 'Minnesota Vikings', NE: 'New England Patriots', NO: 'New Orleans Saints', NYG: 'New York Giants', NYJ: 'New York Jets', PHI: 'Philadelphia Eagles', PIT: 'Pittsburgh Steelers', SEA: 'Seattle Seahawks', SF: 'San Francisco 49ers', TB: 'Tampa Bay Buccaneers', TEN: 'Tennessee Titans', WAS: 'Washington Commanders' };

/* names in the English results file -> names people use */
export const NAMES = {
  Coventry: 'Coventry City', Hull: 'Hull City', Ipswich: 'Ipswich Town', Leeds: 'Leeds United', 'Man City': 'Manchester City', 'Man United': 'Manchester United', Newcastle: 'Newcastle United', "Nott'm Forest": 'Nottingham Forest', 'West Ham United': 'West Ham', 'Wolverhampton Wanderers': 'Wolves', 'West Bromwich Albion': 'West Brom', 'Queens Park Rangers': 'QPR', 'Milton Keynes Dons': 'MK Dons', Leicester: 'Leicester City', Norwich: 'Norwich City', Luton: 'Luton Town', 'Sheffield Weds': 'Sheffield Wednesday', Peterboro: 'Peterborough United', 'Bristol Rvs': 'Bristol Rovers',
  Alaves: 'Alavés', 'Ath Bilbao': 'Athletic Bilbao', 'Ath Madrid': 'Atlético Madrid', Betis: 'Real Betis', Celta: 'Celta Vigo', Espanol: 'Espanyol', 'La Coruna': 'Deportivo La Coruña', Malaga: 'Málaga', Santander: 'Racing Santander', Sociedad: 'Real Sociedad', Vallecano: 'Rayo Vallecano', Almeria: 'Almería', Cadiz: 'Cádiz', Leganes: 'Leganés', 'Las Palmas': 'Las Palmas', Oviedo: 'Real Oviedo', 'Sp Gijon': 'Sporting Gijón',
  Inter: 'Inter Milan', Milan: 'AC Milan', Verona: 'Hellas Verona', Spal: 'SPAL',
  Dortmund: 'Borussia Dortmund', 'Ein Frankfurt': 'Eintracht Frankfurt', 'FC Koln': 'Köln', Leverkusen: 'Bayer Leverkusen', "M'gladbach": 'Mönchengladbach', 'Schalke 04': 'Schalke', 'St Pauli': 'St. Pauli', 'Fortuna Dusseldorf': 'Fortuna Düsseldorf', Nurnberg: 'Nürnberg', Hertha: 'Hertha Berlin', 'Greuther Furth': 'Greuther Fürth',
  'Paris SG': 'Paris Saint-Germain', 'St Etienne': 'Saint-Étienne', Nimes: 'Nîmes',
  AZ: 'AZ Alkmaar', PSV: 'PSV Eindhoven', NEC: 'NEC Nijmegen', Twente: 'Twente', 'Raja CA': 'Raja Casablanca', 'Wydad AC': 'Wydad Casablanca', 'Fath US': 'FUS Rabat', 'Maghreb AS': 'Maghreb de Fès', 'HUS Agadir': 'Hassania Agadir', 'IR Tanger': 'Ittihad Tanger', 'DH Jadida': 'Difaâ El Jadida', 'MA Tétouan': 'Moghreb Tétouan', 'CO Meknès': 'CODM Meknès', 'RCA Zemamra': 'Renaissance Zemamra', 'KAC Marrakech': 'Kawkab Marrakech', 'US Touarga': 'Union Touarga', 'WS Témara': 'Widad Témara', 'US Amal Tiznit': 'Amal Tiznit',
  Oviedo: 'Real Oviedo', 'Athletico Paranaense': 'Athletico-PR', 'Atlético Mineiro': 'Atlético-MG', 'Red Bull Bragantino': 'Bragantino', 'Vasco da Gama': 'Vasco',
  'VfB Stuttgart': 'Stuttgart', 'TSG Hoffenheim': 'Hoffenheim', Troyes: 'Troyes', 'Red Bull Salzburg': 'Salzburg',
  Académico: 'Académico de Viseu', Sporting: 'Sporting CP', Vitória: 'Vitória de Guimarães',
};
