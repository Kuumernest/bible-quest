# Bible Quest and KJV Word Explorer

A King James Bible reader in which every English word can be studied against the Hebrew, Aramaic or Greek behind it. All text, links and definitions come from cited open datasets. Nothing is generated. Where the data cannot say something for a particular verse, the app says so instead of guessing.

It is a static site with no runtime dependencies. Personal study data stays in the browser on the device.

Bible Quest is a learning game built on top of it. The game needs a small server (Cloudflare Pages Functions with a D1 database); the Bible reader works with or without it.

## Commentaries and read-aloud (in the Bible reader)

**Commentaries.** Select a verse and choose Commentaries (or open the verse panel) to read notes from ten public-domain writers, each labelled with their tradition and dates:

| Writer | Tradition | Years | Covers |
|---|---|---|---|
| Thomas Aquinas, Catena Aurea | Church Fathers, compiled by a Catholic theologian | c. 1263, English 1841 | the four Gospels |
| Martin Luther | Lutheran | 1520s to 1540s | selected passages |
| John Calvin, Commentaries | Reformed | 1540 to 1564 | 48 books |
| Geneva Bible notes | Reformed (Reformation era) | 1560 to 1599 | 63 books |
| Matthew Henry, Concise Commentary | Puritan / Presbyterian | 1706 to 1721 | whole Bible |
| John Wesley, Explanatory Notes | Methodist | 1755 to 1766 | whole Bible |
| Adam Clarke, Commentary | Wesleyan-Arminian | 1810 to 1826 | whole Bible |
| Jamieson, Fausset and Brown | Evangelical | 1871 | whole Bible |
| C. H. Spurgeon, The Treasury of David | Baptist | 1865 to 1885 | Psalms |
| Scofield Reference Notes | Dispensational | 1917 | 65 books |

Readers can switch writers off. A note written on the first verse of a passage is shown for every verse up to the next note, with the verses it covers. The Traditions compared page (in Tools) shows what each writer says on twelve passages that traditions are known to read differently, such as Matthew 16:18, John 6:53, Acts 2:38, Romans 9:13, James 2:24 and Revelation 20:2. The writers are quoted in their own words; the site adds no summary or verdict. Not represented: Eastern Orthodox and Jewish commentary and modern scholarship, because no public-domain English editions with verse-by-verse data were available.

The text comes from the CrossWire Bible Society's SWORD modules (public domain). `scripts/build-commentary.py` downloads them, converts the markup to plain text with links and italics, and writes `public/data/commentary/` (about 91,600 notes, 124 MB in 512 files). Run it with `pip install pysword` then `python3 scripts/build-commentary.py`.

**Read aloud.** Every chapter has a Read aloud button. It reads the chapter name and then each verse, highlights the verse being read and keeps it in view, and can carry on into the next chapter. Pause, resume, stop, four speeds and a choice of voice. Reading starts from the selected verse if one is selected. Commentary notes have their own Listen button. It uses the speech voice built into the browser or phone, so the voice differs between devices.

**Study site.** `python3 scripts/make-study-site.py <folder>` writes a copy with the reader only (no game, no server code), named KJV Word Explorer, with its upload script pointed at the bible-study repository.

## Bible Quest

**Adventure.** The main way to play. A night-sky map of nine worlds, Genesis to Revelation: The Beginning, The Patriarchs, The Exodus, The Promised Land, Kings and Kingdoms, The Prophets, The Life of Jesus, The Early Church and Revelation. 54 scenes, 9 trials and 9 secret levels (72 places), with 26 artifacts to collect. Each scene has a short story, the KJV passage to read, and a puzzle solved from that passage:
- cipher: codes like 4·2 (verse 4, word 2) spell a message from the passage;
- letter lock: spell the missing word of a verse with letter tiles;
- order: put events back in sequence, told after each try how many are in place;
- match: pair people, places or phrases from the passage;
- word grid: find the passage's words; some grids hide an extra word that is a treasure;
- riddle: a typed answer.

