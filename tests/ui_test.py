"""Browser tests for KJV Word Explorer.

Needs: Python 3, Playwright (pip install playwright) and a Chromium or Chrome.
Run the site first (npm run dev), then:
    python3 tests/ui_test.py [base_url] [chrome_path]
"""
import asyncio, json, sys
from playwright.async_api import async_playwright

BASE = sys.argv[1] if len(sys.argv) > 1 else 'http://localhost:3000/'
CHROME = sys.argv[2] if len(sys.argv) > 2 else None
results = []


def check(name, cond, extra=''):
    results.append((bool(cond), name, extra))


async def study_text(page):
    await page.wait_for_selector('#studyRoot .sec, #studyRoot .status', timeout=15000)
    return await page.text_content('#studyRoot')


async def open_word(page, ref, word, nth=0):
    await page.goto(BASE + '#/' + ref)
    await page.wait_for_selector('.verse .w')
    v = ref.split('/')[-1]
    await page.locator(f'#v{v} .w', has_text=word).nth(nth).click()
    return await study_text(page)


async def desktop(browser):
    ctx = await browser.new_context(viewport={'width': 1400, 'height': 900}, permissions=['clipboard-read', 'clipboard-write'], accept_downloads=True)
    page = await ctx.new_page()
    errors = []
    page.on('pageerror', lambda e: errors.append(str(e)))
    page.on('console', lambda m: errors.append(m.text) if m.type == 'error' else None)
    page.on('response', lambda r: errors.append(f'{r.status} {r.url}') if r.status >= 400 else None)

    await page.goto(BASE + '#/Gen/1')
    await page.wait_for_selector('#v31')
    check('opens at Genesis 1 with 31 verses', page.url.endswith('#/Gen/1') and await page.locator('.verse').count() == 31, page.url)
    v9 = await page.text_content('#v9 .vtext')
    check('Genesis 1:9 is complete (and it was so)', v9.strip().endswith('and it was so.'), v9)

    # Hover preview
    await page.locator('#v1 .w', has_text='beginning').hover()
    await page.wait_for_function("!document.getElementById('popover').hidden && document.getElementById('popover').textContent.includes('H7225')", timeout=10000)
    pop = await page.text_content('#popover')
    check('hover shows Hebrew, Strong\'s number and meaning', 'H7225' in pop and 'Hebrew' in pop and 'Meaning' in pop, pop[:200])
    box = await page.locator('#popover').bounding_box()
    wbox = await page.locator('#v1 .w', has_text='beginning').bounding_box()
    check('popover sits next to the word without covering it', box['y'] >= wbox['y'] + wbox['height'] - 1 or box['y'] + box['height'] <= wbox['y'] + 1, (box, wbox))
    await page.mouse.move(5, 500)
    await page.wait_for_timeout(200)
    check('popover hides when the pointer leaves', await page.locator('#popover').is_hidden())

    # Word study
    t = await open_word(page, 'Gen/1/1', 'created')
    check('word study: created = H1254 bara, verb, Qal perfect', all(x in t for x in ['H1254', 'ba.Ra', 'Verb', 'Qal', 'Perfect']), t[:300])
    check('word study separates lexical, contextual and theological', all(x in t for x in ['Lexical meaning', 'Contextual meaning', 'Theological interpretation']))
    check('word study shows sense chosen for the verse', 'Sense in this verse: to create' in t)
    check('word study shows KJV renderings, root and occurrences', all(x in t for x in ['Other KJV renderings', 'Root and related words', 'Occurrences in the KJV']))
    first_items = await page.locator('#studyRoot .orig .sid').all_text_contents()
    check('main word listed before the object marker', first_items[:2] == ['H1254', 'H853'], first_items)
    await page.click('#studyRoot details summary')
    await page.wait_for_selector('#studyRoot details ol.occ li a', timeout=15000)
    check('occurrence list loads verses', await page.locator('#studyRoot details ol.occ li').count() >= 40)

    t = await open_word(page, 'Gen/1/1', 'earth')
    check('Genesis 1:1 "earth" is linked (H776)', 'H776' in t)

    # Same English word, different originals
    t1 = await open_word(page, 'Deut/6/5', 'love')
    t2 = await open_word(page, 'John/3/16', 'loved')
    t3 = await open_word(page, 'John/21/17', 'lovest')
    check('"love" maps to different words: H157, G25, G5368', 'H157' in t1 and 'G25' in t2 and 'G5368' in t3)
    check('Greek grammar from Robinson parsing', 'V-AAI-3S' in t2, t2[:400])

    # Supplied word and Aramaic
    t = await open_word(page, 'Gen/1/2', 'was', 1)
    check('italic supplied word explains there is no original word', 'supplied by the KJV translators' in t, t[:200])
    t = await open_word(page, 'Dan/2/4', 'live')
    check('Daniel 2:4 word shown as Aramaic', 'Aramaic' in t, t[:250])

    # An unresolved occurrence is flagged, not guessed
    ref = await page.evaluate("""async () => {
      for (const [b, n] of [['Gen', 50], ['Exod', 40], ['Lev', 27]]) for (let c = 1; c <= n; c++) {
        const ch = (await (await fetch(`data/text/KJV/${b}.json`)).json())[c - 1];
        for (let v = 0; v < ch.length; v++) for (let i = 0; i < ch[v].w.length; i++) {
          const t = ch[v].w[i]; if (typeof t === 'string' || t[1] < 0) continue;
          if (ch[v].l[t[1]].q === 'a') return [b, c, v + 1, i];
        }
      }
      return null;
    }""")
    if ref:
        await page.goto(BASE + f'#/{ref[0]}/{ref[1]}/{ref[2]}')
        await page.wait_for_selector('.verse .w')
        await page.locator(f'#v{ref[2]} .w[data-t="{ref[3]}"]').click()
        t = await study_text(page)
        check('unresolved occurrence shows a warning and no verse grammar', 'not verified' in t and 'Not available for this occurrence' in t, ref)
    else:
        check('found an unresolved occurrence to test', False)

    # Corrections are visible
    t = await open_word(page, 'Acts/25/12', 'Cæsar')
    check('corrected word explains the correction', 'Text correction' in t and 'eBible' in t)

    # Verse menu: bookmark, highlight, note, copy
    await page.goto(BASE + '#/John/3/16')
    await page.wait_for_selector('#v16')
    await page.click('#v16 .vnum')
    await page.click('#verseMenu >> text=Bookmark')
    await page.click('#v16 .vnum')
    await page.click('#verseMenu .colors button >> nth=0')
    await page.click('#v16 .vnum')
    await page.click('#verseMenu >> text=Note')
    await page.fill('dialog textarea', 'God so loved the world')
    await page.click('dialog >> text=Save note')
    await page.click('#v16 .vnum')
    await page.click('#verseMenu >> text=Copy')
    await page.wait_for_timeout(300)
    clip = await page.evaluate('navigator.clipboard.readText()')
    check('copy gives reference and exact text', clip.startswith('John 3:16 For God so loved the world') and clip.endswith('(KJV)'), clip)
    marks = await page.text_content('#v16 .vmarks')
    bg = await page.eval_on_selector('#v16 .vtext', 'e => e.style.background')
    check('bookmark, note and highlight shown on the verse', '🔖' in marks and '📝' in marks and bg != '', (marks, bg))
    await page.reload()
    await page.wait_for_selector('#v16')
    check('personal data survives a reload', '🔖' in await page.text_content('#v16 .vmarks'))

    # Navigation
    await page.goto(BASE + '#/Gen/50')
    await page.wait_for_selector('#v26')
    await page.click('.pager .btn-primary')
    await page.wait_for_function("location.hash === '#/Exod/1'")
    check('next chapter crosses into the next book', True)
    await page.goto(BASE + '#/Rev/22')
    await page.wait_for_selector('#v21')
    check('next is disabled at Revelation 22', await page.is_disabled('.pager .btn-primary'))
    await page.select_option('#bookSelect', 'Ps')
    await page.wait_for_function("location.hash === '#/Ps/1'")
    await page.select_option('#chapterSelect', '119')
    await page.wait_for_function("location.hash === '#/Ps/119'")
    await page.wait_for_selector('#v176')
    check('Psalm 119 shows acrostic headings', 'ALEPH' in await page.text_content('#v1 .superscription'))
    await page.goto(BASE + '#/Ps/3')
    await page.wait_for_selector('#v1')
    check('Psalm title shown above verse 1', 'A Psalm of David' in await page.text_content('#v1 .superscription'))
    await page.evaluate('document.activeElement.blur()')
    await page.keyboard.press('ArrowRight')
    await page.wait_for_function("location.hash === '#/Ps/4'")
    check('arrow keys change chapter', True)

    # Search
    async def search(q):
        await page.evaluate("document.querySelectorAll('.results').forEach(r => r.remove())")
        await page.fill('#searchBox', q)
        await page.press('#searchBox', 'Enter')
        await page.wait_for_function("document.querySelector('.view-head h1')?.textContent === 'Search'")
    await search('"in the beginning"')
    await page.wait_for_selector('.results li')
    n = await page.locator('.results li').count()
    check('phrase search finds Gen 1:1 and John 1:1', n >= 2 and 'Genesis 1:1' in await page.text_content('.results') and 'John 1:1' in await page.text_content('.results'), n)
    check('matches are highlighted', await page.locator('.results mark').count() >= 2)
    await search('caesar')
    await page.wait_for_selector('.results li')
    check('search "caesar" finds Cæsar', 'Cæsar' in await page.text_content('.results'))
    await search('Rom 8:28-30')
    await page.wait_for_selector('.results li')
    check('passage search lists a range', await page.locator('.results li').count() == 3)
    await search('H7225')
    await page.wait_for_selector('.results li')
    check("Strong's search lists verses", await page.locator('.results li').count() > 20)
    await page.fill('#searchBox', 'jn 3:16')
    await page.press('#searchBox', 'Enter')
    await page.wait_for_function("location.hash === '#/John/3/16'")
    check('reference search opens the verse', True)

    # Dictionaries
    await page.goto(BASE + '#/dictionary')
    await page.fill('input[type=search] >> nth=1', 'Abraham')
    await page.click('.results a >> text=Abraham')
    await page.wait_for_selector('.dict-body a.ref')
    check('Bible dictionary entry with scripture links', 'Abraham' in await page.text_content('.view-head h1'))
    await page.click('.dict-body a.ref >> nth=0')
    await page.wait_for_selector('.verse.target')
    check('dictionary scripture link opens the verse', True)
    await page.goto(BASE + '#/lexicon')
    await page.fill('input[type=search] >> nth=1', 'love')
    await page.wait_for_selector('.results li')
    check('original-language dictionary finds G25 for love', 'G0025' in await page.text_content('.results'))
    await page.goto(BASE + '#/lexicon/G0025')
    await page.wait_for_selector('.prose .sec')
    lt = await page.text_content('.prose')
    check('lexicon page: definition, renderings, occurrences', all(x in lt for x in ['agapaō', 'Definition', 'KJV renderings', 'Occurrences']))

    # Compare, plans, collections, saved studies
    await page.goto(BASE + '#/compare')
    await page.fill('.filters input', 'Gen 1:1-3')
    await page.click('.filters >> text=Add')
    await page.wait_for_selector('.compare-grid .card .il')
    check('comparison shows verses with original text', await page.locator('.compare-grid .card').count() >= 3)
    await page.goto(BASE + '#/plans')
    await page.click('.results li:has-text("New Testament in 90 days") button')
    await page.wait_for_selector('.plan-day')
    check('reading plan starts at Matthew', 'Matthew 1' in await page.text_content('.plan-day'))
    await page.click('.plan-day input >> nth=0')
    await page.wait_for_selector('.progress > div')
    w = await page.eval_on_selector('.progress > div', 'e => e.style.width')
    check('plan progress recorded', w not in ('', '0%'), w)

    await open_word(page, 'Gen/1/1', 'God')
    await page.click('#studyRoot >> text=Save word study')
    await page.click('#studyRoot >> text=Add to collection')
    await page.fill('dialog input[type=text]', 'Creation words')
    await page.click('dialog >> text=Create and add')
    await page.click('dialog >> text=Done')
    await page.click('#left [role=tab] >> text=My study')
    lt = await page.text_content('#left')
    check('saved study and collection listed', 'Creation words' in lt and 'H430' in lt)
    await page.click('#left a:has-text("Creation words")')
    await page.wait_for_selector('.results li')
    check('collection page lists the study', 'Word study' in await page.text_content('.results'))

    # Backup
    await page.click('#left [role=tab] >> text=Tools')
    async with page.expect_download() as dl:
        await page.click('#left >> text=Export backup')
    path = await (await dl.value).path()
    data = json.load(open(path))
    check('backup contains bookmarks, notes and studies', data['data']['bookmarks'] and data['data']['notes'] and data['data']['studies'])

    # Settings
    before = await page.evaluate("getComputedStyle(document.documentElement).getPropertyValue('--read-size')")
    await page.click('#fontUp')
    after = await page.evaluate("getComputedStyle(document.documentElement).getPropertyValue('--read-size')")
    check('font size control', before != after, (before, after))
    await page.click('#themeBtn')
    dark = await page.evaluate("document.documentElement.classList.contains('dark')")
    await page.reload()
    await page.wait_for_selector('.side')
    check('theme choice persists', dark == await page.evaluate("document.documentElement.classList.contains('dark')"))
    await page.goto(BASE + '#/Gen/1')
    await page.wait_for_selector('#v1')
    await page.check('.reader-opts input')
    await page.wait_for_selector('#v1 .interlinear .il')
    check('interlinear shows Hebrew under each verse', await page.locator('#v1 .il').count() == 7)
    await page.uncheck('.reader-opts input')
    await page.goto(BASE + '#/about')
    await page.wait_for_selector('.prose table')
    check('about page lists sources and licences', 'CC BY 4.0' in await page.text_content('.prose'))
    await page.screenshot(path='desktop.png')
    check('no console errors or failed requests (desktop)', not errors, errors[:5])
    await ctx.close()


