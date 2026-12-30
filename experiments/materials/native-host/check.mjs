import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { chromium } from 'playwright';
import { standaloneDesk } from '../offline/desk.mjs';
import { examples } from './demo.mjs';
import { publish, publishAll } from './handout.mjs';
import { compareViewports } from './viewports.mjs';

const directory = mkdtempSync(join(tmpdir(), 'phasepaint handout '));
const file = name => join(directory, name);
const fixture = examples();
const deskPath = file('Drawing desk.html');
writeFileSync(deskPath, standaloneDesk());
const deskUrl = pathToFileURL(deskPath).href;
const requests = [], errors = [];
const readout = '#picture [data-id=inbox] [data-readout=waiting]';

async function openDesk(browser) {
  const page = await browser.newPage({ offline: true, reducedMotion: 'reduce', acceptDownloads: true });
  page.on('request', request => requests.push(request.url()));
  page.on('pageerror', error => errors.push(error.message));
  page.on('console', message => { if (message.type() === 'error') errors.push(message.text()); });
  await page.goto(deskUrl);
  return page;
}

async function geometry(page) {
  return page.locator('#picture [data-id]').evaluateAll(nodes =>
    Object.fromEntries(nodes.flatMap(node => {
      const path = node.querySelector('polyline[stroke-linejoin=round]');
      if (!node.querySelector('path') || !path) return [];
      const mark = node.querySelector('circle');
      return [[node.dataset.id, {
        path: [...path.points].map(point => [point.x, point.y]),
        mark: mark ? [Number(mark.getAttribute('cx')), Number(mark.getAttribute('cy'))] : null,
      }]];
    })));
}

function assertGeometry(native, browser) {
  assert.deepEqual(Object.keys(native), Object.keys(browser));
  for (const [id, geom] of Object.entries(native)) {
    const actual = browser[id];
    assert.equal(geom.path.length, actual.path.length);
    for (const [i, coordinate] of geom.path.flat().entries())
      assert.ok(Math.abs(coordinate - actual.path.flat()[i]) <= 0.0001, id + ' path');
    if (geom.mark === null) assert.equal(actual.mark, null);
    else for (const [i, coordinate] of geom.mark.entries())
      assert.ok(Math.abs(coordinate - actual.mark[i]) <= 0.0001, id + ' mark');
  }
}

