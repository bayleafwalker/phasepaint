#!/usr/bin/env python3
"""Exercise the local comparator in desktop and narrow Chromium viewports."""
import os
from pathlib import Path
import shutil
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parent
ORIGIN = 'https://harbour.invalid/'
MIME = {'.html': 'text/html', '.css': 'text/css', '.mjs': 'text/javascript', '.gz': 'application/octet-stream'}


def trial(browser, size):
    page = browser.new_page(viewport=size, reduced_motion='reduce')
    errors = []
    calls = []
    disconnected = False

    def fixture(route):
        path = route.request.url.removeprefix(ORIGIN) or 'index.html'
        file = (ROOT / path).resolve()
        calls.append(path)
        if disconnected:
            route.abort()
        elif ROOT not in file.parents or file.suffix not in MIME or not file.is_file():
            route.abort()
        else:
            route.fulfill(content_type=MIME[file.suffix], body=file.read_bytes())

    page.on('pageerror', lambda error: errors.append(str(error)))
    page.route('**/*', fixture)
    page.goto(ORIGIN)
    page.locator('#play').wait_for()
    page.wait_for_function('document.getElementById("message").hidden')
    assert page.locator('#count').text_content() == '81,910 pixels differ'
    assert page.locator('#play').text_content() == 'Play'
    assert not page.evaluate('document.documentElement.scrollWidth>innerWidth')
    assert len(calls) == 5, calls
    assert sum(c.endswith('.gz') for c in calls) == 1
    page.context.set_offline(True)
    disconnected = True
    page.get_by_text('Mark changes').click()
    assert page.locator('#diff').is_visible()
    highlights = page.locator('#diff').evaluate("""canvas => {
      const {width,height}=canvas
      const pixels=canvas.getContext('2d').getImageData(0,0,width,height).data
      let n=0
      for (const word of new Uint32Array(pixels.buffer)) if (word===0xff89cbff) n++
      return n
    }""")
    assert highlights == 81_910, highlights
    assert page.locator('#split').is_disabled()
    page.locator('#second').click()
    assert page.locator('#split').input_value() == '0'
    page.locator('#split').press('ArrowRight')
    assert page.locator('#split').input_value() == '1'
    page.locator('#first').click()
    assert page.locator('#split').input_value() == '100'
    page.locator('#middle').click()
    assert page.locator('#split').input_value() == '50'
    page.get_by_text('03:20 · Still water').click()
    assert page.locator('#count').text_content() == 'Identical pixels'
    page.get_by_text('11:30 · Windows').click()
    assert page.locator('#count').text_content() == '14,752 pixels differ'
    page.locator('#seek').press('ArrowRight')
    assert page.locator('#seek').input_value() == '691000'
    page.locator('#seek').press('Shift+ArrowLeft')
    assert page.locator('#seek').input_value() == '690999'
    page.locator('#play').click()
    page.wait_for_function('Number(document.getElementById("seek").value)>691100')
    page.locator('#play').click()
    assert page.locator('#mark').is_enabled()
    assert len(calls) == 5, calls
    page.get_by_text('Talvisatama').click()
    assert len(calls) == 5
    page.get_by_text('Kipinäkoski').click()
    page.wait_for_function('document.getElementById("warning").textContent.length > 0')
    page.get_by_text('02:18 · Wake').click()
    assert page.locator('#count').text_content() == '81,910 pixels differ'
    page.context.set_offline(False)
    disconnected = False
    page.get_by_text('Kipinäkoski').click()
    page.wait_for_function('document.getElementById("message").hidden')
    assert page.locator('#count').text_content() == '78,241 pixels differ'
    assert page.locator('#split').input_value() == '74'
    page.get_by_text('07:29 · Before the log').click()
    assert page.locator('#count').text_content() == 'Identical pixels'
    page.get_by_text('07:55 · New log').click()
    assert page.locator('#count').text_content() == '77,482 pixels differ'
    assert not page.evaluate('document.documentElement.scrollWidth>innerWidth')
    assert len(calls) == 7 and calls[-1] == 'packs/kipinakoski.harbour.gz', calls
    assert not errors, errors
    page.close()
    print('Passed', size)


if __name__ == '__main__':
    with sync_playwright() as runtime:
        chrome = os.getenv('TEST_CHROME') or shutil.which('chromium')
        browser = runtime.chromium.launch(executable_path=chrome)
        for size in [dict(width=1360, height=920), dict(width=360, height=800)]:
            trial(browser, size)
        browser.close()