async def mobile(browser):
    ctx = await browser.new_context(viewport={'width': 390, 'height': 844}, has_touch=True, is_mobile=True)
    page = await ctx.new_page()
    errors = []
    page.on('pageerror', lambda e: errors.append(str(e)))
    await page.goto(BASE + '#/John/1')
    await page.wait_for_selector('#v1 .w')
    sw = await page.evaluate('document.documentElement.scrollWidth')
    check('no horizontal scrolling at 390px', sw <= 390, sw)
    await page.locator('#v1 .w', has_text='Word').first.tap()
    await page.wait_for_selector('#right.open #studyRoot .sec')
    check('tap opens the word study as a bottom sheet', 'G3056' in await page.text_content('#studyRoot'))
    check('no hover popover on touch', await page.locator('#popover').is_hidden())
    await page.screenshot(path='mobile-study.png')
    await page.tap('#closeStudy')
    await page.wait_for_timeout(300)
    check('sheet closes', not await page.locator('#right').evaluate("e => e.classList.contains('open')"))
    await page.tap('#menuBtn')
    await page.wait_for_selector('#left.open')
    await page.tap('#left .book-grid button:has-text("Romans")')
    await page.tap('#left .chapter-grid button:has-text("8")')
    await page.wait_for_function("location.hash === '#/Rom/8'")
    check('drawer navigation works on mobile', not await page.locator('#left').evaluate("e => e.classList.contains('open')"))
    await page.screenshot(path='mobile-reader.png')
    check('no errors (mobile)', not errors, errors[:3])
    await ctx.close()


