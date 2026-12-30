#!/usr/bin/env python3
"""Compare the pinned external renderer with offline Chromium Canvas 2D pixel reads."""
import argparse
import json
import math
import os
from pathlib import Path
import random
import shutil
import statistics
import tempfile

import build

ROOT = build.ROOT

TIMES = {
    'talvisatama': [59_999, 60_000, 60_001, 60_275, 60_549, 60_550, 119_999, 120_000,
                   122_440, 138_000, 156_000, 180_251, 180_252, 200_000, 600_000,
                   600_475, 600_950, 690_000, 840_001, 840_475, 840_950, 138_000],
    'kipinakoski': [149_999, 150_000, 150_780, 152_700, 154_100, 157_199, 157_200,
                    209_999, 210_000, 449_999, 450_000, 450_001, 458_000, 475_000,
                    690_000, 810_000, 899_999, 900_000, 907_500, 935_999, 936_000, 690_000]
}


def schedule(name, full):
    times = [-1, 0, 1, 41, 42, 23_999, 24_000, *TIMES[name], 959_999, 960_000,
             -270_000, 9_600_690_000, 2**53-1, -(2**53-1), 0]
    if full:
        base = 120_000 if name == 'talvisatama' else 450_000
        # The first integer millisecond in each local tick, through a moving front.
        times.extend(base + (i*1000+23)//24 for i in range(576))
        times.extend(random.Random(733).sample(range(960_000), 48))
    return times


def profile(times):
    ordered = sorted(times)
    return dict(n=len(times), median=round(statistics.median(ordered), 3),
                p95=round(ordered[math.ceil(0.95 * len(times))-1], 3))


def fixtures(page):
    # The imaginary HTTPS origin is fully intercepted and never resolves.
    origin = 'https://harbour.invalid/'
    files = {'harbour.mjs': 'text/javascript', **{
        f'packs/{name}.harbour.gz': 'application/octet-stream' for name in build.ART}}
    requests = []

    def fixture(route):
        path = route.request.url.removeprefix(origin)
        requests.append(path)
        if path in files:
            route.fulfill(content_type=files[path], body=(ROOT / path).read_bytes())
        elif not path:
            route.fulfill(content_type='text/html', body='<!doctype html><canvas></canvas>')
        else:
            route.abort()

    page.route('**/*', fixture)
    page.goto(origin)
    return requests


def check_page(page, name, rows, colors='sequential', damage=False, patch_rows=False, pair=False):
    requests = fixtures(page)
    opened = page.evaluate("""async ({name,colors,damage,patchRows}) => {
      const {openHarbour}=await import('./harbour.mjs')
      const start=performance.now()
      const reader=await openHarbour(name,{colors,damage,patchRows})
      const ms=performance.now()-start
      const canvas=document.querySelector('canvas')
      canvas.width=reader.width
      canvas.height=reader.height
      const context=canvas.getContext('2d',{alpha:false,willReadFrequently:true})
      const image=new ImageData(reader.draw(0),reader.width,reader.height)
      window.rig={reader,context,image}
      return {ms,branches:reader.branches,duration:reader.durationMs,
              width:reader.width,height:reader.height}
    }""", dict(name=name, colors=colors, damage=damage, patchRows=patch_rows))
    expected = [rows[0][1], rows[1][1]]
    assert (opened['branches'], opened['duration'], opened['width'], opened['height']) == (
        expected, 960_000, 1720, 720)
    assert requests == ['', 'harbour.mjs', f'packs/{name}.harbour.gz'], requests
    page.context.set_offline(True)
    result = page.evaluate("""async ({rows,pair}) => {
      const {reader,context,image}=window.rig
      const {draw,width,height,dirtyRects}=reader
      let initial=true
      function put(){
        if (initial || !dirtyRects) context.putImageData(image,0,0)
        else for (const {x,y,width,height} of dirtyRects)
          context.putImageData(image,0,0,x,y,width,height)
        initial=false
      }
      const hash=async b=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',b)),
                                     n=>n.toString(16).padStart(2,'0')).join('')
      const failures=[], samples=[]
      const outputs=pair ? [new Uint8ClampedArray(image.data.length),new Uint8ClampedArray(image.data.length)] : []
      let prepared
      // Each draw must restore all pixels, even if a caller modified the result.
      draw(0).fill(0)
      for (const [ms,branch,sha] of rows) {
        const start=performance.now()
        if (pair && prepared!==ms) {
          reader.drawPair(ms,...outputs)
          prepared=ms
        }
        const pixels=pair ? outputs[reader.branches.indexOf(branch)] : draw(ms,branch)
        samples.push(performance.now()-start)
        if (pixels!==image.data) image.data.set(pixels)
        put()
        const out=context.getImageData(0,0,width,height).data
        if (await hash(out)!==sha) failures.push([ms,branch])
      }
      const times=[]
      for(let i=0;i<180;i++){
        const ms=(reader.branches[0]==='crossing'?128000:450000)+Math.floor(i*1000/24)
        const t=performance.now()
        const pixels=draw(ms)
        if(pixels!==image.data)image.data.set(pixels)
        put()
        times.push(performance.now()-t)
      }
      return {failures,samples,times}
    }""", dict(rows=rows, pair=pair))
    assert requests == ['', 'harbour.mjs', f'packs/{name}.harbour.gz'], requests
    page.close()
    return dict(scene=name, checked=len(rows), failures=result['failures'],
                openMs=round(opened['ms'], 2), referenceDrawMs=profile([r[3] for r in rows]),
                jsDrawMs=profile(result['samples']), jsDrawAndPutMs=profile(result['times'][20:]))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--source', required=True, type=Path, help='Pinned Listening Room root')
    parser.add_argument('--chrome', default=os.environ.get('TEST_CHROME') or shutil.which('chromium'))
    parser.add_argument('--only', choices=build.ART)
    parser.add_argument('--full', action='store_true', help='Exercise all 576 local ticks and random seeks')
    parser.add_argument('--output', type=Path, help='Optional report JSON')
    parser.add_argument('--colors', choices=('sequential', 'merged'), default='sequential')
    parser.add_argument('--damage', action='store_true', help='Use conservative dirty rectangles when available')
    parser.add_argument('--patch-rows', action='store_true', help='Evaluate propagating patches by row')
    parser.add_argument('--pair', action='store_true', help='Sample both histories from one pass over their shared layers')
    args = parser.parse_args()
    from playwright.sync_api import sync_playwright
    results = []
    with tempfile.TemporaryDirectory(prefix='phasepaint-harbour-') as tmp:
        with sync_playwright() as browser_api:
            browser = browser_api.chromium.launch(executable_path=args.chrome)
            version = browser.version
            for name in [args.only] if args.only else build.ART:
                times = schedule(name, args.full)
                print(f'{name} • {2*len(times)} cross-checks', flush=True)
                target = Path(tmp) / 'oracle.json'
                build.run(args.source, name, 'check', target, *times)
                rows = json.loads(target.read_text())
                result = check_page(browser.new_page(), name, rows, args.colors, args.damage, args.patch_rows, args.pair)
                print(json.dumps(result), flush=True)
                results.append(result)
            browser.close()
    if args.output:
        args.output.write_text(json.dumps(dict(chromium=version, colors=args.colors, damage=args.damage,
                                              patchRows=args.patch_rows, pair=args.pair, scenes=results), indent=2)+'\n')
    if any(row['failures'] for row in results):
        raise SystemExit('Mismatch between the browser and the reference')


if __name__ == '__main__':
    main()
