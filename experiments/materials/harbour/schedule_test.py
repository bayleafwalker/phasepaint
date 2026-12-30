#!/usr/bin/env python3
"""Replay a controlled clock against the real comparator and a prior viewer."""
import argparse
import json
import os
from pathlib import Path
import shutil

from playwright.sync_api import sync_playwright

from viewer_test import MIME, ORIGIN, ROOT


CLOCK = """()=>{
  let time=0, serial=0
  const pending=new Map()
  const stats={timers:0,animationFrames:0,left:0,right:0,diff:0}
  const queue=(name,at,run)=>{pending.set(++serial,{name,at,run});return serial}
  const refresh=1000/60
  window.setTimeout=(fn,delay,...args)=>queue('timers',time+Math.max(1,delay),()=>fn(...args))
  window.clearTimeout=id=>pending.delete(id)
  window.requestAnimationFrame=fn=>queue('animationFrames',(Math.floor(time/refresh+1e-8)+1)*refresh,()=>fn(time))
  window.cancelAnimationFrame=window.clearTimeout
  Object.defineProperty(performance,'now',{value:()=>time})
  const put=CanvasRenderingContext2D.prototype.putImageData
  CanvasRenderingContext2D.prototype.putImageData=function(...args){
    if (Object.hasOwn(stats,this.canvas.id)) stats[this.canvas.id]++
    return put.apply(this,args)
  }
  window.paintClock={
    advance(delay){
      for (const key of Object.keys(stats)) stats[key]=0
      const end=time+delay
      for (;;) {
        const [id,job]=Array.from(pending).sort((a,b)=>a[1].at-b[1].at)[0]??[]
        if (!job || job.at>end+1e-8) break
        pending.delete(id)
        time=job.at
        stats[job.name]++
        job.run()
      }
      time=end
      return {...stats,pending:pending.size,ms:Number(document.getElementById('seek').value)}
    }
  }
}"""


def run(browser, control=None):
    page = browser.new_page(viewport=dict(width=1200, height=800), reduced_motion='reduce')
    calls = []
    errors = []
    page.on('pageerror', lambda error: errors.append(str(error)))

    def fixture(route):
        path = route.request.url.removeprefix(ORIGIN) or 'index.html'
        calls.append(path)
        file = (ROOT / path).resolve()
        if ROOT not in file.parents or file.suffix not in MIME or not file.is_file():
            return route.abort()
        if control and path == 'viewer.mjs':
            file = control
        route.fulfill(content_type=MIME[(ROOT / path).suffix], body=file.read_bytes())

    page.route('**/*', fixture)
    page.goto(ORIGIN)
    page.wait_for_function('document.getElementById("message").hidden', polling=50)
    page.evaluate(CLOCK)
    page.context.set_offline(True)
    click = lambda name: page.evaluate("(id)=>document.getElementById(id).click()", name)

    def advance(delay):
        return page.evaluate('n=>window.paintClock.advance(n)', delay)

    def wait_for_stage(visible):
        page.evaluate("""visible=>new Promise(resolve=>{
          const observer=new IntersectionObserver(([entry])=>{
            if (entry.isIntersecting!==visible) return
            observer.disconnect()
            resolve()
          })
          observer.observe(document.querySelector('.stage'))
        })""", visible)

    wait_for_stage(True)
    idle = advance(8*60*60*1000)
    assert tuple(idle.values()) == (0, 0, 0, 0, 0, 0, 138_000), idle
    click('first')
    click('play')
    one_side = advance(1000)
    assert one_side['left'] >= 23
    assert one_side['right'] == (one_side['left'] if control else 0)
    click('middle')
    split = advance(1000)
    assert split['left'] == split['right'] >= 23
    assert not split['diff']

    page.evaluate("""() => {
      const spacer=document.createElement('div')
      spacer.style.height='200vh'
      document.body.append(spacer)
      window.scrollTo(0,document.documentElement.scrollHeight)
    }""")
    wait_for_stage(False)
    elapsed = 1000 if control else 8*60*60*1000 + 12_345
    outside = advance(elapsed)
    if not control:
        assert tuple(outside.values()) == (0, 0, 0, 0, 0, 0, split['ms']), outside
        page.evaluate('window.scrollTo(0,0)')
        wait_for_stage(True)
        reopened = advance(1000)
        expected = (split['ms'] + elapsed + 1000) % 960_000
        assert abs(reopened['ms']-expected) <= 42, (reopened, expected)
        assert reopened['left'] == reopened['right'] >= 23
        click('play')
        click('mark')
        assert page.locator('#diff').is_visible()
    else:
        assert outside['animationFrames'] >= 59 and outside['left'] >= 23
        reopened = None
    assert not errors, errors
    assert calls == ['index.html', 'viewer.css', 'viewer.mjs', 'harbour.mjs',
                     'packs/talvisatama.harbour.gz'], calls
    page.close()
    return dict(idle8h=idle, oneSide1s=one_side, split1s=split, outsideLogicalMs=elapsed,
                outside=outside, resumed1s=reopened, requests=calls)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--chrome', default=os.environ.get('TEST_CHROME') or shutil.which('chromium'))
    parser.add_argument('--control', type=Path, help='Optional viewer.mjs from materials tip 8d930c5')
    parser.add_argument('--output', type=Path)
    args = parser.parse_args()
    with sync_playwright() as runtime:
        browser = runtime.chromium.launch(executable_path=args.chrome)
        report = dict(chromium=browser.version, current=run(browser))
        if args.control:
            report['prior'] = run(browser, args.control)
    data = json.dumps(report, indent=2)+'\n'
    if args.output:
        args.output.write_text(data)
    print(data, end='')


if __name__ == '__main__':
    main()
