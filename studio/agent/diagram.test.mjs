import test from 'node:test';
import assert from 'node:assert/strict';
import { example, inspect, edit, render, portable, validate } from './diagram.mjs';

const rename = [{ id: 'worker', set: { text: 'Sorter' } }];
const object = (report, id) => report.objects.find(item => item.id === id);

test('one proposal changes three views and four route descriptions, preserving the queue', () => {
  const source = example();
  const next = edit(source, rename, ['inbox', 'rejoin']);
  const report = inspect(next, { cue: 'retry' });
  assert.equal(object(inspect(source), 'worker').text, 'Worker');
  assert.equal(report.revision, source.revision + 1);
  assert.equal(report.cues.filter(c => c.visible.includes('worker')).length, 3);
  assert.deepEqual(report.objects.filter(o => o.description?.includes('Sorter')).map(o => o.id),
    ['take', 'deliver', 'hold', 'send-review']);
  assert.equal(object(report, 'inbox').value, 57);
  assert.equal(object(inspect(next, { snapshot: 'valid' }), 'inbox').value, 0);
  assert.equal(object(inspect(next, { snapshot: 'missing' }), 'inbox').value, null);
  assert.match(portable(next), /Sorter/);
});

test('reject direct, indirect and unknown protections, invalid structures and out-of-scope edits', () => {
  const source = example();
  for (const id of ['worker', 'send-review', 'typo']) {
    assert.throws(() => edit(source, rename, [id]), /protected/);
  }
  assert.throws(() => edit(source, [{ id: 'worker', set: { x: 5 } }]), /scope/);
  const reverse = [{ id: 'hold', set: { reverse: true } }];
  assert.throws(() => edit(source, reverse), /visible/);
  const next = edit(source, reverse, [], { cue: 'retry' });
  assert.equal(object(inspect(next), 'hold').description, 'Wait → Worker');
  source.items.find(item => item.id === 'take').to = 'missing';
  assert.throws(() => validate(source), /connector/);
});

test('native Drawing desk preview at held time', async () => {
  const source = example();
  const options = { cue: 'retry', ms: 0 };
  const frame = await render(source, options);
  assert.equal(frame.mimeType, 'image/png');
  const png = Buffer.from(frame.data, 'base64');
  assert.equal(png.readUInt32BE(16), 960);
  assert.equal(png.readUInt32BE(20), 540);
  assert.notEqual((await render(edit(source, rename), options)).data, frame.data);
});