Each world has a secret level that stays hidden until the player finds that world's treasure in a word grid; secret levels pay 60 XP and most give an extra artifact. Scenes cost no lives. Each world ends with a trial of four mixed puzzles where every wrong answer costs a life; losing all lives restarts the trial, and the next world opens only when the trial is passed, so it cannot be skipped with coins. Places give 1 to 3 stars (3 for no mistakes and no hints) and can be replayed for stars without paying again. Finding hidden treasures and passing trials adds artifacts (Noah's Ark, the Coat of Many Colours, the Tables of Stone and others) to the player's satchel, each with its verse. Hints cost 10 coins. Story text is written for the game; `scripts/build-quest.mjs` checks every puzzle answer against the KJV, builds the grids and works out the cipher codes from the actual word positions. The content is in `data-src/adventure.json`.

**Narration.** Each world has a spoken opening, and every scene has a Listen button that reads the story aloud in a slow storyteller voice over a quiet music bed. It uses the speech voice built into the player's browser or phone (no audio files, no outside service), so the voice differs between devices; most phones and computers have one. Players can switch on automatic narration on the map.

**Learning (phase 2).** The Learn page shows the player's memory boxes (missed, learning, mastered), activity over the last 14 days, accuracy by game, strongest and weakest books, and mastery for all 66 books (Learner, then Bronze, Silver and Gold at 3, 10 and 25 mastered questions). The Bible characters page lists every published Who Am I? character with facts and the KJV verse for each. Reading plans and the Hebrew and Greek dictionary from the reader are linked there.

**Playing together (phase 4).** Turn-based: everyone answers the same questions in their own time, 20 seconds each, faster right answers scoring more, one try each, no lives used.
- 1 vs 1 duels and group battles (up to 50 players), shared by a six-letter code or a link.
- Player-made challenges: choose the books, the kinds of question and how many.
- Leagues for a church, class or group of friends, joined by code, with a table of XP earned since Monday. Challenges can be posted to a league.
- Weekly and all-time leaderboards (registered players only, no emails shown).
- Tournaments and seasonal events, set up by an administrator with opening and closing dates.

Live, real-time play (both players answering at the same moment) is not included: it needs a separate always-connected server (Cloudflare Durable Objects) beyond Pages Functions.

**Installable app (phase 6).** The site can be installed to the home screen on Android and iPhone and opens like an app. Profile > Get the app opens the Download page, which offers the Android and Windows apps, the Add to Home Screen steps on iPhone and iPad, and an Install the web version button on Mac, Linux and ChromeOS. Pages already visited still open without a connection; the website's game needs the internet. The Android and Windows apps (see Offline apps) work fully offline, game included.

**Not built, and why.** The AI Bible study assistant and AI question writing (phase 5) were left out because AI was set aside for now, and they would need a paid AI service. French needs every screen and all game content translated, plus a French Bible text. Google Play and App Store listings need developer accounts in the owner's name. Church subscriptions need a payment provider.

**Sounds.** Short sound effects for correct and wrong answers, lost lives, found words, treasures, unlocked places and finished trials, made in the browser with the Web Audio API (no sound files). The speaker button in the top bar turns them off; the choice is saved on the device. Phones that support it also vibrate briefly on a wrong answer.

**Quick challenges (phase 1).** Bible Showdown (7 timed questions against a computer opponent), Who Am I? (Bible characters from clues), Find the Reference, Complete the Scripture, Scripture Scramble, Word Explorer (Hebrew and Greek words), a Daily Challenge (same 10 questions for everyone, once a day), Revision, and a three-question tutorial.

