/** CHROME=... PLAYER=... node check-page.mjs [SCREENSHOT_DIR]. Serves the repository locally and drives the page. */
import {createRequire} from 'node:module'
import {createServer} from 'node:http'
import {execFileSync} from 'node:child_process'
import {mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {extname, join, normalize} from 'node:path'
import {fileURLToPath} from 'node:url'
import {gzipSync} from 'node:zlib'
import assert from 'node:assert/strict'
import {openGrowth, expandSeason, seasonOf} from './grow.mjs'
import {open} from '../../../sdk/core.mjs'

const {chromium} = createRequire(process.env.MODULES ?? import.meta.url)('playwright')
const root = fileURLToPath(new URL('../../../', import.meta.url)), shots = process.argv[2]
const types = {'.mjs': 'text/javascript', '.js': 'text/javascript', '.html': 'text/html', '.wasm': 'application/wasm', '.webp': 'image/webp'}
const server = createServer((q, r) => {
  try {
    const path = normalize(new URL(q.url, 'http://x').pathname)
    const body = readFileSync(join(root, path.endsWith('/') ? path + 'index.html' : path))
    r.writeHead(200, {'content-type': types[extname(path.endsWith('/') ? 'index.html' : path)] ?? 'application/octet-stream'}).end(body)
  } catch { r.writeHead(404).end() }
}).listen(0, '127.0.0.1')
await new Promise(r => server.on('listening', r))
const base = process.env.LIVE ?? `http://127.0.0.1:${server.address().port}/experiments/state/frost/`
const browser = await chromium.launch({executablePath: process.env.CHROME})
const growth = await openGrowth(new Uint8Array(readFileSync(new URL('cove.gr01', import.meta.url))))
const dir = mkdtempSync(join(tmpdir(), 'frost-'))
const P = BigInt(growth.period), errors = []
function native(tick) {
  writeFileSync(join(dir, 'demo.qfp.gz'), gzipSync(expandSeason(growth, seasonOf(growth, tick)), {level: 1}))
  return execFileSync(process.env.PLAYER, ['--seek', 'demo', String(tick)], {env: {...process.env, PP_PACK_DIR: dir}, maxBuffer: 6e6, stdio: ['ignore', 'pipe', 'ignore']})
}
// The native command line stops below tick 2^53. The SDK reader covers the rest of u64.
async function reader(tick) {
  const indexed = new Uint8Array(readFileSync(join(root, 'web/runtime-fast.wasm')))
  const r = await (await open(expandSeason(growth, seasonOf(growth, tick)), {indexed})).createRenderer()
  return Buffer.from(r.draw({sample: tick}))
}
async function page(hash, options = {}) {
  const p = await browser.newPage({viewport: {width: 1780, height: 1000}, ...options})
  p.on('pageerror', e => errors.push(e.message))
  p.on('console', m => m.type() === 'error' && errors.push(m.text()))
  await p.addInitScript(() => { window.paints = []; window.readies = []
    addEventListener('DOMContentLoaded', () => { const s = document.getElementById('stage')
      s.addEventListener('paint', e => paints.push({season: String(e.detail.season), tick: String(e.detail.tick), at: e.detail.at, shown: document.querySelectorAll('.shown').length}))
      s.addEventListener('ready', e => readies.push(e.detail.ms)) }) })
  await p.goto(base + hash)
  return p
}
const shownTick = (p, t) => p.waitForFunction(t => paints.at(-1)?.tick === t && document.querySelectorAll('.shown').length === 1, String(t), {timeout: 20000})
const pixels = async p => Buffer.from(await p.evaluate(() => {
  const c = Object.assign(document.createElement('canvas'), {width: 1720, height: 720}), x = c.getContext('2d')
  x.drawImage(document.querySelector('.shown'), 0, 0)
  const d = x.getImageData(0, 0, 1720, 720).data
  let s = ''; for (let i = 0; i < d.length; i += 32768) s += String.fromCharCode(...d.subarray(i, i + 32768))
  return btoa(s)
}), 'base64')
try {
  await Promise.all([
    (async () => { // Exact frames, including the far end of time.
      for (const [t, want] of [[5n * P + 700n, native], [(1n << 53n) - 1n, native], [(1n << 64n) - 1n, reader]]) {
        const p = await page(`#tick=${t}`)
        await shownTick(p, t)
        assert.equal(Buffer.compare(await pixels(p), await want(t)), 0, `tick ${t}`)
        await p.close()
      }
      console.log('paused frames match the native player at two ticks and the SDK reader at 2^64-1')
    })(),
    (async () => { // Cross a season boundary at ordinary speed.
      const start = 9n * P - 60n, p = await page(`#tick=${start}`)
      await shownTick(p, start)
      await p.waitForFunction(() => readies.length === 2, null, {timeout: 20000})
      await p.click('#play')
      await p.waitForFunction(t => BigInt(paints.at(-1).tick) > BigInt(t), String(9n * P + 40n), {timeout: 20000})
      await p.click('#play')
      const list = (await p.evaluate(() => paints)).slice(1), ticks = list.map(x => Number(BigInt(x.tick) - start))
      assert.ok(list.every(x => x.shown === 1), 'one visible canvas throughout')
      const skipped = ticks.slice(1).filter((t, i) => t !== ticks[i] + 1)
      const i = list.findIndex(x => BigInt(x.tick) >= 9n * P)
      console.log(JSON.stringify({boundaryGapMs: list[i].at - list[i - 1].at, boundaryTickStep: ticks[i] - ticks[i - 1], skippedElsewhere: skipped.length,
        longestGapMs: Math.max(...list.slice(1).map((x, k) => x.at - list[k].at)), prepareMs: (await p.evaluate(() => readies)).map(Math.round)}))
      assert.ok(ticks[i] - ticks[i - 1] <= 2)
      await p.close()
    })(),
    (async () => { // Controls, reduced motion and a narrow screen.
      const p = await page('', {viewport: {width: 390, height: 760}, reducedMotion: 'reduce'})
      await p.waitForFunction(() => document.querySelector('.shown'), null, {timeout: 20000})
      assert.equal(await p.textContent('#play'), 'Play')
      const before = await p.textContent('#season')
      await p.click('#next')
      await p.waitForFunction(b => document.getElementById('season').textContent !== b, before, {timeout: 20000})
      await p.fill('#when', '1000')
      await p.waitForFunction(() => document.getElementById('report').textContent === 'Thawing')
      await p.waitForFunction(() => document.querySelectorAll('#stage canvas').length === 2)
      assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
      if (shots) await p.screenshot({path: join(shots, 'narrow.png')})
      await p.close()
    })(),
  ])
  if (shots) { const p = await page(`#tick=${5n * P + 500n}`); await shownTick(p, 5n * P + 500n); await p.screenshot({path: join(shots, 'wide.png')}) }
  assert.deepEqual(errors, [])
  console.log('page checks passed')
} finally { await browser.close(); server.close(); rmSync(dir, {recursive: true, force: true}) }
