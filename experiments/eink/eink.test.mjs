// node --test --test-isolation=none eink.test.mjs
import test, {after} from 'node:test'
import assert from 'node:assert/strict'
import {execFileSync, spawnSync} from 'node:child_process'
import {mkdtempSync, rmSync, writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {fileURLToPath} from 'node:url'
import {open} from './oracle.mjs'

const here = fileURLToPath(new URL('.', import.meta.url))
const dir = mkdtempSync(join(tmpdir(), 'pp-eink-'))
after(() => rmSync(dir, {recursive:true, force:true}))
execFileSync(join(here,'build.sh'), [dir, 'exe'], {stdio:'pipe'})
const eink = join(dir,'eink')
const run = args => execFileSync(eink, args).toString().trim()
const panels = JSON.parse(run(['panels']))

const paintings = Object.fromEntries(Object.entries({
  ferry:'ferry/last-ferry', glasswater:'crossing/glasswater',
  mole:'lifeblood/programs/north-mole', reed:'lifeblood/programs/reed-light',
}).map(([k,v]) => [k, join(here, `../living/${v}.qfp.gz`)]))
const start = Date.UTC(2027,0,2,23,0,0)/1000  // an hour before a UTC day boundary

// clocks omitted: the Blood core's default policy.
async function setup(name, panelName, clocks, interval) {
  const panel = {...panels[panelName], ...interval && {interval}}
  const spec = interval ? `${panelName}:${interval}` : panelName
  clocks ??= run(['policy', paintings[name], spec])
  const plan = await open(paintings[name], panel, clocks)
  // One process per wake: the device keeps only the two numbers passed in.
  plan.device = (now, shown, expect) => {
    const r = spawnSync(eink, ['wake', paintings[name], spec, clocks, `${now}`, `${shown}`, `${expect}`], {maxBuffer:1<<26})
    assert.equal(r.status, 0, `eink: ${r.stderr}`)
    let at = 0
    const line = () => { const end = r.stdout.indexOf(10, at), s = r.stdout.toString('ascii', at, end); at = end+1; return s.split(' ').map(Number) }
    const [grid, full, next, count] = line()
    const rects = Array.from({length:count}, () => {
      const [x,y,w,h] = line()
      const pixels = r.stdout.subarray(at, at += w*h)
      return {x,y,w,h,pixels}
    })
    assert.equal(at, r.stdout.length)
    return {grid, full:!!full, next, rects}
  }
  return plan
}
const bare = rects => rects.map(({x,y,w,h}) => ({x,y,w,h}))
function apply(screen, width, rects) {
  for (const {x,y,w,h,pixels} of rects) for (let i = 0; i < h; i++) screen.set(pixels.subarray(i*w,(i+1)*w), (y+i)*width+x)
}
const wrong = (a,b) => a.reduce((n,v,i) => n + (v !== b[i]), 0)

for (const [painting, panel, clocks, steps] of [
  ['ferry','mono',undefined,30], ['glasswater','mono',undefined,30], ['mole','mono',undefined,30],
  ['reed','mono',undefined,16], ['ferry','gray4',undefined,6], ['ferry','spectra6',undefined,6],
  ['glasswater','acep7',undefined,6], ['ferry','mono','l,h17,s7000',20],
]) test(`device matches planner: ${painting} ${panel}${clocks?' mixed clocks':''}`, async () => {
  const plan = await setup(painting, panel, clocks)
  let shown = 0, expect = 0, now = start, partials = 0, run = 0
  const screen = new Uint8Array(plan.panel.width*plan.panel.height).fill(255)
  for (let i = 0; i < steps; i++) {
    const want = plan.wake(now, shown), got = plan.device(now, shown, expect)
    assert.deepEqual({...got, rects:bare(got.rects)}, want)
    apply(screen, plan.panel.width, got.rects)
    assert.equal(wrong(screen, plan.render(got.grid)), 0, `panel differs at ${got.grid}`)
    run = got.full ? 0 : run+1
    if (!got.full) partials++
    assert.ok(run < Math.max(1, plan.panel.block), 'too many partials in a row')
    shown = got.grid; expect = now = got.next
  }
  if (plan.panel.block) assert.ok(partials > 0)
  else assert.equal(partials, 0)
})

test('power loss, clock correction, late and missed wakes', async () => {
  const plan = await setup('ferry', 'mono')
  const W = plan.panel.width, screen = new Uint8Array(W*plan.panel.height)
  let shown = 0, expect = 0
  const wake = (now, full) => {
    const got = plan.device(now, shown, expect)
    apply(screen, W, got.rects)
    assert.equal(got.grid, Math.floor(now/180)*180)
    assert.equal(wrong(screen, plan.render(got.grid)), 0)
    if (full !== undefined) assert.equal(got.full, full, `full at ${now}`)
    shown = got.grid; expect = got.next
    return got
  }
  wake(start+7, true)                                      // cold start between grid points
  wake(expect); const a = wake(expect)
  wake(a.next+40, plan.wake(a.next, a.grid).full)          // late, same grid point: as planned
  wake(expect+180*3, true)                                 // missed wake
  wake(expect)
  wake(expect-3600, true)                                  // clock set back
  wake(expect)
  wake(expect+86400*400, true)                             // clock set far forward
  shown = expect = 0; screen.fill(1)                       // power loss, panel unknown
  wake(start+3600*5+1, true)
})

test('injected faults are caught', async () => {
  const plan = await setup('ferry', 'mono')
  const W = plan.panel.width, g = Math.ceil(start/1080)*1080  // the start of a full-refresh block
  const first = plan.device(g, 0, 0), second = plan.device(first.next, first.grid, first.next)
  assert.equal(second.full, false)
  assert.ok(second.rects.length > 1)
  for (const rects of [second.rects.slice(1), second.rects.map(r => ({...r, h:r.h-1, pixels:r.pixels.subarray(0, r.w*(r.h-1))}))]) {
    const screen = new Uint8Array(W*plan.panel.height)
    apply(screen, W, first.rects); apply(screen, W, rects)
    assert.ok(wrong(screen, plan.render(second.grid)) > 0, 'fault went unnoticed')
  }
  // A lying retained word (claims a frame the panel never had) also shows up.
  const third = plan.device(second.next, second.grid, second.next)
  const screen = new Uint8Array(W*plan.panel.height)
  apply(screen, W, first.rects); apply(screen, W, third.rects)
  assert.ok(wrong(screen, plan.render(third.grid)) > 0)
})

// Panel pixels may change only where the painting itself changed.
function shimmer(plan, images, sources) {
  let bad = 0
  const {panel:{width,height}, scale, left, top, program} = plan
  for (let n = 1; n < images.length; n++) for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const u = Math.floor((x-left)/scale), v = Math.floor((y-top)/scale)
    const inside = u >= 0 && u < program.width && v >= 0 && v < program.height
    if ((!inside || sources[n][v*program.width+u] === sources[n-1][v*program.width+u]) &&
        images[n][y*width+x] !== images[n-1][y*width+x]) bad++
  }
  return bad
}
for (const panel of Object.keys(panels)) test(`dither is still: ${panel}`, async () => {
  const plan = await setup('ferry', panel)
  const W = plan.panel.width, images = [], sources = []
  for (let i = 0; i < 12; i++) {
    const g = (Math.floor(start/180)+i)*180
    const image = new Uint8Array(W*plan.panel.height)
    apply(image, W, plan.device(g, 0, 0).rects)  // a cold wake sends the whole panel
    assert.equal(wrong(image, plan.render(g)), 0)
    images.push(image)
    sources.push(new Uint32Array(plan.program.drawPhases(plan.phases(g)).slice().buffer))
  }
  assert.ok(images.some((im,i) => i && wrong(im, images[i-1])), 'nothing moved')
  assert.equal(shimmer(plan, images, sources), 0)
  // Negative control: a pattern that shifts with each frame must be rejected.
  const moving = images.map((im,n) => im.map((v,i) => (i+n)%97 ? v : v^1))
  assert.ok(shimmer(plan, moving, sources) > 0)
})

