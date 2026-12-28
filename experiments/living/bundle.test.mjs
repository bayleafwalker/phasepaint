import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { pack, unpack } from './bundle.mjs';

const fixture = JSON.parse(await readFile(new URL('./legacy.json', import.meta.url), 'utf8'));

test('packs and unpacks the scene fixture without changing scene order or values', async () => {
  const bytes = await pack(structuredClone(fixture));
  assert.ok(bytes instanceof Uint8Array);
  assert.deepEqual(await unpack(bytes), fixture);
});

test('rejects invalid input scenes before packing', async () => {
  const invalid = structuredClone(fixture);
  invalid.layers[0].extra = true;
  await assert.rejects(() => pack(invalid), /layers\[0\]/);
});

test('rejects truncated bundles and byte corruption', async () => {
  const bytes = await pack(fixture);
  await assert.rejects(() => unpack(bytes.slice(0, -1)), /bundle is not complete valid UTF-8 JSON/);
  const corrupted = bytes.slice();
  corrupted[Math.floor(corrupted.length / 2)] ^= 1;
  await assert.rejects(() => unpack(corrupted));
});

test('rejects out of bounds data and malformed envelope shapes', async () => {
  await assert.rejects(() => unpack(new Uint8Array()));
  await assert.rejects(() => unpack(new TextEncoder().encode('{"v":1,"scene":{},"sha256":"bad"}')),
    /invalid shape/);
});