async def failures(browser):
    ctx = await browser.new_context()
    page = await ctx.new_page()
    await page.route('**/data/text/KJV/Gen.json', lambda r: r.fulfill(status=500, body='x'))
    await page.goto(BASE + '#/Gen/1')
    await page.wait_for_selector('.error-box')
    check('failed chapter load shows an error with retry', 'HTTP 500' in await page.text_content('.error-box'))
    await page.unroute('**/data/text/KJV/Gen.json')
    await page.click('.error-box button')
    await page.wait_for_selector('#v31')
    check('retry recovers', True)
    await ctx.close()


async def main():
    async with async_playwright() as p:
        browser = await p.chromium.launch(executable_path=CHROME, args=['--no-sandbox']) if CHROME else await p.chromium.launch()
        for fn in (desktop, mobile, failures):
            try:
                await fn(browser)
            except Exception as e:
                check(f'{fn.__name__} ran to the end', False, repr(e)[:300])
        await browser.close()
    for ok, name, extra in results:
        print(('ok   ' if ok else 'FAIL ') + name + ('' if ok or not extra else f'  -> {extra}'))
    failed = sum(not ok for ok, _, _ in results)
    print(f'\n{len(results) - failed} passed, {failed} failed')
    sys.exit(1 if failed else 0)

asyncio.run(main())
