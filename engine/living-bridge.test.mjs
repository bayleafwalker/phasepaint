import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { gunzipSync } from 'node:zlib';
import { compileNative } from '../experiments/living/native.mjs';
import { collect } from '../experiments/living/collection.mjs';
import { pack } from '../experiments/living/bundle.mjs';
import { MAX_SCENE_BYTES, MAX_LIVING_BYTES, SceneInputError, compileLivingFile, lowerLivingScene, parseLivingScene, readLivingScene, selectLivingScene } from './living-bridge.mjs';

const fixturePath = new URL('../experiments/living/scene.json', import.meta.url);
const source = fs.readFileSync(fixturePath);
const fixture = JSON.parse(source);

test('engine bridge reads and validates the canonical living fixture', () => {
  assert.deepEqual(readLivingScene(fixturePath), fixture);
  assert.deepEqual(parseLivingScene(source), fixture);
});

test('engine bridge keeps parse failures and schema paths explicit', () => {
  assert.throws(() => parseLivingScene(Buffer.from('{"version":1')), error =>
    error instanceof SceneInputError && error.code === 'json' && error.path === '$');
  const malformed = structuredClone(fixture);
  malformed.layers[1].clock = 'absent';
  assert.throws(() => parseLivingScene(Buffer.from(JSON.stringify(malformed))), error =>
    error instanceof SceneInputError && error.code === 'schema' && error.path === 'layers[1].clock');
});

test('engine bridge rejects oversized input before JSON parsing or allocation', () => {
  assert.throws(() => parseLivingScene(Buffer.alloc(MAX_SCENE_BYTES + 1)), error =>
    error instanceof SceneInputError && error.code === 'size-limit');
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'phasepaint-engine-'));
  const oversized = path.join(directory, 'oversized.json');
  try {
    const fd = fs.openSync(oversized, 'w');
    fs.ftruncateSync(fd, MAX_SCENE_BYTES + 1);
    fs.closeSync(fd);
    assert.throws(() => readLivingScene(oversized), error => error.code === 'size-limit');
  } finally {
    fs.rmSync(directory, { recursive: true, force: true });
  }
});

test('engine lowering delegates to the canonical native compiler byte for byte', () => {
  const lowered = lowerLivingScene(fixture);
  assert.deepEqual(lowered, compileNative(fixture));
  const qfp = gunzipSync(lowered);
  assert.equal(qfp.readUInt32LE(0), 0x31504651);
  assert.equal(qfp.readUInt32LE(4), 1720);
  assert.equal(qfp.readUInt32LE(8), 720);
  assert.equal(qfp.readUInt32LE(12), 384);
});

test('engine CLI input selects one verified scene from single and collection bundles', async () => {
  assert.deepEqual(await selectLivingScene(await pack(fixture)), fixture);
  const second = structuredClone(fixture);
  second.id = 'second';
  const collection = await collect([fixture, second]);
  await assert.rejects(() => selectLivingScene(collection), /collection has multiple scenes/);
  assert.deepEqual(await selectLivingScene(collection, 'second'), second);
  await assert.rejects(() => selectLivingScene(collection, 'missing'), /was not found/);
  assert.throws(() => parseLivingScene(Buffer.alloc(MAX_SCENE_BYTES + 1)), error => error.code === 'size-limit');
  await assert.rejects(() => selectLivingScene(Buffer.alloc(MAX_LIVING_BYTES + 1)), error => error.code === 'size-limit');
});

test('engine CLI writes a named QFP gzip and refuses a non-QFP or existing output', async () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'phasepaint-engine-cli-'));
  const inputPath = path.join(directory, 'fixture.living');
  const outputPath = path.join(directory, 'selected.qfp.gz');
  try {
    fs.writeFileSync(inputPath, await pack(fixture));
    const result = await compileLivingFile(inputPath, outputPath);
    assert.equal(result.id, fixture.id);
    assert.deepEqual(fs.readFileSync(outputPath), lowerLivingScene(fixture));
    await assert.rejects(() => compileLivingFile(inputPath, path.join(directory, 'wrong.qfp')),
      error => error instanceof SceneInputError && error.code === 'extension');
    await assert.rejects(() => compileLivingFile(inputPath, outputPath), /EEXIST/);
  } finally {
    fs.rmSync(directory, { recursive: true, force: true });
  }
});
