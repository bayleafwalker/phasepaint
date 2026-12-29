import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { generateLayer, verifyGeneratedLayer } from './generate.mjs';

const scene = JSON.parse(await readFile(new URL('./legacy.json', import.meta.url), 'utf8'));
const layer = scene.layers.find((item) => item.kind === 'ripple');

test('generated ripple asset is deterministic, cropped, and carries source and recipe provenance', () => {
  const first = generateLayer(scene, layer.id);
  assert.deepEqual(first, generateLayer(scene, layer.id));
  assert.equal(first.format, 'phasepaint-generated-layer');
  assert.equal(first.recipe.kind, 'ripple');
  assert.equal(first.recipe.version, 1);
  assert.equal(first.recipe.seed, layer.seed);
  assert.equal(first.recipe.clock.id, layer.clock);
  assert.equal(first.recipe.cycleLength, 163);
  assert.deepEqual([first.asset.width, first.asset.height], layer.rect.slice(2));
  assert.equal(first.asset.frames.length, 163);
  for (const frame of first.asset.frames) {
    const bytes = Buffer.from(frame.base64, 'base64');
    assert.equal(bytes.length, first.asset.width * first.asset.height);
    assert.match(frame.sha256, /^[0-9a-f]{64}$/);
    assert.equal(createHash('sha256').update(bytes).digest('hex'), frame.sha256);
    assert.ok(bytes.some((value) => value === 255));
    assert.ok(bytes.some((value) => value === 0));
    assert.ok([...bytes].every((value) => value === 0 || value === 255));
  }
});

test('generated asset verifies against its scene and rejects frame or provenance edits', () => {
  const artifact = generateLayer(scene, layer.id);
  assert.deepEqual(verifyGeneratedLayer(scene, layer.id, artifact), {
    ok: true, layerId: layer.id, frames: 163, width: layer.rect[2], height: layer.rect[3],
  });
  const changed = structuredClone(artifact);
  changed.asset.frames[3].base64 += 'A';
  assert.throws(() => verifyGeneratedLayer(scene, layer.id, changed), /does not match/);
  const changedSource = structuredClone(scene);
  changedSource.layers.find((item) => item.id === layer.id).seed++;
  assert.throws(() => verifyGeneratedLayer(changedSource, layer.id, artifact), /does not match/);
});

test('generation is limited to validated ripple layers', () => {
  assert.throws(() => generateLayer(scene, 'missing'), /unknown layer id/);
  assert.throws(() => generateLayer(scene, 'sky'), /not a ripple recipe/);
  const invalid = structuredClone(scene);
  invalid.layers[1].seed = -1;
  assert.throws(() => generateLayer(invalid, layer.id), /seed/);
});

import { render } from './render.mjs';
test('every baked phase agrees with the live alpha plane, including clock offset', () => {
  const { recipe, asset } = generateLayer(scene, layer.id);
  const [x,y,w,h] = layer.rect;
  for (let t=0;t<recipe.clock.period;t++) {
    const pixels = render(scene, t, layer.id);
    const frame = Buffer.from(asset.frames[(t+recipe.clock.offset)%recipe.clock.period].base64,'base64');
    for(let i=0;i<w*h;i++) assert.equal(frame[i],pixels[4*((y+Math.floor(i/w))*scene.width+x+i%w)+3]);
  }
  const huge=structuredClone(scene);
  huge.clocks[1].period=4097;
  assert.throws(()=>generateLayer(huge,layer.id),/bake exceeds/);
});

test('a small crop can bake all 4096 poses while a large crop stays bounded', () => {
  const doc = structuredClone(scene);
  doc.clocks[1].period = 4096;
  const water = doc.layers.find(item => item.kind === 'ripple');
  water.rect = [0, 0, 2, 1];
  assert.equal(generateLayer(doc, water.id).asset.frames.length, 4096);
  doc.height = 33;
  water.rect = [0, 0, 64, 33];
  assert.throws(() => generateLayer(doc, water.id), /8 MiB/);
});
