import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, symlink, mkdir } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { tmpdir } from 'node:os';
import { dirname, extname, join, normalize, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { gunzipSync } from 'node:zlib';
import { chromium } from 'playwright';
import { openProgram } from '../../living/lifeblood/program.mjs';
import { offsetWallSample, wallSample, phaseInputs, parseInputs } from './hosts.mjs';
import { mapToLed } from './led.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const project = resolve(here, '../../..');
const packPath = join(project, 'experiments/living/lifeblood/programs/north-mole.qfp.gz');
const wasmPath = join(project, 'experiments/living/lifeblood/life.wasm');
const nativePath = process.env.PLAYER ?? 'phasepaint';
const MAX_COMPRESSED = 1024 * 1024;
const MAX_DECOMPRESSED = 32 * 1024 * 1024;

function digest(bytes) { return createHash('sha256').update(bytes).digest('hex'); }
function pixelFingerprint(bytes) {
  let hash = 0x811c9dc5;
  for (const byte of bytes) hash = Math.imul(hash ^ byte, 0x01000193);
  return (hash >>> 0).toString(16).padStart(8, '0');
}

test('independent wallpaper and dashboard surfaces match native crop-stream at frozen UTC and +1 second', async t => {
  const compressed = await readFile(packPath);
  assert.ok(compressed.byteLength <= MAX_COMPRESSED, 'checked-in compressed pack fits its declared cap');
  const decoded = gunzipSync(compressed, { maxOutputLength: MAX_DECOMPRESSED });
  const wasm = await readFile(wasmPath);
  const painter = await openProgram(wasm, new Uint8Array(decoded));
  assert.ok(painter.hz >= 1 && painter.hz <= 1000);
  assert.ok(painter.width > 0 && painter.height > 0);

  const temp = await mkdtemp(join(tmpdir(), 'phasepaint-host-native-'));
  const nativePackDir = join(temp, 'packs');
  await mkdir(nativePackDir);
  await symlink(packPath, join(nativePackDir, 'demo.qfp.gz'));
  const frameCount = painter.hz + 1;
  const nativeRun = spawnSync(nativePath, ['--crop-stream', 'demo', String(frameCount)], {
    env: { ...process.env, PP_PACK_DIR: nativePackDir },
    maxBuffer: frameCount * painter.width * painter.height * 4 + 1024,
    timeout: 30_000,
  });
  assert.equal(nativeRun.status, 0, String(nativeRun.stderr));
  assert.equal(nativeRun.signal, null);
  const native = nativeRun.stdout;
  const frameBytes = painter.width * painter.height * 4;
  assert.equal(native.byteLength, frameCount * frameBytes, 'native emitted one packed RGBA frame per sample');

  t.after(() => rm(temp, { recursive: true, force: true }));
  const browser = await chromium.launch({
    headless: true,
    ...(process.env.CHROME ? { executablePath: process.env.CHROME } : {}),
  });
  t.after(() => browser.close());
  const base = 'https://phasepaint.test';
  const fixtures = [
    { path: '/experiments/applications/hosts/wallpaper.html', now: 0, expectedSample: 0n, surface: 'wallpaper' },
    { path: '/experiments/applications/hosts/dashboard.html', now: 0, expectedSample: 0n, nodeOffsetMs: 50, expectedNodeSample: 7n, surface: 'dashboard-subsecond-skew' },
    { path: '/experiments/applications/hosts/dashboard.html', now: 0, expectedSample: 0n, nodeOffsetMs: 1000, expectedNodeSample: BigInt(painter.hz), surface: 'dashboard' },
    { path: '/experiments/applications/hosts/dashboard.html', now: 0, expectedSample: 0n, nodeOffsetMs: 1000, expectedNodeSample: BigInt(painter.hz), surface: 'dashboard-cold-relaunch' },
    { path: '/experiments/applications/hosts/dashboard.html', now: 1000, expectedSample: BigInt(painter.hz), expectedNodeSample: BigInt(painter.hz), surface: 'dashboard-skewed' },
  ];
  const hashes = new Map();
  const nodeHashes = new Map();
  for (const fixture of fixtures) {
    const context = await browser.newContext({ viewport: { width: 1100, height: 800 }, deviceScaleFactor: 1 });
    t.after(() => context.close());
    await context.route(`${base}/**`, async route => {
      const urlPath = decodeURIComponent(new URL(route.request().url()).pathname);
      const file = resolve(project, `.${normalize(urlPath)}`);
      if (file !== project && !file.startsWith(`${project}/`)) {
        await route.fulfill({ status: 403, body: 'forbidden' });
        return;
      }
      try {
        const body = await readFile(file);
        const contentType = new Map([
          ['.html', 'text/html; charset=utf-8'], ['.mjs', 'text/javascript; charset=utf-8'],
          ['.wasm', 'application/wasm'], ['.gz', 'application/gzip'],
        ]).get(extname(file)) ?? 'application/octet-stream';
        await route.fulfill({ status: 200, body, contentType });
      } catch {
        await route.fulfill({ status: 404, body: 'not found' });
      }
    });
    await context.addInitScript(fixedNow => {
      const RealDate = Date;
      let clockNow = fixedNow;
      globalThis.Date = class extends RealDate {
        constructor(...args) { super(...(args.length ? args : [clockNow])); }
        static now() { return clockNow; }
      };
      globalThis.__setWallNow = value => { clockNow = value; };
    }, fixture.now);
    const page = await context.newPage();
    const pageErrors = [];
    page.on('pageerror', error => pageErrors.push(error.message));
    await page.goto(`${base}${fixture.path}`, { waitUntil: 'networkidle' });
    const surface = page.locator('[data-player]');
    await surface.waitFor({ state: 'attached' });
    await page.waitForFunction(() => document.querySelector('[data-player]')?.dataset.ready === 'true');
    assert.deepEqual(pageErrors, [], 'browser surface has no uncaught errors');
    if (fixture.nodeOffsetMs !== undefined) {
      await page.locator('[data-skew]').evaluate((slider, value) => {
        slider.value = String(value);
        slider.dispatchEvent(new Event('input', { bubbles: true }));
      }, fixture.nodeOffsetMs);
    }
    if (fixture.expectedNodeSample !== undefined) {
      await page.waitForFunction(expected => BigInt(document.querySelector('[data-node-sample]').textContent) === BigInt(expected), fixture.expectedNodeSample.toString());
    }

    const result = await page.locator('[data-painting]').evaluate(canvas => ({
      width: canvas.width,
      height: canvas.height,
      sample: document.querySelector('[data-sample]').textContent,
      bytes: Array.from(canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data),
      nodeSample: document.querySelector('[data-node-sample]')?.textContent ?? null,
      nodeBytes: document.querySelector('[data-led]')
        ? Array.from(document.querySelector('[data-led]').getContext('2d').getImageData(0, 0, 32, 32).data)
        : null,
    }));
    assert.equal(result.width, painter.width);
    assert.equal(result.height, painter.height);
    assert.equal(BigInt(result.sample), fixture.expectedSample);
    assert.equal(new Date(fixture.now).toISOString(), fixture.now === 0 ? '1970-01-01T00:00:00.000Z' : '1970-01-01T00:00:01.000Z');
    const browserBytes = Buffer.from(result.bytes);
    const nativeFrame = native.subarray(Number(fixture.expectedSample) * frameBytes, (Number(fixture.expectedSample) + 1) * frameBytes);
    const hash = digest(browserBytes);
    hashes.set(`${fixture.surface}@${fixture.now}`, hash);
    assert.equal(hash, digest(nativeFrame), `surface pixel digest matches native tick ${fixture.expectedSample}`);
    const reference = Buffer.from(painter.draw(fixture.expectedSample));
    assert.equal(hash, digest(reference), 'browser, native Blood crop-stream, and Wasm LFB1 pixels agree');
    if (fixture.expectedNodeSample !== undefined) {
      assert.equal(BigInt(result.nodeSample), fixture.expectedNodeSample);
      const ledBytes = Buffer.from(result.nodeBytes);
      const nodeTick = Number(fixture.expectedNodeSample);
      const nodeFrame = native.subarray(nodeTick * frameBytes, (nodeTick + 1) * frameBytes);
      const expectedLed = mapToLed(new Uint8ClampedArray(nodeFrame), painter.width, painter.height, 32, 32, 2.2);
      const rgbaLed = Buffer.alloc(32 * 32 * 4);
      for (let source = 0, target = 0; source < expectedLed.length; source += 3, target += 4) {
        rgbaLed[target] = expectedLed[source]; rgbaLed[target + 1] = expectedLed[source + 1];
        rgbaLed[target + 2] = expectedLed[source + 2]; rgbaLed[target + 3] = 255;
      }
      assert.equal(digest(ledBytes), digest(rgbaLed), 'separate LED instance maps its skewed native sample exactly');
      const previousNodeHash = nodeHashes.get(result.nodeSample);
      if (previousNodeHash !== undefined) assert.equal(digest(ledBytes), previousNodeHash, 'cold dashboard launches produce identical LED pixels at the same sample');
      else nodeHashes.set(result.nodeSample, digest(ledBytes));
    }
    if (fixture.path.endsWith('dashboard.html') && fixture.now === 0) {
      await page.locator('[data-skew]').evaluate(slider => {
        slider.value = '0';
        slider.dispatchEvent(new Event('input', { bubbles: true }));
      });
      for (const [index, jumpedNow] of [5000, 5100, 5500, 5100].entries()) {
        await page.evaluate(value => {
          globalThis.__sampleHistory = [];
          const sample = document.querySelector('[data-sample]');
          new MutationObserver(() => globalThis.__sampleHistory.push(sample.textContent)).observe(sample, { childList: true, characterData: true, subtree: true });
          globalThis.__setWallNow(value);
        }, jumpedNow);
        const expected = BigInt(Math.floor(jumpedNow * painter.hz / 1000));
        await page.waitForFunction(value => BigInt(document.querySelector('[data-sample]').textContent) === BigInt(value), expected.toString());
        await page.waitForFunction(value => BigInt(document.querySelector('[data-node-sample]').textContent) === BigInt(value), expected.toString());
        const observedSamples = await page.evaluate(() => globalThis.__sampleHistory.filter((value, i, values) => i === 0 || value !== values[i - 1]).map(BigInt));
        assert.deepEqual(observedSamples, [expected], 'a wall-clock discontinuity skips directly without replaying intermediate samples');
        const jumped = await page.locator('[data-painting]').evaluate(canvas => ({
          sample: document.querySelector('[data-sample]').textContent,
          fingerprint: document.querySelector('[data-fingerprint]').textContent,
          bytes: Array.from(canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data),
        }));
        assert.equal(BigInt(jumped.sample), expected, 'wall-clock discontinuity seeks directly to the new sample');
        if (index === 3) assert.equal(jumped.fingerprint, pixelFingerprint(jumped.bytes), 'fingerprint follows a backward sample jump within one wall second');
      }
    }
    if (fixture.surface==='wallpaper' || fixture.surface==='dashboard') {
      const current=()=>page.locator('[data-painting]').evaluate(c=>Array.from(
        c.getContext('2d').getImageData(0,0,c.width,c.height).data));
      const original=await current();
      const choose=id=>page.selectOption('[data-scene]',id);
      await page.route('**/last-ferry.qfp.gz',r=>r.fulfill({body:compressed}),{times:1});
      await choose('last-ferry');
      await page.waitForSelector('[data-retry]:visible');
      assert.match(await page.textContent('[data-message]'),/Stale program/);
      assert.equal(await page.inputValue('[data-scene]'),'north-mole');
      assert.deepEqual(await current(),original);
      await page.click('[data-retry]');
      await page.waitForSelector('[data-current="last-ferry"]');
      const text=page.locator('[data-phases]');
      await text.fill('crossing:1/4 wind:-1/3 current:2/7');
      await text.press('Enter');
      assert.equal(await text.inputValue(),'crossing:1/4 wind:2/3 current:2/7');
      const ferryDir=join(temp,'ferry-'+fixture.surface);
      await mkdir(ferryDir);
      await symlink(join(project,'experiments/living/ferry/last-ferry.qfp.gz'),join(ferryDir,'demo.qfp.gz'));
      const pose=spawnSync(nativePath,['--draw-phases','demo','1','4','2','7','2','3'],{
        env:{...process.env,PP_PACK_DIR:ferryDir},timeout:5000});
      assert.equal(pose.status,0,String(pose.stderr));
      assert.equal(digest(Buffer.from(await current())),digest(pose.stdout));
      await text.fill('absent:1/4');
      await text.press('Enter');
      assert.match(await page.textContent('[data-message]'),/Unknown clock/);
      assert.equal(digest(Buffer.from(await current())),digest(pose.stdout));
      await surface.evaluate(root=>root.phasepaint.drive({crossing:[1n,4n]}));
      await page.evaluate(()=>{window.dispatchEvent(new Event('pagehide'));__setWallNow(7654321)});
      const frozen=await page.textContent('[data-sample]');
      await page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
      assert.equal(await page.textContent('[data-sample]'),frozen);
      await page.evaluate(()=>window.dispatchEvent(new Event('pageshow')));
      const tick=wallSample(7654321,144);
      assert.equal(await page.textContent('[data-sample]'),String(tick));
      const partial=spawnSync(nativePath,['--draw-phases','demo','1','4',String(tick%240n),'240',String(tick%432n),'432'],{
        env:{...process.env,PP_PACK_DIR:ferryDir},timeout:5000});
      assert.equal(partial.status,0,String(partial.stderr));
      assert.equal(digest(Buffer.from(await current())),digest(partial.stdout));
      await page.reload();
      await page.evaluate(()=>__setWallNow(7654321));
      await page.waitForFunction(t=>document.querySelector('[data-sample]').textContent===t,String(tick));
      await page.waitForSelector('[data-ready="true"]');
      assert.equal(await text.inputValue(),'crossing:1/4');
      assert.equal(digest(Buffer.from(await current())),digest(partial.stdout));
      const url=page.url();
      await surface.evaluate(async root=>{
        root.phasepaint.drive({wind:[1,3]}, {live:true});
        root.phasepaint.drive({crossing:[1,4],wind:[-1,3],current:[2,7]}, {live:true});
        await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
      });
      assert.equal(page.url(),url);
      assert.equal(digest(Buffer.from(await current())),digest(pose.stdout));
      await page.click('[data-pause]');
      await page.evaluate(()=>__setWallNow(7655000));
      assert.equal(await page.textContent('[data-sample]'),String(tick));
      await page.click('[data-pause]');
      assert.equal(await page.textContent('[data-sample]'),String(wallSample(7655000,144)));
      const switched=await surface.evaluate(root=>Promise.all([
        root.phasepaint.select('north-mole'),root.phasepaint.select('reed-light')]));
      assert.deepEqual(switched,[false,true]);
      assert.equal(await page.inputValue('[data-scene]'),'reed-light');
      assert.equal(await text.inputValue(),'');
      assert.equal(await page.locator('[data-painting]').evaluate(c=>c.width),64);
      await choose('glasswater');
      await page.waitForSelector('[data-current="glasswater"]');
      await text.fill('boat:1/4 flight:1/4 glint:0/1');
      await text.press('Enter');
      const pixels=await current();
      assert.equal(pixels.length,160*96*4);
      const at=(43*160+80)*4;
      assert.deepEqual(pixels.slice(at,at+4),[243,255,255,255]);
      assert.deepEqual(pageErrors,[]);
    }
  }
  assert.equal(hashes.get('wallpaper@0'), hashes.get('dashboard@0'), 'both surfaces agree at the same frozen UTC');
});

test('wall samples use exact integer flooring and reject invalid clocks', () => {
  assert.equal(wallSample(1000, 12), 12n);
  assert.equal(wallSample(1001, 12), 12n);
  assert.equal(wallSample(1000n, 144), 144n);
  assert.throws(() => wallSample(1.5, 12), RangeError);
  assert.throws(() => wallSample(-1, 12), RangeError);
  assert.throws(() => wallSample(1, 0), RangeError);
  assert.equal(offsetWallSample(0, -500, 144), 0n, 'negative node skew clamps at the Unix epoch');
  assert.equal(offsetWallSample(1000, -500, 144), 72n, 'signed offsets retain exact integer sampling');
  assert.equal(offsetWallSample(1000n, 500, 144), 216n);
  assert.throws(() => offsetWallSample(1000, 0.5, 144), RangeError);
});

test('LED matrix mapping remains centered, gamma-adjusted, and bounded', () => {
  const source = new Uint8ClampedArray(4 * 2 * 4);
  source.fill(255);
  const output = mapToLed(source, 4, 2, 4, 4, 2);
  assert.equal(output.length, 4 * 4 * 3);
  assert.deepEqual([...output.slice(0, 12)], Array(12).fill(0));
  assert.deepEqual([...output.slice(12, 24)], Array(12).fill(255));
  assert.deepEqual([...output.slice(24, 36)], Array(12).fill(255));
  assert.deepEqual([...output.slice(36, 48)], Array(12).fill(0));
  assert.throws(() => mapToLed(source, 4, 2, 65, 65), /4096/);
  assert.throws(() => mapToLed(source, 4, 2, 0, 4), /dimensions/);
  assert.throws(() => mapToLed(source, 4, 2, 4, 4, 4), /gamma/);
});

test('named phase holds normalize exactly, reject unsafe values and release omitted clocks',()=>{
  const keys=['wind','current'];
  const phases=phaseInputs(keys,parseInputs('wind:-1/3 current:4294967296/8589934592'));
  assert.deepEqual(phases,{wind:[2n,3n],current:[1n,2n]});
  assert.deepEqual(phaseInputs(keys,parseInputs('')),{});
  assert.throws(()=>phaseInputs(keys,{wind:[1,0]}),/positive/);
  assert.throws(()=>phaseInputs(keys,{wind:[1,4294967296]}),/u32/);
  assert.throws(()=>phaseInputs(keys,{wind:[.2,1]}),/exact/);
  assert.throws(()=>phaseInputs(keys,{tide:[0,1]}),/Unknown/);
  assert.throws(()=>parseInputs('wind:1/2 wind:1/3'),/once/);
});
