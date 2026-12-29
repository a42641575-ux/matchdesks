# Matchdesks

"What does your team still need?" for soccer, the NFL, the NBA, the NHL and college basketball, in English, Spanish, Portuguese, German, French and Italian. Plain files, no database, no server, no packages to install. Node 20 or newer is enough.

## See it on this computer

    npm run make-all
    npm run see

Then open http://localhost:3000. `make-all` shows every page. `npm run make` shows only the pages whose day has come (see "The waves").

## Get new numbers by hand

    npm run all

This fetches results, squads and moves, adds this week to every team's season line, makes the pages and checks them. If a source does not answer, or its numbers do not add up, the last good file stays. `scripts/check.mjs` stops the whole update when a page is broken, so yesterday's site stays online.

## How it goes online

matchdesks.com is served by the Cloudflare Worker `matchdesks`, which builds itself from this repository: build `node scripts/make.mjs && node scripts/check.mjs`, deploy `npx wrangler deploy`, other branches `npx wrangler versions upload`.

- Branch `sports` gives a test address at Cloudflare (it ends in `workers.dev`, search engines are told to stay away). matchdesks.com does not change.
- Branch `main` is matchdesks.com. It only changes after the owner has looked at the test address and said yes.
- The tag `old-job-board` is the last version of the old site. That is the way back.
- `.github/workflows/daily.yml` ("New numbers") runs every three hours and after every change of the code. The first time matchdesks.com shows this site it writes `data/live.json`: that day is day 0.

Pages of the old job board answer "not found" (404). That is on purpose: they have no matching page here, and sending them all to the front page is what Google advises against.

## The waves

A new site with a thousand pages on its first day looks strange to Google. So everything is built, and opens by itself, counted from day 0 (`plan.mjs`):

- day 0: front page, the big leagues, their teams and predictors, the playoff brackets (about 400 pages, English)
- day 7: how many points are needed, the rules, the college brackets, the smaller leagues
- day 14: Spanish and Portuguese
- day 21: German, French, Italian, the greatest escapes and collapses

To open a wave earlier, make its `day` smaller in `plan.mjs`. After every update the job tells Bing, Yandex, Naver and Seznam which pages changed (IndexNow, the key is the text file in `public/`). Google reads the sitemaps, one for each language, with the true date of every change.

## What happens by itself

Everything that a season needs. Nobody has to write code or rent a server: GitHub runs the job, Cloudflare shows the pages, both for free.

- Every three hours the results. When there is nothing new, nothing is built.
- Every three hours also the exact days and hours of the coming games, once a day the squads and the moves.
- A game that is played goes from "The next games" into the table and the season line. The next one moves up.
- The day and the hour of a game come from the league's page on the Spanish Wikipedia (`scripts/rounds.mjs`), from the season pages of both clubs and from the list of the next days (football-data.co.uk), which has the last word. One club's page alone is not enough, and two games of one club within 40 hours cancel each other. The page shows the hour in the visitor's own time. While the day is not sure it says "around".
- A result counts 110 minutes after the kick-off, not earlier. When two sources have two results for one game, the game waits until they agree or the results file has it.
- When a game is over and the result is not in the source yet, the page says so. It never shows an old game as a coming one.
- When a league has 16 games or fewer left (NFL: last weekend, college: last week), its pages switch from "many tries" to "every possible ending". On the last matchday in soccer the team pages say what a win, a draw and a defeat make sure of.
- When a season is over, the pages show the final table. The new season starts by itself as soon as its teams and games are in the source (from July for soccer, May for the NFL, July and August for the NHL and the NBA, October for college). The last season's strengths, the line "how many points were enough" and the new addresses of clubs that went up or down come with it (`scripts/season.mjs`).
- A source that does not answer, or whose numbers do not add up, changes nothing: the last good numbers stay. `data/status.json` has the last report. If the whole job breaks, GitHub writes an e-mail to the owner.

## Once a year, ten minutes

Two things no source tells a machine:

- Autumn: the days and cities of the college tournaments (`BRACKET` in `src/extra.js`). Until somebody writes the new year there, those pages stay away.
- August: did a league change its rules (places in Europe, number of teams that go down, tie rules)? They are in `leagues.mjs`.

Not built yet: rugby (Six Nations, February), national teams (Euro 2028 qualifying, March; Africa Cup, June; Women's World Cup, June), cricket (IPL, March), the playoffs of the NFL, NBA and NHL themselves.

## Tests

    npm test

Reads made-up Wikipedia pages in the real formats, compares the tie rules with real final tables (Spain, Italy, Champions League), checks the last-matchday rule and "Show me how", plays all leagues to the end and checks that a second source has to prove itself, starts a new season in August (made-up sources), then looks at every page.

## Where things are

- `leagues.mjs`: every league, its rules, its goals, its languages, where its results come from
- `plan.mjs`: the waves, the year, the contact address
- `src/words/`: every sentence, one file for each language
- `src/engine.js`: plays the season and orders the tables. `src/exact.js`: looks at every ending. `src/last.js`: the last matchday. `src/path.js`: "Show me how". `src/calc.js`: numbers for the pages
- `src/team.js`, `league.js`, `extra.js`: the pages as text. `src/addresses.js`: every address. `src/client.js`: what happens after a tap. `src/style.css`: the look
- `scripts/`: update, season lines, strength of teams, pictures for sharing, calendars and boxes, making and checking the pages, going online
- `data/`: the last good numbers. `data/old/`: the points of old seasons. `tests/`: the tests and the first data

## Sources that must stay named on the site

SportsDataverse and nflverse (CC BY 4.0), Wikipedia (CC BY-SA 4.0). They are on `/how-it-works/` and in the footer.
