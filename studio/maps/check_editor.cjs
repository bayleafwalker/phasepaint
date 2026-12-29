const { chromium } = require('playwright')
const { spawn, execFileSync } = require('node:child_process')
const { once } = require('node:events')
const assert = require('node:assert/strict')
const { mkdtempSync, readFileSync } = require('node:fs')
const { tmpdir } = require('node:os')
const { join } = require('node:path')
const dir = mkdtempSync(join(tmpdir(), 'map-room-'))
const python = process.env.PY || 'python3'
const server = spawn(python, ['editor.py', '../../demo.png', '--horizon', '360'], {
  cwd: __dirname,
  stdio: ['ignore', 'pipe', 'inherit'],
})

async function check() {
  const url = await Promise.race([
    once(server.stdout, 'data').then(([chunk]) => String(chunk).trim()),
    once(server, 'exit').then(([code]) => {
      throw Error('Editor failed to start, exit ' + code)
    }),
  ])
  const browser = await chromium.launch({ executablePath: process.env.CHROME })
  try {
    const page = await browser.newPage({ viewport: { width: 1366, height: 900 } })
    const errors = []
    page.on('pageerror', (e) => {
      errors.push(e.message)
      console.error(e)
    })
    page.on('console', (m) => {
      if (m.type() === 'error') console.error(m.text())
    })
    page.setDefaultTimeout(20000)
    await page.goto(url)
    const ready = () => page.waitForSelector('main:not([inert])')
    const pixel = () => page.innerText('#pixel')
    const click = async (id) => {
      await page.click('#' + id)
      await ready()
    }
    const save = async (id, name) => {
      const file = page.waitForEvent('download')
      await click(id)
      await (await file).saveAs(join(dir, name))
    }
    await ready()
    assert.match(await pixel(), /depth .*generated/)
    await page.selectOption('#tool', 'brush')
    await page.focus('#art')
    await page.keyboard.press('Space')
    assert.match(await pixel(), /depth 255 · corrected/)
    await click('undo')
    assert.match(await pixel(), /generated/)
    await click('redo')
    await page.selectOption('#tool', 'box')
    await page.focus('#art')
    await page.keyboard.press('Space')
    await page.keyboard.press('Shift+ArrowRight')
    await page.keyboard.press('Shift+ArrowDown')
    await page.keyboard.press('Space')
    assert.equal(await page.innerText('#count'), '121 px')
    await page.fill('#horizon', '450')
    await page.locator('#horizon').blur()
    await page.locator('#propose').evaluate(b=>b.closest('details').open=true)
    await click('propose')
    assert.match(await page.innerText('#comparison'),/0 changes/)
    await page.selectOption('#scope','all')
    assert.match(await page.innerText('#comparison'),/[1-9]\d* changes/)
    assert.match(await page.innerText('#effects'),/→ 104/)
    await click('adopt')
    assert.match(await pixel(),/depth 104 · corrected/)
    await click('undo')
    assert.match(await pixel(),/generated/)
    await click('discard')
    await click('regen')
    assert.match(await pixel(), /depth 104 · generated/)
    await page.focus('#art')
    await page.keyboard.press('Shift+ArrowLeft')
    await page.keyboard.press('Shift+ArrowUp')
    assert.match(await pixel(), /depth 255 · corrected/)
    await page.keyboard.press('Shift+ArrowLeft')
    assert.match(await pixel(), /depth 120 · generated/)
    await page.keyboard.press('Shift+ArrowRight')
    await save('save', 'project.zip')
    await page.setInputFiles('#file', {
      name: 'bad.zip',
      mimeType: 'application/zip',
      buffer: Buffer.from('bad'),
    })
    await ready()
    assert.match(await page.innerText('#status'), /zip/i)
    assert.match(await pixel(), /corrected/)
    await page.setInputFiles('#file', join(dir, 'project.zip'))
    await ready()
    assert.match(await pixel(), /depth 255 · corrected/)
    await save('lighting','scene.maplight')
    await save('export', 'demo.qfp.gz')
    assert.equal(await page.inputValue('#view'), 'preview')
    await page.screenshot({ path: join(dir, 'preview.png'), fullPage: true })
    const summary = await page.innerText('#status')
    await page.fill('#tick', '1')
    await page.locator('#tick').blur()
    if (process.env.PLAYER) {
      const { createHash } = require('node:crypto')
      const frame = await page.locator('#art').evaluate(async (canvas) => {
        const { data } = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height)
        return new Uint8Array(await crypto.subtle.digest('SHA-256', data)).toHex()
      })
      const native = execFileSync(process.env.PLAYER, ['--crop-stream', 'demo', '2'], {
        env: { ...process.env, PP_PACK_DIR: dir }, maxBuffer: 11 * 1024 ** 2,
      })
      assert.equal(frame, createHash('sha256').update(native.subarray(native.length / 2)).digest('hex'))
    }
    await page.selectOption('#view', 'edges')
    await page.screenshot({ path: join(dir, 'edges.png') })
    await page.selectOption('#tool', 'select')
    await page.locator('#art').click({ position: { x: 50, y: 50 } })
    assert.match(await page.innerText('#count'), /^[1-9][0-9]* px$/)
    await click('all')
    await page.selectOption('#map', 'rain')
    await page.selectOption('#tool', 'brush')
    await page.fill('#value', '0')
    const bounds = await page.locator('#art').boundingBox()
    await page.mouse.move(bounds.x + 50, bounds.y + 50)
    await page.mouse.down()
    await page.mouse.move(bounds.x + 150, bounds.y + 50, { steps: 4 })
    await page.mouse.up()
    assert.match(await pixel(), /rain 0 · corrected/)
    await click('undo')
    assert.match(await pixel(), /rain 255 · generated/)
    await page.setViewportSize({ width: 390, height: 844 })
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
    assert.deepEqual(errors, [])
    console.log(dir, summary)
    execFileSync(python, ['-m', 'zipfile', '-e', join(dir, 'project.zip'), join(dir, 'source')])
    execFileSync(python, [
      join(__dirname, 'paint.py'),
      'build',
      join(dir, 'source'),
      join(dir, 'rebuilt'),
      '--weather',
      'snow',
    ])
    await page.setInputFiles('#depthFile',join(dir,'source/lock.png'))
    await ready()
    assert.match(await page.innerText('#comparison'),/lock.png/)
    await page.selectOption('#map','depth')
    await click('compare')
    await click('adopt')
    assert.match(await page.innerText('#status'),/Accepted/)
    await click('undo')
    assert(readFileSync(join(dir, 'demo.qfp.gz')).equals(readFileSync(join(dir, 'rebuilt/demo.qfp.gz'))))
    if (process.env.PLAYER)
      execFileSync(process.execPath, [join(__dirname, 'check.mjs'), dir, '49'], { stdio: 'inherit' })
    const root=join(__dirname,'../..')
    const desk=await browser.newPage()
    desk.on('pageerror',e=>errors.push(e.message))
    await desk.route('http://localhost/**',route=>{
      const path=join(root,new URL(route.request().url()).pathname)
      if(!path.startsWith(root+'/'))return route.abort()
      return route.fulfill({path,contentType:path.endsWith('.mjs')?'text/javascript':undefined})
    })
    await desk.goto('http://localhost/studio/light/index.html')
    await desk.waitForSelector('canvas')
    await desk.setInputFiles('#file',join(dir,'scene.maplight'))
    await desk.waitForFunction(()=>document.querySelector('#geometry').textContent.includes('snow geometry'))
    assert.equal(await desk.inputValue('#weather'),'snow')
    assert.equal(await desk.inputValue('#bank'),'snow')
    assert.match(await desk.inputValue('#name'),/^ink-/)
    await desk.selectOption('#weather','cloud')
    const damaged=readFileSync(join(dir,'scene.maplight'))
    damaged[12]^=1
    await desk.setInputFiles('#file',{name:'bad.maplight',mimeType:'application/octet-stream',buffer:damaged})
    await desk.waitForFunction(()=>document.querySelector('#message').textContent.includes('checksum'))
    assert.equal(await desk.inputValue('#weather'),'cloud')
    const baked=desk.waitForEvent('download')
    await desk.click('#bake')
    await (await baked).saveAs(join(dir,'graded','demo.qfp.gz'))
    if(process.env.PLAYER)
      execFileSync(process.execPath,[join(__dirname,'check.mjs'),join(dir,'graded'),'3'],{stdio:'inherit'})
    assert.deepEqual(errors,[])
  } finally {
    await browser.close()
  }
}
check()
  .finally(() => server.kill())
  .catch((e) => {
    console.error(e)
    process.exitCode = 1
  })
