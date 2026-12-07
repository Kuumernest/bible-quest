"""Browser tests for the Bible Quest game screens.

Needs the game server (wrangler pages dev, see README) and an administrator
account admin@example.com / "admin password" (tests/api_test.mjs creates it).
    python3 tests/quest_ui_test.py [base_url] [chrome_path]
"""
import asyncio, json, os, sys, time
from playwright.async_api import async_playwright

BASE = sys.argv[1] if len(sys.argv) > 1 else 'http://localhost:8788/'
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
                                    has_touch=mobile, is_mobile=mobile, extra_http_headers={'cf-connecting-ip': f'10.9.{int(mobile)}.{int(time.time()) % 250}'})
    # The Download page reads releases from GitHub. Answer it here: the test's
    # cf-connecting-ip header would make GitHub refuse the request (CORS), and
    # this test is about the game, not GitHub.
    await ctx.route('https://api.github.com/**', lambda route: route.fulfill(status=200, content_type='application/json', body='[]'))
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
          const v = await (await fetch('api/adventure/node/' + nid)).json();
          let a;
          if (v.puzzle.type === 'order') a = ans.items.map(t => v.puzzle.items.find(x => x.text === t.text).id);
          else a = Object.fromEntries(ans.pairs.map(pr => [v.puzzle.lefts.find(l => l.text === pr.a).id, v.puzzle.rights.find(r => r.text === pr.b).id]));
          await fetch('api/adventure/solve', {method: 'POST', headers: h, body: JSON.stringify({node: nid, step: 0, answer: a})});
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

    # Together: create a duel and see its code
    await page.locator('.questnav a[data-section=together]').click()
    await page.wait_for_selector('.together-grid')
    await page.get_by_role('button', name='1 vs 1 duel').click()
    await page.wait_for_selector('.challenge-code .code')
    code = (await page.text_content('.challenge-code .code')).strip()
    check(f'{tag}: duel created with a code', len(code) == 6, code)
    await page.get_by_role('button', name='Play now').click()
    await page.wait_for_selector('.qcard .timer')
    check(f'{tag}: challenge game is timed', 'Question 1 of 7' in await page.text_content('.game-head'))
    for i in range(7):
        await answer_current(page)
        await page.get_by_role('button', name='See results' if i == 6 else 'Next question').click()
    await page.wait_for_selector('.summary')
    await page.get_by_role('link', name='See the results').click()
    await page.wait_for_selector('.results-board li')
    check(f'{tag}: challenge results table shows your score', '(you)' in await page.text_content('.results-board'))

    # Learn and characters
    await page.locator('.questnav a[data-section=learn]').click()
    await page.wait_for_selector('.mastery-grid')
    check(f'{tag}: learning page shows 66 books', await page.locator('.mastery-tile').count() == 66)
    check(f'{tag}: some books started', await page.locator('.mastery-tile.lvl-learner, .mastery-tile.lvl-bronze').count() >= 1)
    await page.get_by_role('link', name='📖 Bible characters').click()
    await page.wait_for_selector('h1:has-text("Bible characters")')
    check(f'{tag}: character encyclopedia opens', True)

    # Rewards
    await page.goto(BASE + '#/rewards')
    await page.wait_for_selector('text=Hints during a game')
    check(f'{tag}: rewards page lists life packs', await page.locator('button', has_text='1 life').count() == 1)

    # Profile and registration
    await page.goto(BASE + '#/profile')
    await page.wait_for_selector('.badges')
    check(f'{tag}: profile shows badges and ranks', await page.locator('.badge').count() >= 5 and 'Bible Legend' in await page.text_content('.ranks'))
    get_app = page.get_by_role('link', name='Get the app')
    check(f'{tag}: profile has one Get the app button', await get_app.count() == 1)
    check(f'{tag}: Get the app sits in the top row with Rewards and Your learning',
          await page.locator('.quick', has=page.get_by_role('link', name='Rewards and lives')).get_by_role('link', name='Get the app').count() == 1)
    check(f'{tag}: Get the app links to the Download page', await get_app.get_attribute('href') == '#/download')
    check(f'{tag}: profile has no Install the app button', not await page.get_by_role('button', name='Install the app').count())
    check(f'{tag}: profile has no Get the app card', not await page.locator('.app-downloads').count())
    await get_app.click()
    await page.wait_for_selector('.download h1')
    check(f'{tag}: Get the app opens the Download page', page.url.endswith('#/download'))
    await page.goto(BASE + '#/account/register')
    email = f'ui-{tag}-{int(time.time())}@example.com'
    await page.fill('input[name=email]', email)
    await page.fill('input[name=password]', 'ui password 1')
    await page.fill('input[name=name]', f'UI {tag}')
    await page.get_by_role('button', name='Create account').click()
    await page.wait_for_selector('dialog .code')
    code = await page.text_content('dialog .code')
    check(f'{tag}: recovery code shown once after registering', len(code.strip()) == 24, code)
    await page.get_by_role('button', name='I have saved it').click()
    await page.wait_for_selector('.statusbar')
    check(f'{tag}: guest banner gone after registering', await page.locator('text=playing as a guest').count() == 0)

    # Bible still works from the game
    await page.locator('.questnav a[data-section=bible]').click()
    await page.wait_for_selector('.verse')
    check(f'{tag}: Bible tab opens the reader', await page.locator('.verse').count() > 5)
    check(f'{tag}: bottom navigation visible' if mobile else f'{tag}: top navigation visible', await page.locator('.questnav').is_visible())

    if mobile:
        await page.goto(BASE + '#/play/sc')
        await page.wait_for_selector('.qcard')
        sw = await page.evaluate('document.documentElement.scrollWidth')
        check(f'{tag}: no horizontal scrolling in a game', sw <= 392, sw)
    else:
        # Admin
        await page.locator('.questnav a[data-section=profile]').click()
        await page.get_by_role('button', name='Log out').click()
        await page.wait_for_selector('.welcome')
        await page.goto(BASE + '#/account/login')
        await page.fill('input[name=email]', 'admin@example.com')
        await page.fill('input[name=password]', 'admin password')
        await page.get_by_role('button', name='Log in').click()
        await page.wait_for_selector('.statusbar, .welcome')
        check(f'{tag}: Admin link appears for administrators', await page.locator('.questnav a[data-section=admin]').is_visible())
        await page.goto(BASE + '#/admin')
        await page.wait_for_selector('.tiles')
        check(f'{tag}: admin overview shows numbers', await page.locator('.tile').count() >= 8)
        await page.goto(BASE + '#/admin/questions')
        await page.wait_for_selector('.admin-body .qrow, .admin-body p.muted')
        await page.goto(BASE + '#/admin/generated')
        await page.wait_for_selector('.qrow')
        check(f'{tag}: generated questions preview with the answer marked', await page.locator('.right-text').count() >= 1)
        await page.goto(BASE + '#/admin/settings')
        await page.wait_for_selector('.settings-grid input')
        check(f'{tag}: economy settings form', await page.locator('.settings-grid input').count() >= 20)
        await page.goto(BASE + '#/admin/tournaments')
        await page.wait_for_selector('input[type=datetime-local]')
        check(f'{tag}: admin tournaments form', await page.locator('input[type=datetime-local]').count() == 2)
        await page.goto(BASE + '#/admin/new')
        await page.wait_for_selector('text=Save for review')
        n = await page.locator('.admin-body fieldset').count()
        check(f'{tag}: new question form with four clue boxes', n == 4, n)

    check(f'{tag}: no script errors', not errors, errors[:5])
    await browser.close()


async def main():
    async with async_playwright() as p:
        await run(p, False)
        await run(p, True)
    for ok, name, extra in results:
        print(('ok   ' if ok else 'FAIL ') + name + ('' if ok else f'  :: {extra}'))
    failed = sum(1 for r in results if not r[0])
    print(f'\n{len(results) - failed} passed, {failed} failed')
    sys.exit(1 if failed else 0)


asyncio.run(main())
