import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
import { compileNative, referenceFrame } from './native.mjs';

const scene = JSON.parse(await readFile(new URL('./legacy.json', import.meta.url), 'utf8'));
const PLAYER = process.env.PLAYER;
const ticks = [0, 1, 85, 86, 96, 97, 108, 151, 152, 162, 163, 164, 1_000_000_000_000];
const coverage = values => btoa(String.fromCharCode(...values));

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
      assert.ok(actual.equals(referenceFrame(scene, tick)), `native frame mismatch at ${tick}`);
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
  assert.throws(() => compileNative(reordered), /full-scene first plate/);
  const overlap = { ...scene, layers: scene.layers.map(layer => layer.id === 'wick'
    ? { ...layer, rect: [23, 21, 8, 7] } : layer) };
  assert.throws(() => compileNative(overlap), /LCM above 384/);
});

test('native player preserves ordered static plates and overlapping animated layers', { skip: !PLAYER }, async () => {
  const layered = {
    version: 1, id: 'layer-order', width: 8, height: 8, hz: 12,
    clocks: [
      { id: 'slow', period: 3, offset: 1 },
      { id: 'fast', period: 4, offset: 2 },
    ],
    layers: [
      { id: 'sky', kind: 'plate', color: '#102030', rect: [0, 0, 8, 8] },
      { id: 'lower', kind: 'pose', color: '#ee3030', rect: [1, 1, 4, 4], clock: 'slow', path: [[0, 0], [1, 0]] },
      { id: 'inset', kind: 'plate', color: '#20d060', rect: [2, 2, 3, 3] },
      { id: 'upper', kind: 'articulated', color: '#3050ff', rect: [3, 3, 3, 3], clock: 'fast',
        joints: [{ id: 'root', parent: null, pivot: [1, 1], path: [[0, 0, 0], [0, 0, 1]] }],
        parts: [{ id: 'arm', joint: 'root', rect: [1, 1, 2, 1], coverage: coverage([255, 255]) }] },
      { id: 'corner', kind: 'plate', color: '#f0d040', rect: [0, 0, 1, 1] },
      { id: 'stars', kind: 'mask', color: '#ffffff', rect: [6, 0, 2, 2], coverage: coverage([255, 0, 0, 255]) },
    ],
    events: [],
  };
  const dir = await mkdtemp(join(tmpdir(), 'living-native-overlap-'));
  try {
    await writeFile(join(dir, 'demo.qfp.gz'), compileNative(layered));
    for (let tick = 0; tick < 25; tick++) {
      const actual = execFileSync(PLAYER, ['--seek', 'demo', String(tick)], {
        env: { ...process.env, PP_PACK_DIR: dir }, maxBuffer: 6_000_000, timeout: 30_000,
      });
      assert.ok(actual.equals(referenceFrame(layered, tick)), `ordered layers mismatch at ${tick}`);
    }
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('native bake rejects excessive work before sampling', () => {
  const subject = { ...scene, width:256, height:128,
    clocks:[{id:'spin',period:384,offset:0}],events:[],
    layers:[{...scene.layers[0],rect:[0,0,256,128]},
      ...Array.from({length:6},(_,i)=>({...scene.layers[2],id:'flame-'+i,clock:'spin'}))] };
  assert.throws(()=>compileNative(subject),/64 million/);
});
