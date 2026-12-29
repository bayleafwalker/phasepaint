// Two local Falls compiler directories, including a replacement with
// a different passage cut. No source frames leave the machine.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { createHash } from 'node:crypto'
import { gzipSync } from 'node:zlib'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { chromium } from 'playwright'
import { bundle } from './bundle.mjs'
import { waterCamera } from './camera.mjs'
import { waterDirection } from './direction.mjs'

const folders = process.argv.slice(2)
assert.equal(
  folders.length,
  2,
  'Supply original and recut River Hours directories',
)
const temp = mkdtempSync(join(tmpdir(), 'river-direct-'))
const browser = await chromium.launch({ executablePath: process.env.CHROME })
const errors = []
try {
  const editors = []
  for (const [i, folder] of folders.entries()) {
    const file = join(temp, i + '.html')
    execFileSync(process.execPath, ['studio/current/direct.mjs', folder, file])
    const page = await browser.newPage({
      offline: true,
      reducedMotion: 'reduce',
      viewport: { width: 390, height: 900 },
    })
    page.setDefaultTimeout(5000)
    page.on('pageerror', (error) => errors.push(error.message))
    await page.goto(pathToFileURL(file).href)
    await page.waitForSelector('#tools')
    assert(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    )
    const { program } = await bundle(join(folder, 'demo.qfp.gz'), null, true)
    const report = JSON.parse(readFileSync(join(folder, 'report.json')))
    editors.push({
      page,
      program,
      model: waterDirection(program, report, 'a'.repeat(64)),
      folder,
    })
  }
  // Move all actual spans, clipping the right and top. Independent of
  // correspondences or the patch descriptors used by the transfer tool.
  function translated(original, dx, dy) {
    const src = new Uint32Array(original.copyProgram().buffer)
    let at = 8 + 3 * src[4]
    const dst = Array.from(src.subarray(0, at))
    for (let i = 0; i < src[5]; i++) {
      const n = src[at + 2],
        pos = dst.length
      dst.push(...src.subarray(at, at + 4 + n))
      for (let t = 0; t < n; t++) {
        dst[pos + 3 + t] = dst.length
        for (let k = src[at + 3 + t]; k < src[at + 4 + t]; k += 2) {
          const y = Math.floor(src[k] / 1720) + dy
          const x = (src[k] % 1720) + dx
          const end = Math.min(src[1], x + src[k + 1] - src[k])
          if (y >= 0 && y < src[2] && Math.max(x, 0) < end)
            dst.push(y * 1720 + Math.max(x, 0), y * 1720 + end)
        }
      }
      at = src[at + 3 + n]
      dst[pos + 3 + n] = dst.length
    }
    return gzipSync(Buffer.from(Uint32Array.from(dst).buffer))
  }
  const moved = join(temp, 'pan')
  mkdirSync(moved)
  const bytes = translated(editors[0].program, 7, -4)
  writeFileSync(join(moved, 'demo.qfp.gz'), bytes)
  const manifest = JSON.parse(readFileSync(join(folders[0], 'report.json')))
  manifest.packSHA256 = createHash('sha256').update(bytes).digest('hex')
  writeFileSync(join(moved, 'report.json'), JSON.stringify(manifest))
  const { program: shifted } = await bundle(
    join(moved, 'demo.qfp.gz'),
    null,
    true,
  )
  const controls = []
  const model = editors[0].model
  for (let y = 89; y < 165; y += 8)
    for (let x = 95; x < 230; x += 11) {
      if (model.inspect(x, y) && controls.length < 128)
        controls.push(model.mark(x, y, 0, 'ground'))
    }
  assert(controls.length >= 32)
  const archive = waterCamera(editors[0].program, model, 'a'.repeat(64)).save(
    controls,
  )
  const track = (p, dx, dy) => {
    const rows = waterCamera(p, model, 'b'.repeat(64)).prepare(archive).rows
    const exact = (r) =>
      r.target.x === r.original.x + dx && r.target.y === r.original.y + dy
    const report = {
      points: rows.length,
      exact: rows.filter(exact).length,
      flagged: rows.filter((r) => r.reason).length,
      patchExact: rows.filter(
        (r) => r.best.x === r.anchor.x + dx && r.best.y === r.anchor.y + dy,
      ).length,
      nearby: rows.filter((r) => r.support).length,
      wrongWithoutWarning: rows.filter((r) => !r.reason && !exact(r)).length,
    }
    console.log(dx, dy, report)
    return report
  }
  const translatedReport = track(shifted, 7, -4)
  assert.equal(translatedReport.wrongWithoutWarning, 0)
  assert.equal(translatedReport.exact, controls.length)
  const cutReport = track(editors[1].program, 0, 0)
  assert.equal(cutReport.wrongWithoutWarning, 0)
  assert(cutReport.exact > cutReport.patchExact)
  const panFile = join(temp, 'pan.html')
  execFileSync(process.execPath, ['studio/current/direct.mjs', moved, panFile])
  const pan = await browser.newPage({
    offline: true,
    reducedMotion: 'reduce',
    viewport: { width: 390, height: 900 },
  })
  pan.on('pageerror', (error) => errors.push(error.message))
  pan.setDefaultTimeout(5000)
  await pan.goto(pathToFileURL(panFile).href)
  await pan.waitForSelector('#tools')
  const pixels = async (page) =>
    Buffer.from(
      await page
        .locator('#water')
        .evaluate((c) =>
          new Uint8Array(
            c.getContext('2d').getImageData(0, 0, c.width, c.height).data
              .buffer,
          ).toBase64(),
        ),
      'base64',
    )
  const download = async (page, id, path) => {
    const task = page.waitForEvent('download')
    await page.click('#' + id)
    await (await task).saveAs(path)
  }
  const native = async (page, dir) => {
    const args = (
      await page.locator('#phases small').allTextContents()
    ).flatMap((s) => s.split(' · ')[1].split('/'))
    const actual = execFileSync(
      process.env.PLAYER,
      ['--draw-phases', 'demo', ...args],
      { env: { ...process.env, PP_PACK_DIR: resolve(dir), PP_EVENT_LOG: '' } },
    )
    assert((await pixels(page)).equals(actual), 'native preview mismatch')
  }
  const [{ page: a, folder, model: first }, { page: b, model: second }] =
    editors
  const x = 151,
    y = 139,
    point = 4 * (320 * y + x)
  await a.locator('#amount').fill('0')
  await a.fill('#edgeSample', '132')
  await a.click('#goSample')
  await a.fill('#editX', String(x))
  await a.fill('#editY', String(y))
  await a.click('#pickCell')
  assert.match(await a.textContent('#edge'), /151, 139/)
  await native(a, folder)
  const before = await pixels(a)
  const ink = await a
    .locator('#brushInk option')
    .evaluateAll((nodes) => nodes.map((o) => o.value))
  const picks = ink.filter((c) => Number(c) !== before.readUInt32LE(point))
  assert(picks.length >= 2)
  await a.selectOption('#brushInk', picks[0])
  await a.click('#applyInk')
  await a.waitForSelector('#directList li')
  const painted = await pixels(a)
  assert.equal(painted.readUInt32LE(point), Number(picks[0]))
  const expected = Buffer.from(before)
  expected.writeUInt32LE(Number(picks[0]), point)
  assert(painted.equals(expected), 'unexpected collateral change')
  await a.selectOption('#brushInk', picks[1])
  await a.click('#applyInk')
  await a.waitForSelector('#directList li:nth-child(2)')
  assert.match(
    await a.textContent('#directList'),
    /Replaced or cancelled.*visible/,
  )
  await a.click('#undo')
  await a.waitForSelector('#directList li:nth-child(2)', { state: 'detached' })
  assert((await pixels(a)).equals(painted))
  await a.click('#redo')
  await a.waitForSelector('#directList li:nth-child(2)')
  await a.click('#forwardPose')
  assert.match(await a.textContent('#directList'), /other pose/)
  await a.click('#backPose')
  assert.match(await a.textContent('#directList'), /visible/)
  const edits = join(temp, 'edit.json'),
    pack = join(temp, 'demo.qfp.gz')
  await download(a, 'saveStrokes', edits)
  await download(a, 'exportInk', pack)
  await native(a, temp)
  const draft = JSON.parse(readFileSync(edits))
  const row = second.apply(second.unpack(draft)).rows[1]
  assert(row.carried && row.shifted && !row.issue, 'use a new passage cut')
  const original = first.apply(first.unpack(draft)).rows[1]
  assert.notEqual(row.pose, original.pose)
  await pan.setInputFiles('#strokes', edits)
  await pan.waitForSelector('#cameraReview[open]')
  assert.match(await pan.textContent('#editMatch'), /158, 135/)
  assert.match(await pan.textContent('#confidence'), /Distinct match/)
  assert.equal(await pan.locator('#directList li').count(), 0)
  await pan.click('#cancelTransfer')
  assert.equal(await pan.locator('#directList li').count(), 0)
  await pan.setInputFiles('#strokes', edits)
  await pan.click('#nudgeLeft')
  assert.equal(await pan.inputValue('#targetX'), '157')
  await pan.click('#resetMatch')
  assert.equal(await pan.inputValue('#targetX'), '158')
  await pan.click('#nudgeLeft')
  await pan.click('#transfer')
  await pan.waitForSelector('#directList li:nth-child(2)')
  assert.match(await pan.textContent('#directList'), /hand offset -1, 0/)
  await pan.getByText('Visit', { exact: true }).last().click()
  await download(pan, 'exportInk', pack)
  await native(pan, temp)
  const hand = join(temp, 'hand.json')
  await download(pan, 'saveStrokes', hand)
  await pan.reload()
  await pan.waitForSelector('#tools')
  await pan.setInputFiles('#strokes', hand)
  await pan.waitForSelector('#directList li:nth-child(2)')
  assert.match(
    await pan.textContent('#directList'),
    /157, 135.*hand offset -1, 0/,
  )
  await a.setInputFiles('#strokes', hand)
  await a.waitForSelector('#cameraReview[open]')
  assert.equal(await a.inputValue('#targetX'), '150')
  assert.equal(await a.inputValue('#targetY'), '139')
  await a.click('#cancelTransfer')
  await b.setInputFiles('#strokes', edits)
  await b.waitForSelector('#cameraReview[open]')
  assert(await b.isDisabled('#transfer'))
  if (process.env.PP_REVIEW_PNG)
    await b.screenshot({ path: process.env.PP_REVIEW_PNG })
  await b.click('#nextPending')
  assert.equal(await b.textContent('#editNumber'), '2 / 2')
  await b.click('#nextPending')
  assert.equal(await b.textContent('#editNumber'), '1 / 2')
  assert.match(
    await b.textContent('#confidence'),
    /Current changed|Ambiguous match/,
  )
  assert(
    await b.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
  )
  for (let i = 0; i < 2; i++) {
    await b.fill('#targetX', '151')
    await b.fill('#targetY', '139')
    await b.click('#adjust')
    await b.click('#approve')
  }
  await b.click('#transfer')
  await b.waitForSelector('#directList li:nth-child(2)')
  assert.match(await b.textContent('#directList'), /carried.*passage remapped/)
  await b.getByText('Visit', { exact: true }).last().click()
  assert.match(await b.textContent('#directList'), /visible/)
  await download(b, 'exportInk', pack)
  await native(b, temp)
  const upload = (d) =>
    b.setInputFiles('#strokes', {
      name: 'test.json',
      mimeType: 'application/json',
      buffer: Buffer.from(JSON.stringify(d)),
    })
  const state = await pixels(b)
  await upload({ ...draft, width: 1 })
  await b.waitForSelector('#warning:not([hidden])')
  assert((await pixels(b)).equals(state))
  draft.strokes[0].name = 'Lost tributary'
  await upload(draft)
  await b.click('#fixedTransfer')
  await b.waitForSelector('#exportInk:disabled')
  assert.match(await b.textContent('#directList'), /Current changed/)
  await b.getByText('Move here', { exact: true }).first().click()
  await b.waitForSelector('#exportInk:enabled')
  await b.click('#swap')
  await b.waitForSelector('#directList li:nth-child(3)')
  await b.click('#ground')
  await b.waitForSelector('#directList li:nth-child(4)')
  await download(b, 'exportInk', pack)
  await native(b, temp)
  assert.deepEqual(errors, [])
  console.log(
    'Offline water edit, pose',
    original.pose,
    '→',
    row.pose,
    'replacement, overlap, history, conflict, retarget and native replay passed',
  )
} finally {
  await browser.close()
  rmSync(temp, { recursive: true, force: true })
}
