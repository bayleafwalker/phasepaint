// Two local Falls compiler directories, including a replacement with
// a different passage cut. No source frames leave the machine.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { chromium } from 'playwright'
import { bundle } from './bundle.mjs'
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
  await b.setInputFiles('#strokes', edits)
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
