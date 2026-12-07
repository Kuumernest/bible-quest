"""Browser tests for the offline apps (Android and Windows).

Runs the game flows of tests/quest_ui_test.py against app/www, where the game
runs on the device (sql.js + IndexedDB) with no server, and checks that nothing
is fetched from outside the app, progress survives a restart, the online-only
screens are hidden, and the Bible reader and commentaries work.

    node scripts/build-app.mjs
    python3 -m http.server -d app/www 3001
    python3 tests/offline_app_test.py [http://localhost:3001/] [chrome_path]
"""
import asyncio, json, os, re, sys, time
from playwright.async_api import async_playwright

BASE = sys.argv[1] if len(sys.argv) > 1 else 'http://localhost:3001/'
CHROME = sys.argv[2] if len(sys.argv) > 2 else None
results = []
ADV = json.load(open(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'server', 'data', 'adventure.json')))
NODES = {n['id']: n for w in ADV['worlds'] if not w.get('soon') for n in w['scenes'] + [w['boss']]}


def check(name, cond, extra=''):
    results.append((bool(cond), name, extra))


async def answer_current(page):
    """Answers whatever question is showing. Returns once feedback appears."""
    await page.wait_for_selector('.qcard')
    if await page.locator('.qcard .chip-btn').count():
        n = await page.locator('.qcard .chip-btn').count()
        for _ in range(n):
            await page.locator('.qcard .chip-btn:not([disabled])').first.click()
        await page.get_by_role('button', name='Check').click()
    else:
        await page.locator('.qcard .answer:not([disabled])').first.click()
    await page.wait_for_selector('.feedback')


