#!/usr/bin/env python3
"""Check that the public room consumes conservative dirty rectangles."""
import os
from pathlib import Path
import shutil

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parent
ORIGIN = 'https://harbour.invalid/'
MIME = {'.html': 'text/html', '.css': 'text/css', '.mjs': 'text/javascript', '.gz': 'application/octet-stream'}


def main():
    with sync_playwright() as runtime:
        browser = runtime.chromium.launch(executable_path=os.getenv('TEST_CHROME') or shutil.which('chromium'))
        page = browser.new_page(viewport={'width': 1200, 'height': 800})
        def fixture(route):
            path = route.request.url.removeprefix(ORIGIN) or 'index.html'
            file = (ROOT / path).resolve()
            if ROOT not in file.parents or file.suffix not in MIME or not file.is_file():
                route.abort()
            else:
                route.fulfill(content_type=MIME[file.suffix], body=file.read_bytes())
        page.route('**/*', fixture)
        page.goto(ORIGIN)
        page.wait_for_function('document.getElementById("message").hidden')
        page.evaluate("""() => {
          window.submitted = {left: 0, right: 0, calls: {left: 0, right: 0}}
          for (const canvas of [document.getElementById('left'), document.getElementById('right')]) {
            const context = canvas.getContext('2d')
            const put = context.putImageData.bind(context)
            const name = canvas.id
            context.putImageData = function(image, dx, dy, sx, sy, sw, sh) {
              window.submitted[name] += (sw === undefined ? image.width * image.height : sw * sh)
              window.submitted.calls[name]++
              return sw === undefined ? put(image, dx, dy) : put(image, dx, dy, sx, sy, sw, sh)
            }
          }
        }""")
        page.locator('button[data-room="kipinakoski"]').click()
        page.get_by_role('heading', name='What if nobody tended the fire?').wait_for()
        assert page.evaluate('document.getElementById("message").hidden')
        assert page.locator('#count').text_content() == '78,241 pixels differ', page.locator('#count').text_content()
        started = int(page.locator('#seek').input_value())
        page.locator('#play').click()
        page.wait_for_timeout(1200)
        assert int(page.locator('#seek').input_value()) > started
        page.locator('#play').click()
        result = page.evaluate('window.submitted')
        full = 1720 * 720
        frames = (result['calls']['left'] - 2) // 12 + 1
        assert result['left'] < full * frames * .6 and result['right'] < full * frames * .6, result
        assert result['left'] > 0 and result['right'] > 0, result
        assert result['calls']['left'] > 12 and result['calls']['right'] > 12, result
        print({'submitted': result, 'estimatedFrames': frames, 'fullFramePixels': full, 'dirtyPixels': 576512,
               'submittedFraction': result['left'] / (full * frames)})
        browser.close()


if __name__ == '__main__':
    main()
