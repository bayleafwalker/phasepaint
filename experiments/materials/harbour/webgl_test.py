#!/usr/bin/env python3
"""Check a WebGL2 texture host against the exact RGBA room output."""
import hashlib
import json
import os
from pathlib import Path
import shutil
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parent
ORIGIN = 'https://harbour.invalid/'


def main():
    chrome = os.getenv('TEST_CHROME') or shutil.which('chromium')
    with sync_playwright() as runtime:
        browser = runtime.chromium.launch(executable_path=chrome)
        page = browser.new_page()
        files = {'index.html': 'text/html', 'harbour.mjs': 'text/javascript',
                 'webgl.mjs': 'text/javascript',
                 'packs/kipinakoski.harbour.gz': 'application/octet-stream'}
        def fixture(route):
            path = route.request.url.removeprefix(ORIGIN) or 'index.html'
            file = (ROOT / path).resolve()
            if ROOT not in file.parents or path not in files:
                route.abort()
            else:
                route.fulfill(content_type=files[path], body=file.read_bytes())
        page.route('**/*', fixture)
        page.goto(ORIGIN)
        result = page.evaluate("""async () => {
          const {openHarbour}=await import('./harbour.mjs')
          const {createWebGLHost}=await import('./webgl.mjs')
          const room=await openHarbour('kipinakoski',{damage:true})
          const canvas=document.createElement('canvas')
          document.body.append(canvas)
          const host=createWebGLHost(canvas,room)
          const hash=async bytes=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),
            n=>n.toString(16).padStart(2,'0')).join('')
          const rows=[]
          for (const [ms,branch] of [[450000,'tended'],[690000,'unattended'],[810000,'tended']]) {
            const expected=room.draw(ms,branch).slice()
            const submitted=host.draw(ms,branch)
            const readback=new Uint8Array(expected.length)
            host.gl.readPixels(0,0,room.width,room.height,host.gl.RGBA,host.gl.UNSIGNED_BYTE,readback)
            const flipped=new Uint8Array(readback.length)
            for(let y=0;y<room.height;y++)
              flipped.set(readback.subarray((room.height-y-1)*room.width*4,
                (room.height-y)*room.width*4),y*room.width*4)
            rows.push({ms,branch,submittedPixels:submitted.submittedPixels,uploads:submitted.uploads,
              expected:await hash(expected),readback:await hash(flipped)})
          }
          return {rows,full:room.width*room.height,rects:room.dirtyRects.length,
            renderer:host.gl.getParameter(host.gl.RENDERER)}
        }""")
        assert all(row['expected'] == row['readback'] for row in result['rows']), result
        assert result['rows'][0]['submittedPixels'] == result['full'], result
        assert all(row['submittedPixels'] < result['full'] for row in result['rows'][1:]), result
        print(json.dumps(result, indent=2))
        browser.close()


if __name__ == '__main__':
    main()