async def run(p, mobile):
    launch = {'executable_path': CHROME} if CHROME else {}
    browser = await p.chromium.launch(**launch)
    ctx = await browser.new_context(viewport={'width': 390, 'height': 844} if mobile else {'width': 1280, 'height': 900},
                                    has_touch=mobile, is_mobile=mobile, service_workers='block')
    # Nothing may leave the app: only the app's own files are allowed.
    outside = []
    async def guard(route):
        if route.request.url.startswith(BASE):
            await route.continue_()
        else:
            outside.append(route.request.url)
            await route.abort()
    await ctx.route('**/*', guard)
    page = await ctx.new_page()
    tag = 'mobile' if mobile else 'desktop'
    errors = []
    page.on('pageerror', lambda e: errors.append(str(e)))
    page.on('console', lambda m: errors.append(m.text) if m.type == 'error' and 'status of 4' not in m.text else None)
    page.on('dialog', lambda d: asyncio.ensure_future(d.accept()))

    await page.goto(BASE)
    await page.wait_for_selector('.welcome')
    check(f'{tag}: home shows the welcome screen', 'Bible Quest' in await page.text_content('.welcome'))
    await page.get_by_role('button', name='Start playing').click()
    await page.wait_for_selector('text=Here is how it works')
    wt = await page.text_content('.welcome')
    check(f'{tag}: onboarding explains lives, XP and coins', all(w in wt for w in ['lives', 'XP', 'Coins']))
    await page.get_by_role('link', name='Try three practice questions').click()
    for i in range(3):
        await answer_current(page)
        label = 'See results' if i == 2 else 'Next question'
        await page.get_by_role('button', name=label).click()
    await page.wait_for_selector('.summary')
    check(f'{tag}: tutorial ends with a summary', 'of 3 correct' in await page.text_content('.summary'))
    await page.locator('.summary').get_by_role('link', name='Home').click()
    await page.wait_for_selector('.missions')
    bar = await page.text_content('.statusbar')
    check(f'{tag}: dashboard shows lives, coins, XP and rank', '100' in bar and '500' in bar and 'Scripture Beginner' in bar, bar)
    check(f'{tag}: five hearts', await page.locator('.statusbar .heart.on').count() == 5)
    check(f'{tag}: three daily missions', await page.locator('.missions li .bar').count() == 3)
    check(f'{tag}: mode cards', await page.locator('.mode-grid .mode-card').count() >= 5)

    # A no-lives game
    await page.goto(BASE + '#/play/cs')
    await answer_current(page)
    fb = await page.text_content('.feedback')
    check(f'{tag}: feedback shows the verse with a link', await page.locator('.feedback a[href^="#/"]').count() >= 1, fb)
    await page.get_by_role('button', name='Next question').click()
    await page.wait_for_selector('.qcard .answer:not([disabled])')
    check(f'{tag}: next question loads', 'Question 2 of' in await page.text_content('.game-head'))

    # Remove Two
    import re
    coins = lambda t: int(re.search(r'🪙\s*(\d+)', t).group(1))
    before = coins(await page.text_content('.game-head'))
    await page.get_by_role('button', name='Remove Two', exact=False).click()
    await page.wait_for_function("document.querySelectorAll('.qcard .answer[disabled]').length === 2")
    check(f'{tag}: Remove Two disables two choices', True)
    after = coins(await page.text_content('.game-head'))
    check(f'{tag}: coins drop by 20', after == before - 20, (before, after))

    # A life-costing game: answer until a wrong answer happens
    await page.goto(BASE + '#/play/fr')
    lost = False
    for _ in range(10):
        await answer_current(page)
        if 'Not quite' in await page.text_content('.feedback'):
            lost = True
            break
        btn = page.get_by_role('button', name='Next question')
        if not await btn.count():
            break
        await btn.click()
    if lost:
        head = await page.text_content('.game-head')
        check(f'{tag}: wrong answer shows one life lost', '❤ 4' in head, head)

    # Word Explorer link to the dictionary
    await page.goto(BASE + '#/play/we')
    await answer_current(page)
    link = page.locator('.feedback a[href^="#/lexicon/"]')
    check(f'{tag}: Word Explorer answer links to the dictionary entry', await link.count() == 1)


    # Adventure
    await page.locator('.questnav a[data-section=adventure]').click()
    await page.wait_for_selector('.trail')
    check(f'{tag}: adventure map shows the first world', await page.locator('.trail .stop').count() == 8 and await page.locator('.trail .stop.secret.hidden').count() == 1 and await page.locator('.stop.open').count() == 1)
    await page.get_by_role('link', name='Continue the journey').click()
    await page.wait_for_selector('.codes')
    check(f'{tag}: scene shows story, passage and puzzle', await page.locator('.story p').count() >= 1 and await page.locator('.scroll-verse').count() == 5)
    await page.fill('.puzzle input', 'the light')
    await page.get_by_role('button', name='Decode').click()
    await page.wait_for_selector('.puzzle-status.no')
    await page.fill('.puzzle input', NODES['w1-light']['puzzle']['message'])
    await page.get_by_role('button', name='Decode').click()
    await page.wait_for_selector('.puzzle.complete')
    done_text = await page.text_content('.puzzle.complete')
    check(f'{tag}: cipher solved, 2 stars after one mistake', '★★☆' in done_text)
    check(f'{tag}: no stray "null" text on the result', 'null' not in done_text, done_text)
    # Jump ahead through the API to the lock and the grid
    for nid in ['w1-days', 'w1-garden']:
        await page.evaluate("""async ([nid, ans]) => {
          const h = {'x-requested-with': 'bible-quest', 'content-type': 'application/json'};
          const eng = await import('./js/offline/engine.js');
          const v = await (await eng.localFetch('adventure/node/' + nid)).json();
          let a;
          if (v.puzzle.type === 'order') a = ans.items.map(t => v.puzzle.items.find(x => x.text === t.text).id);
          else a = Object.fromEntries(ans.pairs.map(pr => [v.puzzle.lefts.find(l => l.text === pr.a).id, v.puzzle.rights.find(r => r.text === pr.b).id]));
          await eng.localFetch('adventure/solve', {method: 'POST', headers: h, body: JSON.stringify({node: nid, step: 0, answer: a})});
        }""", [nid, NODES[nid]['puzzle']])
    await page.goto(BASE + '#/adventure/w1-brothers')
    await page.wait_for_selector('.lock-tiles .tile')
    for ch in NODES['w1-brothers']['puzzle']['answer']:
        await page.locator('.lock-tiles .tile:not([disabled])', has_text=ch).first.click()
    await page.get_by_role('button', name='Open the lock').click()
    await page.wait_for_selector('.puzzle.complete')
    check(f'{tag}: letter lock opened with tiles', True)
    await page.get_by_role('link', name='Continue the journey →').click()
    await page.wait_for_selector('.grid .cell')
    flood = NODES['w1-flood']['puzzle']
    size = len(flood['rows'])
    async def tap(r, c):
        await page.locator('.grid .cell').nth(r * size + c).click()
    sr = flood['placed'][flood['secret']['word']]
    await tap(sr[0], sr[1]); await tap(sr[2], sr[3])
    await page.wait_for_selector('dialog.treasure')
    check(f'{tag}: hidden treasure found in the grid', 'Olive Leaf' in await page.text_content('dialog.treasure'))
    await page.get_by_role('button', name='Keep exploring').click()
    for w in flood['words']:
        pl = flood['placed'][w]
        await tap(pl[0], pl[1]); await tap(pl[2], pl[3])
        await page.wait_for_timeout(150)
    await page.wait_for_selector('.puzzle.complete')
    check(f'{tag}: word grid completed', True)
    await page.goto(BASE + '#/adventure')
    await page.wait_for_selector('.satchel')
    check(f'{tag}: treasure shows in the satchel', 'Olive Leaf' in await page.text_content('.satchel'))
    btn = page.locator('#soundBtn')
    before = await btn.get_attribute('aria-pressed')
    await btn.click()
    check(f'{tag}: sound can be muted', await btn.get_attribute('aria-pressed') != before)
    await btn.click()


    # Narration controls
    await page.goto(BASE + '#/adventure/w1-light')
    await page.wait_for_selector('.story')
    has_speech = await page.evaluate("'speechSynthesis' in window")
    if has_speech:
        check(f'{tag}: scene has a Listen button for the story', await page.locator('.story .listen-btn').count() == 1)
        check(f'{tag}: first scene shows the world prologue', await page.locator('.story .prologue p').count() == 2)

    # ----- Offline-only checks -----
    check(f'{tag}: page is marked offline', await page.evaluate("document.documentElement.dataset.offline") == '1')
    check(f'{tag}: Together tab is hidden', not await page.locator('.questnav a[data-section=together]').is_visible())
    await page.goto(BASE + '#/together')
    await page.wait_for_selector('.missions')
    check(f'{tag}: #/together goes to Home', True)

    # Restart the app: progress must still be there (IndexedDB)
    money = lambda t: re.findall(r'(\d[\d,]*) (?:coins|XP)', t)
    xp_before = money(await page.text_content('.statusbar'))
    await page.close()
    page = await ctx.new_page()
    page.on('pageerror', lambda e: errors.append(str(e)))
    page.on('dialog', lambda d: asyncio.ensure_future(d.accept()))
    await page.goto(BASE + '#/adventure')
    await page.wait_for_selector('.satchel')
    check(f'{tag}: after restart the treasure is still in the satchel', 'Olive Leaf' in await page.text_content('.satchel'))
    await page.goto(BASE + '#/')
    await page.wait_for_selector('.statusbar')
    check(f'{tag}: after restart XP and coins are unchanged', money(await page.text_content('.statusbar')) == xp_before and len(xp_before) == 2, (xp_before, await page.text_content('.statusbar')))

    # Who Am I? is playable (seed questions published on the device)
    await page.goto(BASE + '#/play')
    await page.wait_for_selector('.mode-grid')
    check(f'{tag}: Who Am I? is offered', 'Who Am I' in await page.text_content('.mode-grid'))

    # Backup of game progress
    await page.goto(BASE + '#/profile')
    await page.wait_for_selector('text=Game progress on this device')
    async with page.expect_download() as dl:
        await page.get_by_role('button', name='Save a backup').click()
    d = await dl.value
    path = await d.path()
    check(f'{tag}: game backup downloads an SQLite file', open(path, 'rb').read(16) == b'SQLite format 3\x00')
    check(f'{tag}: no Install button in the app', not await page.get_by_role('button', name='Install the app').count())

    # Bible reader, word study and commentary, all from local files
    await page.goto(BASE + '#/John/3/16')
    await page.wait_for_selector('#v16 .w')
    await page.locator('#v16 .w', has_text='loved').first.click()
    await page.wait_for_selector('#studyRoot .sec, #studyRoot .status', timeout=15000)
    check(f'{tag}: word study opens (G25)', 'G25' in await page.text_content('#studyRoot'))
    await page.goto(BASE + '#/search')
    await page.wait_for_selector('input[type=search], input[name=q]')
    check(f'{tag}: search page opens', True)
    has_comm = await page.evaluate("""async () => (await fetch('data/commentary/mhcc/John.json')).ok""")
    check(f'{tag}: commentary files are bundled', has_comm)

    check(f'{tag}: nothing fetched from outside the app', not outside, outside[:5])
    check(f'{tag}: no page errors', not errors, errors[:5])
    await browser.close()


async def main():
    async with async_playwright() as p:
        await run(p, False)
        await run(p, True)
    ok = sum(1 for r in results if r[0])
    for good, name, extra in results:
        print(('ok   ' if good else 'FAIL ') + name + ('' if good or not extra else f'  [{str(extra)[:300]}]'))
    print(f'\n{ok}/{len(results)} passed')
    sys.exit(0 if ok == len(results) else 1)


asyncio.run(main())
