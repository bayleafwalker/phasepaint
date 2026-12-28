import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
import { compileNative, referenceFrame } from './native.mjs';

const scene = JSON.parse(await readFile(new URL('./scene.json', import.meta.url), 'utf8'));
const PLAYER = process.env.PLAYER;
const ticks = [0, 1, 85, 86, 96, 97, 108, 151, 152, 162, 163, 164, 1_000_000_000_000];

test('native player seeks match the JavaScript renderer and reject malformed packs', { skip: !PLAYER }, async () => {
  const pack = compileNative(scene);
  const dir = await mkdtemp(join(tmpdir(), 'living-native-'));
  try {
    const path = join(dir, 'demo.qfp.gz');
    await writeFile(path, pack);
    for (const tick of ticks) {
      const actual = execFileSync(PLAYER, ['--seek', 'demo', String(tick)], {
        env: { ...process.env, PP_PACK_DIR: dir }, maxBuffer: 6_000_000, timeout: 30_000,
      });
      assert.deepEqual(actual, referenceFrame(scene, tick), `native frame mismatch at ${tick}`);
    }
    await writeFile(path, Buffer.from('not a gzip pack'));
    const malformed = spawnSync(PLAYER, ['--seek', 'demo', '0'], {
      env: { ...process.env, PP_PACK_DIR: dir }, encoding: 'utf8', timeout: 30_000,
    });
    assert.equal(malformed.status, 1, `malformed native pack should fail: ${malformed.stderr}`);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('native compiler emits the expected QFP1 dimensions and distinct layer clocks', async () => {
  const { gunzipSync } = await import('node:zlib');
  const raw = gunzipSync(compileNative(scene));
  assert.equal(raw.readUInt32LE(0), 0x31504651);
  assert.deepEqual([raw.readUInt32LE(4), raw.readUInt32LE(8), raw.readUInt32LE(12)], [1720, 720, 384]);
  assert.equal(raw.readUInt32LE(16), 4);
  const trailer = raw.length - 4 * (2 + 4 * 2);
  assert.equal(raw.readUInt32LE(trailer), 0x534b4c43);
  assert.deepEqual(Array.from({ length: 4 }, (_, i) => raw.readUInt32LE(trailer + 4 + i * 4)), [163, 163, 163, 97]);
  assert.equal(raw.readUInt32LE(trailer + 20), 0x544e4954);
});

test('native compiler rejects oversized, reordered, and overlapping scenes before packing', () => {
  assert.throws(() => compileNative({ ...scene, width: 257 }), /at most 256x128/);
  const reordered = { ...scene, layers: [...scene.layers.slice(1), scene.layers[0]] };
  assert.throws(() => compileNative(reordered), /sky plate as the first layer/);
  const overlap = { ...scene, layers: scene.layers.map(layer => layer.id === 'wick'
    ? { ...layer, rect: [23, 21, 8, 7] } : layer) };
  assert.throws(() => compileNative(overlap), /animated layers overlap/);
});