**Where the questions come from.** Find the Reference, Complete the Scripture, Scramble and Word Explorer questions are built by `scripts/build-quest.mjs` from the same KJV, STEPBible and OpenBible data as the reader, so each answer is the text itself. Verses are ranked by how many cross references point to them: the 300 best known are the beginner tier, the next 700 intermediate, the next 1,400 advanced. Word questions use only links marked as verified. The 30 Who Am I? characters in `data-src/who-am-i.json` were drafted by hand; the build checks every clue's reference and keyword against the KJV, and the questions enter the game as "review". Players see them only after an administrator publishes them. Administrators can add more Who Am I? and multiple-choice questions; every reference is checked against the KJV before saving.

**Rules the server enforces.**
- 5 lives. A wrong answer in Showdown, Who Am I?, Find the Reference or the Daily Challenge costs exactly one life; the game ends at zero. Revision, Word Explorer, Complete the Scripture, Scramble and the tutorial never cost lives. Which modes cost lives is a setting.
- One life returns every 30 minutes, worked out from the server clock, including while the player is away. Never above the maximum.
- Lives can be bought (1 for 100 coins, 3 for 250, 5 for 400) but never past the maximum. One free refill per day.
- XP: 10 per correct answer, +5 without a hint, +30 for finishing, +50 for a perfect game. Revision pays 10 XP and 5 coins. Daily missions pay 50 XP and 20 coins. Who Am I? pays 5 XP for each clue not used; Showdown pays up to 5 XP for speed. Coins: 1 per correct answer and 5 for finishing (the spec gave no per-answer coin value, so these two are this build's choice). All values are settings.
- Hints cost coins and remove the no-hint bonus; they never cost a life.
- Ranks need both XP and mastered questions (answered correctly in revision until they reach the 7-day step).
- Missed questions come back in Revision after 10 minutes, then 1, 3, 7, 14 and 30 days as they are answered correctly.
- Every coin, XP and life change is a row with a unique reference, so a repeated or duplicated request never pays or charges twice, and a purchase can never spend coins the player does not have. The answer is never sent to the browser before the player answers. Showdown timing is checked on the server.
- One free streak protection every 7 days.

**Accounts.** Anyone can start as a guest. Creating an account keeps the guest's progress and shows a one-time recovery code, which resets the password if it is forgotten. Administrators can issue a new code. Logins are rate limited. Passwords are hashed with PBKDF2-SHA256 (50,000 rounds by default to fit the Workers free plan's CPU limit; set `PBKDF2_ITERATIONS` up to 100000 on a paid plan).

**Administration** (`#/admin`, for addresses listed in `ADMIN_EMAILS`, or players given the admin role): overview numbers, question review and publishing, a question editor, previews of generated questions with a switch to turn any off, player reports, players (suspend, roles, new recovery code, coin and life history), economy settings, and an audit log of every admin action. An "editor" role can manage questions but not players or settings.

**Not included:** Google sign-in (needs an OAuth app), password reset by email (needs an email service), offline play on the website (the Android and Windows apps play offline), weekly missions, Adventure mode, multiplayer, and the AI features in the spec. The front end is plain JavaScript like the rest of the site, not React, so there is still no build step.

### Set up the game server on Cloudflare (free)

The site already deploys from GitHub to Cloudflare Pages. The game adds three things in the Cloudflare dashboard:

1. **Create the database.** Storage & Databases > D1 SQL Database > Create. Any name, for example `bible-quest`. Leave it empty: the tables are created on the first request.
2. **Bind it to the site.** Workers & Pages > your Pages project > Settings > Bindings > Add > D1 database bindings. Variable name: `DB`. Database: the one you just made. Do this for Production (and Preview if you use preview deployments).
3. **Name the administrators.** Settings > Variables and Secrets > Add. Name: `ADMIN_EMAILS`. Value: your email address (several can be separated by commas).
4. **Redeploy.** Push any change, or open Deployments and retry the latest one. Bindings take effect on the next deployment.
5. Open the site, choose Start playing, then Profile > Create an account with the email from step 3. The Admin tab appears. Review and publish the Who Am I? questions there.

There is no `wrangler.toml` on purpose: on Pages, a `wrangler.toml` replaces the bindings set in the dashboard.

