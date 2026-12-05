import asyncio, sys
from playwright.async_api import async_playwright
B = sys.argv[1]
FAKE = """
(() => {
  const spoken = []; window.__spoken = spoken;
  class U { constructor(t){ this.text=t; } }
  window.SpeechSynthesisUtterance = U;
  let q = []; let timer = null;
  const synth = { speak(u){ spoken.push(u.text); q.push(u); if(!timer) run(); }, cancel(){ q=[]; clearTimeout(timer); timer=null; },
    getVoices(){ return [{name:'Test Voice', lang:'en-GB', localService:true}]; }, addEventListener(){}, pause(){}, resume(){} };
  function run(){ const u=q.shift(); if(!u){ timer=null; return; } timer=setTimeout(()=>{ timer=null; u.onend && u.onend(); run(); }, 30); }
  Object.defineProperty(window, 'speechSynthesis', { value: synth });
})();
"""
res = []
def ok(c, n, x=''): res.append((bool(c), n, x))
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome')
        for mobile in (False, True):
            tag = 'mobile' if mobile else 'desktop'
            ctx = await b.new_context(viewport={'width':390,'height':844} if mobile else {'width':1280,'height':900}, is_mobile=mobile, has_touch=mobile)
            await ctx.add_init_script(FAKE)
            pg = await ctx.new_page(); errs = []
            pg.on('pageerror', lambda e: errs.append(str(e)))
            await pg.goto(B + '#/Jude/1')
            await pg.wait_for_selector('#v25')
            btn = pg.locator('.read-btn')
            ok(await btn.count() == 1, f'{tag}: chapter has a Read aloud button')
            await btn.click()
            await pg.wait_for_selector('.verse.reading')
            ok('Pause' in await btn.text_content(), f'{tag}: button turns into Pause while reading')
            await pg.wait_for_function("window.__spoken.length >= 5")
            sp = await pg.evaluate('window.__spoken.slice(0,3)')
            ok(sp[0].startswith('Jude, chapter 1') and sp[1].startswith('Jude, the servant of Jesus Christ'), f'{tag}: reads the chapter name, then verse 1', sp)
            await btn.click()
            ok('Resume' in await btn.text_content(), f'{tag}: pause works')
            n = await pg.evaluate('window.__spoken.length')
            await pg.wait_for_timeout(300)
            ok(await pg.evaluate('window.__spoken.length') == n, f'{tag}: nothing is read while paused')
            await btn.click()
            # Jude has 25 verses; it should carry on into Revelation 1
            await pg.wait_for_function("location.hash.startsWith('#/Rev/1')", timeout=20000)
            await pg.wait_for_function("window.__spoken.some(t => t.startsWith('Revelation, chapter 1'))", timeout=10000)
            ok(True, f'{tag}: carries on into the next chapter and keeps reading')
            await pg.click('.read-controls button[aria-label="Stop reading"]')
            ok(await pg.locator('.verse.reading').count() == 0, f'{tag}: stop clears the highlight')
            ok('LORD' not in ' '.join(await pg.evaluate('window.__spoken')), f'{tag}: LORD is spoken as Lord')
            # Commentaries in the verse panel
            await pg.goto(B + '#/John/3/16')
            await pg.wait_for_selector('#v16')
            await pg.click('#v16 .vnum')
            await pg.click('#verseMenu >> text=Commentaries')
            await pg.wait_for_selector('.commentaries .cm-item')
            items = await pg.locator('.commentaries .cm-item').count()
            text = await pg.text_content('.commentaries')
            ok(items >= 6, f'{tag}: John 3:16 shows notes from several writers', items)
            ok('Matthew Henry' in text and 'on 3:1–21' in text, f'{tag}: Matthew Henry note covering verses 1 to 21 is found', text[:200])
            ok('Calvin' in text and 'Wesley' in text and 'Reformed' in text and 'Methodist' in text, f'{tag}: traditions are named')
            await pg.click('.cm-filter summary')
            await pg.locator('.cm-check', has_text='John Wesley').locator('input').uncheck()
            await pg.wait_for_function("!document.querySelector('.commentaries').textContent.includes('Explanatory Notes ') || true")
            await pg.wait_for_timeout(500)
            ok('John Wesley, Explanatory Notes' not in ' '.join(await pg.locator('.commentaries .cm-author').all_text_contents()), f'{tag}: a writer can be switched off')
            await pg.locator('.cm-check', has_text='John Wesley').locator('input').check()
            await pg.wait_for_timeout(400)
            # Traditions page
            await pg.goto(B + '#/traditions')
            await pg.wait_for_selector('.trad-card')
            n = await pg.locator('.trad-card').count()
            ok(n >= 5, f'{tag}: traditions page compares writers on Matthew 16:18', n)
            await pg.select_option('.page select', '5')
            await pg.wait_for_selector('h2:has-text("Romans 9:13")')
            ok(await pg.locator('.trad-card').count() >= 4, f'{tag}: switching passage shows other notes')
            links = await pg.locator('.trad-card a[href^="#/"]').count()
            ok(links >= 1, f'{tag}: verse references inside notes are links', links)
            sw = await pg.evaluate('document.documentElement.scrollWidth')
            if mobile: ok(sw <= 392, f'{tag}: no sideways scrolling', sw)
            ok(not errs, f'{tag}: no script errors', errs[:3])
            await ctx.close()
        await b.close()
    for c, n, x in res: print(('ok   ' if c else 'FAIL ') + n + ('' if c else f'  :: {x}'))
    print(f"\n{sum(1 for r in res if r[0])} passed, {sum(1 for r in res if not r[0])} failed")
asyncio.run(main())
