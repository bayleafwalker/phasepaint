import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { release, releaseJson, verifyRelease } from './release.mjs';

const scene = JSON.parse(await readFile(new URL('./legacy.json', import.meta.url), 'utf8'));

test('release packages, reopens, and exactly replays clock wraps and a late seek', async () => {
  const result = await release(structuredClone(scene));
  assert.ok(result.bundle instanceof Uint8Array);
  assert.equal(result.measurements.bundleBytes, result.bundle.byteLength);
  assert.equal(result.measurements.frameCount, result.measurements.frames.length);
  assert.ok(result.measurements.frames.every(frame => frame.exact && frame.pixels === scene.width * scene.height));
  const ticks = result.measurements.frames.map(frame => frame.tick);
  assert.ok(ticks.includes(96) && ticks.includes(97));
  assert.ok(ticks.includes(151) && ticks.includes(152));
  assert.ok(ticks.includes(1_000_000_000_000));
  assert.deepEqual(await verifyRelease(scene, result.bundle), {
    ok: true,
    frames: result.measurements.frames,
  });
});

test('JSON release output carries a portable encoded bundle and measurements', async () => {
  const record = await releaseJson(scene);
  assert.match(record.bundleBase64, /^[A-Za-z0-9+/]+={0,2}$/);
  assert.equal(record.measurements.frameCount, record.measurements.frames.length);
});

test('release verification rejects forced bundle corruption', async () => {
  const { bundle } = await release(scene);
  const corrupted = bundle.slice();
  corrupted[Math.floor(corrupted.length / 2)] ^= 1;
  await assert.rejects(() => verifyRelease(scene, corrupted), /bundle|UTF-8|JSON|SHA-256/i);
});

test('release rejects an invalid scene before bundling', async () => {
  const invalid = structuredClone(scene);
  invalid.layers[0].extra = true;
  await assert.rejects(() => release(invalid), /layers\[0\]/);
});