let browser;
try {
  browser = await chromium.launch({
    executablePath: process.env.CHROME || process.env.TEST_CHROME,
    args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
  });
  const desk = await openDesk(browser);
  const input = file('Original.drawing.json');
  const capture = file('Retries.queue.json');
  writeFileSync(input, JSON.stringify(fixture.drawing));
  writeFileSync(capture, fixture.capture);
  await desk.setInputFiles('#file', input);
  await desk.waitForFunction(() => !document.getElementById('file').files.length);
  await desk.locator('#cues button').nth(1).click();
  await desk.setInputFiles('#capture-file', capture);
  await desk.locator('#capture-panel').waitFor();
  await desk.waitForFunction(selector => document.querySelector(selector)?.textContent === '57', readout);
  await desk.press('#capture-time', 'ArrowRight');
  await desk.waitForFunction(() => document.getElementById('capture-time').valueAsNumber === 10100);
  assert.equal(await desk.textContent(readout), '49');
  await desk.selectOption('#pick', 'worker');
  await desk.fill('#text', 'صندوق الفرز\nوردية 357 · 2');
  await desk.fill('#x', '396');
  await desk.press('#x', 'Tab');
  await desk.selectOption('#pick', 'rejoin');
  await desk.check('#reverse');
  await desk.fill('#time', '1170');
  const originalGeometry = await geometry(desk);
  const [download] = await Promise.all([desk.waitForEvent('download'), desk.click('#save')]);
  const edited = file('From browser.drawing.json');
  await download.saveAs(edited);
  assert.equal(await desk.locator('#picture [data-id=retry-underline]').count(), 1);
  await desk.context().close();

  const drawing = JSON.parse(readFileSync(edited, 'utf8'));
  const output = file('Native result');
  const report = publish({ output, drawing, cue: 'retry', capturePath: capture, sample: 10137, time: 1170 });
  const reopened = JSON.parse(readFileSync(join(output, 'Editable.drawing.json'), 'utf8'));
  assert.deepEqual(reopened, drawing);
  assert.equal(reopened.items.find(item => item.id === 'worker').x, 396);
  assert.equal(report.point, 10100);
  assert.equal(report.readings.inbox.value, 49);
  const frames = file('Retries.frames');
  writeFileSync(frames, Buffer.from(JSON.parse(new TextDecoder().decode(fixture.capture)).frames, 'base64'));
  const probe = file('fifo-probe');
  execFileSync(process.env.CC || 'cc', [
    '-std=c99', '-O2', '-Wall', '-Wextra', '-Werror', '-pedantic',
    ...['samples.c', 'fifo.c', 'fifo_probe.c'].map(name =>
      fileURLToPath(new URL('../recording/' + name, import.meta.url))),
    '-o', probe,
  ]);
  const counter = execFileSync(probe, [
    frames, 'fifo-v1', '--bind', 'waiting', 'u32', 'messages', '10137', '17000',
  ], { encoding: 'utf8' });
  assert.equal(counter.trim(), '10137 49\n17000 0');
  assertGeometry(report.connectors, originalGeometry);
  assert.deepEqual(report.connectors.rejoin.endpoints, ['inbox', 'shelf']);
  assert.deepEqual(report.labels.inbox.lines, ['Saapuneet', 'Hyvää yötä']);
  assert.deepEqual(report.labels.delivered.lines, ['配達済み', '夜間運行']);
  assert.deepEqual(report.labels.worker.lines, ['صندوق الفرز', 'وردية 357 · 2']);
  for (const value of Object.values(report.labels))
    assert.equal(value.missingGlyphs, 0, 'Install Japanese and Arabic fonts for this check');
  const transcript = readFileSync(join(output, 'Reading-order.txt'), 'utf8');
  assert.match(transcript, /Saapuneet\nHyvää yötä[\s\S]+صندوق الفرز\nوردية 357 · 2[\s\S]+配達済み\n夜間運行[\s\S]+Connection inbox → worker/u);
  assert.ok(transcript.includes('e\u0301 · a label with <literal text>'));
  const extracted = execFileSync('pdftotext', ['-layout', join(output, 'Handout.pdf'), '-'], { encoding: 'utf8' });
  for (const fragment of ['Saapuneet', 'Hyvää yötä', '配達済み', '49 waiting', 'Connection inbox → worker'])
    assert.ok(extracted.includes(fragment), fragment);
  const normal = publish({ output: file('Normal'), drawing, cue: 'normal', capturePath: capture });
  assert.ok(!normal.objectIds.includes('retry-underline'));
  const bundlePath = file('All cues');
  const bundle = publishAll({ output: bundlePath, drawing, capturePath: capture,
    sample: 10137, time: 1170, world: 'mail', tick: 137 });
  assert.equal(bundle.cues.length, drawing.cues.length);
  for (const cue of bundle.cues) {
    assert.ok(existsSync(join(bundlePath, cue.directory, 'Handout.pdf')));
    assert.ok(existsSync(join(bundlePath, cue.directory, 'Editable.drawing.json')));
    assert.deepEqual(cue.objectIds,
      JSON.parse(readFileSync(join(bundlePath, cue.directory, 'inspection.json'), 'utf8')).objectIds);
  }
  // The bundle manifest is also the portable handoff index for a large
  // painting. Verify that a cold native export can seek the 4.95-terapixel
  // Drifting Static world directly and that every cue exposes the resulting
  // viewport digest without reopening its PDF.
  const fieldBundlePath = file('All cues field seek');
  const fieldBundle = publishAll({ output: fieldBundlePath, drawing, capturePath: capture,
    sample: 10137, time: 1170, world: 'field', tick: 5760000000137 });
  assert.equal(fieldBundle.cues.length, drawing.cues.length);
  for (const cue of fieldBundle.cues) {
    assert.equal(cue.painting.world, 'field');
    assert.equal(cue.painting.tick, 5760000000137);
    assert.deepEqual(cue.painting.worldSize, [3440000, 1440000]);
    assert.equal(cue.painting.sha256RGBA.length, 64);
    const inspection = JSON.parse(readFileSync(
      join(fieldBundlePath, cue.directory, 'inspection.json'), 'utf8'));
    assert.equal(inspection.painting.sha256RGBA, cue.painting.sha256RGBA);
    assert.deepEqual(inspection.painting.camera, cue.painting.camera);
  }
  const bad = file('Truncated recording');
  writeFileSync(bad, fixture.capture.subarray(0, 110));
  const fallback = publish({ output: file('Unavailable'), drawing, cue: 'retry', capturePath: bad });
  assert.equal(fallback.recording, 'invalid');
  assert.equal(fallback.readings.inbox.value, null);
  assert.deepEqual(fallback.labels.inbox.readout.lines, ['Unavailable']);
  // The failure is visible in the portable output, not merely in the return
  // value. A reader can still inspect the diagram and understand why its
  // value is absent. Exporting a valid recording afterwards must recover into
  // a fresh handout without reusing the failed output directory.
  const unavailableText = readFileSync(join(file('Unavailable'), 'Reading-order.txt'), 'utf8');
  assert.match(unavailableText, /Unavailable/u);
  const unavailablePdf = execFileSync('pdftotext', ['-layout', join(file('Unavailable'), 'Handout.pdf'), '-'], { encoding: 'utf8' });
  assert.match(unavailablePdf, /Unavailable/u);
  const recovered = publish({ output: file('Recovered'), drawing, cue: 'retry', capturePath: capture, sample: 10137 });
  assert.equal(recovered.recording, 'available');
  assert.equal(recovered.readings.inbox.value, 49);
  const empty = publish({ output: file('Drained'), drawing, cue: 'retry', capturePath: capture, sample: 17000 });
  assert.equal(empty.readings.inbox.value, 0);
  assert.throws(() => publish({ output, drawing }), /new output directory/);

  const restored = await openDesk(browser);
  await restored.setInputFiles('#file', join(output, 'Editable.drawing.json'));
  await restored.waitForFunction(() => !document.getElementById('file').files.length);
  await restored.locator('#cues button').nth(1).click();
  await restored.selectOption('#pick', 'worker');
  assert.equal(await restored.inputValue('#text'), 'صندوق الفرز\nوردية 357 · 2');
  await restored.fill('#time', '1170');
  assertGeometry(report.connectors, await geometry(restored));
  await restored.context().close();
  assert.deepEqual(requests, [deskUrl, deskUrl]);
  assert.deepEqual(errors, []);
  await compareViewports(browser, drawing, file);
  console.log('Offline desk → native PDF → offline desk. Anchors, labels, sample hold, absent-versus-zero and viewport comparisons passed.');
} finally {
  try { await browser?.close(); } finally { rmSync(directory, { recursive: true, force: true }); }
}