Without the database binding, the reader still works and the game pages say the game server has no database yet.

## Offline apps (Android and Windows)

The Android and Windows apps contain everything: the whole Bible reader with its Hebrew and Greek data, the dictionaries, all ten commentaries, and the game. Nothing is fetched from the internet. The game runs on the device: `app/engine/local-api.js` runs the same `server/` code that runs on Cloudflare, against an SQLite database (sql.js) kept in the app's storage. The page knows it is in an app from `<html data-offline="1">`, and `public/js/quest/api.js` then sends game requests to the engine instead of the network.

What differs from the website:
- **Not in the apps:** duels, group battles, player-made challenges, leagues, tournaments and the leaderboard. They need other players on a shared server. The Together tab is hidden and its links go to Home.
- **Who Am I? questions** are published automatically in the apps (no administrator there to publish them). Every clue's reference is still checked against the KJV by `scripts/build-quest.mjs`.
- **Progress stays on the device.** Profile > Game progress on this device saves a backup file (`.bqgame`) and restores it, for example on a new phone. On Android the backup opens the share sheet, so it can go to Drive or Files. Bible bookmarks, notes and highlights keep their own backup under Tools.
- Sharing a verse shares the text without a link, since the app's address is local to the device.

**Build**

```bash
npm install
npm run app:android     # app/android/app/build/outputs/apk/debug/app-debug.apk
npm run app:windows     # app/dist/Bible-Quest-Setup-<version>.exe
npm run app:linux       # app/dist/*.AppImage
```

Android needs JDK 21 and the Android SDK (`ANDROID_HOME`). Building the Windows installer on Linux or macOS needs Wine. `npm run build:app` alone writes `app/www` (the site, the engine and every data file, about 207 MB); the APK is about 84 MB and the Windows installer about 170 MB, because the text compresses well. After changing the icons in `public/`, run `python3 scripts/app-icons.py` (needs Pillow).

**Test**

```bash
npm run build:app && python3 -m http.server -d app/www 3001
npm run test:offline    # game, reader and commentary with no server, nothing loaded from outside the app
```

**Releasing.** The debug APK installs directly on a phone (allow installs from unknown sources). Google Play needs a release build signed with your own upload key: create a keystore, add a `signingConfigs` block to `app/android/app/build.gradle`, then run `npm run app:android:release` for the `.aab`. Keep the keystore safe: Play only accepts updates signed with the same key. The Windows installer is unsigned, so Windows SmartScreen shows "Windows protected your PC" until it is signed with a code-signing certificate (set `CSC_LINK` and `CSC_KEY_PASSWORD` for electron-builder). The app id is `com.biblequest.app` in `capacitor.config.json` and `app/electron/package.json`; change it before the first store release if you own a domain, as it cannot change afterwards.

## Run it

```bash
npm run dev
```

Open http://localhost:3000. Node 20 or newer. No `npm install` is needed.

## What it does

**Reading**
- All 66 books, 1,189 chapters and 31,102 verses, grouped by Old and New Testament.
- Book and chapter selectors, a book and chapter browser, previous and next chapter (across books), and the left and right arrow keys.
- Words supplied by the KJV translators are in italics, LORD is in small capitals, and Psalm titles and the Psalm 119 acrostic headings are shown as printed.
- Optional interlinear line under each verse with the Hebrew or Greek words and word-for-word glosses.
- Adjustable text size, light and dark themes, print styles.
- Links to a chapter or verse: `#/John/3` or `#/John/3/16`.

**Word study** (hover on desktop, click or tap anywhere)
- English word or phrase, the original word as it appears in the verse, original script, transliteration, Strong's number, language (Hebrew, Aramaic or Greek), part of speech.
- Grammar for this occurrence, spelled out (for example "Verb · Qal · Perfect · Third · Masculine · Singular").
- Three separate sections:
  - **Lexical meaning:** what the word generally means, with all senses STEPBible distinguishes.
  - **Contextual meaning:** the sense STEPBible assigns in this verse, plus the word-for-word gloss.
  - **Theological interpretation:** stated as not provided.