test('two readers agree from UTC alone at native rate', async () => {
  const a = await setup('ferry', 'spectra6', 'l,l,l', 1), b = await setup('ferry', 'spectra6', 'l,l,l', 1)
  for (const t of [start+5, start, start+86401]) {
    const x = a.device(t, 0, 0), y = b.device(t, 0, 0)
    assert.deepEqual(x.rects[0].pixels, y.rects[0].pixels)
    assert.equal(wrong(x.rects[0].pixels, a.render(t)), 0)
    assert.equal(wrong(a.render(t), b.render(t)), 0)
  }
})

test('default policy stretches the longest clock and holds the rest', () => {
  assert.equal(run(['policy', paintings.ferry, 'mono']), 's5760,h0,h0')
})

test('a damaged painting is refused', async () => {
  const plan = await setup('ferry', 'mono')
  const bad = Buffer.from(plan.decoded)
  bad.writeUInt32LE(0xffffffff, bad.length-8)  // the last run now starts past its end
  const path = join(dir, 'bad.bin')
  writeFileSync(path, bad)
  assert.equal(spawnSync(eink, ['wake', path, 'mono', 'h0,h0,h0', '1800', '0', '0']).status, 1)
})

test('a wake allocates nothing (Blood test)', () => {
  assert.match(execFileSync(join(here,'build.sh'), [dir, 'test'], {stdio:'pipe'}).toString(), /passed=1 failed=0/)
})
