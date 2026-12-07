"""Browser tests for the Download page (#/download).

Checks which download and install buttons each kind of device sees, and the
"Install the web version" button on computers without a native app: it uses
the browser's saved install prompt when there is one, and shows the
browser-menu hint when there is not. Release details come from the GitHub API.

Run the site first (npm run dev), then:
    python3 tests/download_page_test.py [base_url] [chrome_path]
"""
import asyncio, sys
from playwright.async_api import async_playwright

BASE = sys.argv[1] if len(sys.argv) > 1 else 'http://localhost:3000/'
CHROME = sys.argv[2] if len(sys.argv) > 2 else None
results = []

DEVICES = {
    'android': ('Mozilla/5.0 (Linux; Android 14; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/133 Mobile Safari/537.36', 390),
    'iphone': ('Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1', 390),
    'windows': ('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/133 Safari/537.36', 1280),
    'mac': ('Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/133 Safari/537.36', 1280),
    'mac-safari': ('Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15', 1280),
    'linux': ('Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/133 Safari/537.36', 1280),
    'chromeos': ('Mozilla/5.0 (X11; CrOS x86_64 14541.0.0) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/133 Safari/537.36', 1280),
}
# Download buttons each device should see without opening anything.
VISIBLE = {
    'android': ['Bible-Quest-Android.apk'],
    'iphone': [],
    'windows': ['Bible-Quest-Windows-Setup.exe'],
    'mac': ['Bible-Quest-Android.apk', 'Bible-Quest-Windows-Setup.exe'],
    'mac-safari': ['Bible-Quest-Android.apk', 'Bible-Quest-Windows-Setup.exe'],
    'linux': ['Bible-Quest-Android.apk', 'Bible-Quest-Windows-Setup.exe'],
    'chromeos': ['Bible-Quest-Android.apk', 'Bible-Quest-Windows-Setup.exe'],
}
WEB_INSTALL = {'mac', 'mac-safari', 'linux', 'chromeos'}

# Stands in for Chrome's beforeinstallprompt event, which headless browsers never fire.
FAKE_PROMPT = """() => {
  const e = new Event('beforeinstallprompt', { cancelable: true });
  e.prompt = () => { window.__prompted = (window.__prompted || 0) + 1; };
  e.userChoice = Promise.resolve({ outcome: 'accepted' });
  window.dispatchEvent(e);
}"""


def check(name, cond, extra=''):
    results.append((bool(cond), name, extra))


async def open_page(browser, ua, width):
    ctx = await browser.new_context(user_agent=ua, viewport={'width': width, 'height': 844})
    page = await ctx.new_page()
    errors = []
    page.on('pageerror', lambda e: errors.append(str(e)))
    await page.goto(BASE + '#/download')
    await page.wait_for_selector('.download-card', state='attached')
    await page.wait_for_function("!document.querySelector('.download')?.textContent.includes('Loading the releases')")
    return ctx, page, errors


async def visible_downloads(page):
    out = []
    for a in await page.locator('.download-card a.btn').all():
        if await a.is_visible():
            out.append((await a.get_attribute('href')).rsplit('/', 1)[-1])
    return out


async def run(p):
    launch = {'executable_path': CHROME} if CHROME else {}
    browser = await p.chromium.launch(**launch)
    for tag, (ua, width) in DEVICES.items():
        ctx, page, errors = await open_page(browser, ua, width)
        shown = await visible_downloads(page)
        check(f'{tag}: download buttons shown {VISIBLE[tag]}', shown == VISIBLE[tag], shown)
        install = page.get_by_role('button', name='Install the web version')
        if tag in WEB_INSTALL:
            check(f'{tag}: offers Install the web version', await install.count() == 1)
        else:
            check(f'{tag}: no Install the web version button', not await install.count())
        if tag == 'iphone':
            check('iphone: keeps the Add to Home Screen note', 'Add to Home Screen' in await page.text_content('.download'))
        # GitHub allows 60 API calls an hour per address; past that the page says
        # so and its buttons still download the latest release.
        text = await page.text_content('.download')
        check(f'{tag}: shows the latest release (or the fallback note when GitHub is busy)',
              'Latest version' in text or 'Could not load the release details' in text)
        check(f'{tag}: no page errors', not errors, errors[:3])
        await ctx.close()

    # Without a saved prompt: the browser-menu hint (Safari gets its own wording).
    for tag, hint in [('linux', 'browser menu'), ('mac-safari', 'Add to Dock')]:
        ctx, page, _ = await open_page(browser, *DEVICES[tag])
        await page.get_by_role('button', name='Install the web version').click()
        await page.wait_for_selector('#toast:not([hidden]), .toast', timeout=5000)
        toast = await page.evaluate("[...document.querySelectorAll('#toast, .toast')].map(t => t.textContent).join(' ')")
        check(f'{tag}: no install prompt, so the button shows the hint', hint in toast, toast)
        await ctx.close()

    # With a saved prompt: the button calls it instead of showing the hint.
    ctx, page, _ = await open_page(browser, *DEVICES['chromeos'])
    await page.evaluate(FAKE_PROMPT)
    await page.get_by_role('button', name='Install the web version').click()
    await page.wait_for_function('window.__prompted === 1', timeout=5000)
    check('chromeos: button calls the saved install prompt', True)
    await ctx.close()

    # The welcome screen still has its Get the app card (only Profile lost it).
    ctx = await browser.new_context(viewport={'width': 390, 'height': 844})
    page = await ctx.new_page()
    await page.goto(BASE)
    await page.wait_for_selector('.welcome')
    check('welcome screen keeps the Get the app card', await page.locator('.welcome .app-downloads a[href="#/download"]').count() == 1)
    await ctx.close()
    await browser.close()


async def main():
    async with async_playwright() as p:
        await run(p)
    ok = sum(1 for r in results if r[0])
    for good, name, extra in results:
        print(('ok   ' if good else 'FAIL ') + name + ('' if good or not extra else f'  [{str(extra)[:300]}]'))
    print(f'\n{ok}/{len(results)} passed')
    sys.exit(0 if ok == len(results) else 1)


asyncio.run(main())