- Other KJV renderings of the same original word, with counts. These take the place of synonyms; see "Limits".
- Root and derived words, pronunciation, number of occurrences, and every verse where the word occurs.
- A status line for every link. It shows whether the match to the original word is verified for this verse, and warns when it is not.

**Study tools** (saved on this device)
- Search by words (with `*` for word beginnings), "exact phrase", reference or passage range (`Romans 8:28-39`), or Strong's number (`H7225`), across the whole Bible, one testament or one book.
- Bookmarks, highlights in five colours or any custom colour, notes on verses, reading history.
- Copy a verse with its reference; share a verse with a link.
- Reading plans: whole Bible in a year, New Testament in 90 days, Gospels in 30 days, Psalms and Proverbs in 60 days.
- Saved word studies and named collections of verses and studies.
- Verse comparison: verses side by side with their original text.
- Cross references for every verse.
- Searchable Bible dictionary (Easton's, 1897) and Hebrew and Greek dictionary.
- Backup export and import, and a button to delete all personal data.

On narrow screens, the book list and tools open as a drawer, and the word study opens as a bottom sheet.

## Data sources and licences

| Data | Source | Licence | Attribution |
|---|---|---|---|
| KJV text and English-to-Strong's links | CrossWire KJV module 3.1, commit `d490be7` | CrossWire grants use "for any purpose"; the module config lists GPL. The KJV text is public domain outside the UK. | CrossWire Bible Society |
| Hebrew and Greek text, grammar, senses, lexicons, grammar codes | STEPBible Data (TAHOT, TAGNT, TBESH, TBESG, TEHMC, TEGMC), commit `5de0a47` | CC BY 4.0 | "STEP Bible" linked to www.STEPBible.org |
| Derivations, roots, pronunciation | Strong's dictionaries, Open Scriptures digital edition, commit `0acd2f2` | CC BY-SA | Open Scriptures. Used only in `public/data/strongs/`, and those files carry the same licence. |
| Cross references | OpenBible.info | CC BY | OpenBible.info |
| Bible dictionary | Easton's Bible Dictionary (1897), CCEL edition | Public domain | |

Every page carries a short credit line in its footer, and the About page lists the full details. Keep both if you publish the site.

How these sources were chosen and checked is in `docs/stage1-data-sources.md`.

## Text corrections

The KJV text is CrossWire's, unchanged except for 98 corrections in `data-src/corrections.json`. Each correction names the KJV copies that support it:
- **3 words:** Genesis 25:4 "Abidah", Joshua 19:2 "or Sheba", 1 Corinthians 4:15 "instructers".
- **95 æ spellings:** ones CrossWire had changed to "e" (Cæsar, Judæa), each supported by at least two other copies.

The build stops if a correction no longer matches the source. Corrected words have a wavy underline in the reader, and the app lists them on its corrections page. None has been checked against a scan of a printed 1769 edition.

## How words are linked

CrossWire links English words or phrases to Strong's numbers ("In the beginning" → H7225). The build then matches each number to a word in STEPBible's Hebrew or Greek text of the same verse, and records how certain the match is:

| Status | Meaning | Old Testament | New Testament |
|---|---|---|---|
| u | Exactly one matching word in the verse | 186,018 (81.1%) | 110,013 (79.5%) |
| l | The same word occurs more than once in the verse (same sense) | 38,411 (16.8%) | 22,424 (16.2%) |
| g | Several different words; STEPBible's English gloss picks one | 777 (0.3%) | 23 |
| a | Several different words; not resolved | 1,583 (0.7%) | 58 |
| n | No matching word in STEPBible's text of the verse | 2,477 (1.1%) | 5,786 (4.2%) |

How each status is shown:
- **"a" and "n":** the word study shows dictionary information only, with a note saying the verse-specific form is not verified.
- **New Testament grammar:** this always comes from CrossWire's own Robinson parsing of the Textus Receptus, so it is available for every linked Greek word.
- **Numbering differences:** eight verses have no STEPBible words under the KJV verse number, because verse numbering differs between traditions (John 7:53, Romans 16:25–27, 2 Corinthians 13:13–14, Philippians 1:16–17). Those verses show dictionary data only.

**Coverage:**

| | Old Testament | New Testament |
|---|---|---|
| English words inside a link | 93.4% | 97.5% |
| Supplied (italic) words | 3.7% | 2.3% |
| Neither | 2.9% | 0.2% |

The unlinked words are mostly small words that translate part of a neighbouring Hebrew or Greek word. They can still be clicked, and the panel explains why there is no link.

## Limits

- **English synonyms:** no openly licensed synonym list for Bible words exists. The app shows the other English words the KJV uses for the same original word instead, labelled as such.
- **Contextual explanation:** given only as the sense STEPBible records for the verse. There is no prose commentary.
- **Theological interpretation:** not provided.
- **Translations:** only the KJV. The text lives in `public/data/text/KJV/` and is keyed by verse ids ("Gen.1.1") that other translations can share.
- **AI study assistant:** left out at your request.

## Project layout

```
public/                      the site, deployed as is
  index.html, styles.css
  js/                        ES modules, no build step
    main.js                  start-up, routing, layout
    reader.js                chapter view, word interaction, verse menu
    study.js                 word study panel and hover preview
    views.js                 search, dictionaries, comparison, plans, collections, about
    library.js               left panel: books, personal library, tools
    actions.js               bookmark, highlight, note, copy, share, collections
    store.js                 personal data in localStorage, backup and import
    data.js                  data loading and reference parsing
    quest/                   Bible Quest screens: api.js, quest.js, adventure.js, together.js, learn.js, narrate.js, sound.js, admin.js
  quest.css                  the game's look (lapis night, lamp gold); fonts in public/fonts (SIL Open Font License)
  manifest.webmanifest, sw.js  installable app
  data/                      built by scripts/build-data.mjs
    manifest.json            books, verse counts, sources, statistics
    text/KJV/<book>.json     chapters and verses: tokens, links to Strong's numbers, original-language words
    lexicon/                 STEPBible entries by number, KJV renderings and counts
    strongs/                 derivations and roots (CC BY-SA)
    concordance/             verses for each Strong's number
    xref/                    cross references by book
    dictionary/              Easton's entries
    grammar.json             grammar code descriptions
    search.json              plain verse text for search
    corrections.json
data-src/corrections.json    reviewed text corrections
data-src/who-am-i.json       drafted Who Am I? questions with KJV references
data-src/adventure.json      adventure worlds, scenes, puzzles and artifacts
functions/api/[[path]].js    Cloudflare Pages Function: sends /api/ requests to server/
server/                      Bible Quest server
  app.js                     routes, player summary, profile
  auth.js                    guests, accounts, sessions, recovery codes, rate limits
  game.js                    game sessions, answers, hints, timing, results
  questions.js               question building from the data
  economy.js                 lives, coins, XP, ranks, missions, streaks, badges, revision
  admin.js                   administrator routes
  adventure.js               adventure map, puzzle checking, hints, trials, secret levels, artifacts
  learning.js                book mastery, learning page, character encyclopedia
  social.js                  duels, group battles, custom challenges, tournaments, leagues, leaderboards
  db.js                      database tables (created on first request)
  data/                      built by scripts/build-quest.mjs
app/                         offline apps (see Offline apps)
  engine/                    the game server on the device: sql.js in place of D1
  android/                   Capacitor Android project
  electron/                  Windows (and Linux) app
scripts/
  build-app.mjs              builds app/www for the apps
  app-icons.py               app icons and splash screens
  build-data.mjs             downloads pinned sources and builds public/data
  build-quest.mjs            builds the game's question pool and checks Who Am I? clues
  build-commentary.py        builds the commentaries from CrossWire SWORD modules
  make-study-site.py         makes the reader-only copy for the bible-study site
  check.mjs                  data checks
  serve.mjs                  local server
  lib/                       parsers and alignment
tests/ui_test.py             browser tests (reader)
tests/api_test.mjs           game server tests
tests/quest_ui_test.py       browser tests (game)
tests/commentary_test.py     browser tests (commentaries, traditions page, read-aloud)
tools/verification/          scripts behind the data-source report
docs/                        data-source report and text comparison
```

## Rebuild the data

```bash
NODE_USE_ENV_PROXY=1 npm run build:data   # the variable is only needed behind a proxy
npm run check
```

`build:data` downloads the pinned sources into `.cache/sources/` (about 150 MB) and writes `public/data/` (about 84 MB; the whole site is 649 files). It stops on any of these:
- totals that are not 66 books, 1,189 chapters and 31,102 verses
- a correction that no longer matches the source
- a missing chapter

`check` verifies:
- the structure and link integrity
- known verses, including the ones the previous data cut short
- the corrections
- the mapping of "love" to H157, G25 and G5368 in different verses
- Aramaic marking
- grammar coverage
- that cross-reference and dictionary links point to real verses
- that the site stays under Cloudflare's drag-and-drop limits (1,000 files, 25 MiB per file)

When `.cache/sources` is present, it also confirms that every verse matches the CrossWire source exactly, apart from the published corrections.

## Tests

```bash
npm run dev                 # in one terminal
npm run test:ui             # needs Python, Playwright and Chromium
```

The suite has 55 checks covering:
- the reader, hover and click word study, and the verse menu
- persistence, navigation, every kind of search, and both dictionaries
- comparison, plans, collections, backup, and display settings
- a phone-sized screen with touch
- the error and retry path when data fails to load

**Game server tests.** Start the site with the game server and a local database:

```bash
npx wrangler pages dev public --d1 DB --port 8788 --binding ALLOW_TEST_CLOCK=1 --binding ADMIN_EMAILS=admin@example.com
```

Then, in a second terminal:

```bash
node tests/api_test.mjs http://localhost:8788
python3 tests/quest_ui_test.py http://localhost:8788/
```

`api_test.mjs` covers the rules above, including replayed and parallel answers, parallel purchases, answering another player's game, late Showdown answers and the 30-minute life clock (moved forward with a test-only header that works only when `ALLOW_TEST_CLOCK=1`; never set that in Cloudflare). `quest_ui_test.py` plays through the game screens on desktop and phone sizes. `tests/live_test.mjs <site address>` checks a deployed site using one guest account.

After changing the Bible data, rebuild the question pool with `npm run build:quest`.

## Deploy

**Cloudflare Pages, drag and drop (free, no terminal, no GitHub)**
This route serves the reader only. Drag-and-drop uploads do not include the `functions` folder, so Bible Quest needs the GitHub route.
1. Zip the contents of the `public` folder, so that `index.html` is at the top level of the zip.
2. In the Cloudflare dashboard: **Workers & Pages > Create**, follow "Looking to deploy Pages?", choose **Upload assets**, give the project a name, and drop the zip in.
3. To update the site later, open the project and upload a new zip as a new deployment.

A project connected to GitHub cannot take drag-and-drop uploads, so use a new project for this route.

**Cloudflare Pages from GitHub**
Connect the repository with no build command and `public` as the output directory.

On a slow or unreliable connection, large Git pushes can time out. On Windows, run `upload-to-github.bat` from the project folder instead: it uploads the app, then each data file separately, retries failed uploads, and continues where it stopped if run again. Edit the `REPO` line at the top of the script if your repository has a different address.

**Vercel**
`vercel.json` serves `public/` and runs `npm run check` as the build. This serves the reader only: the Bible Quest server is written for Cloudflare Pages Functions and D1. Vercel's free Hobby plan is for non-commercial use only.
