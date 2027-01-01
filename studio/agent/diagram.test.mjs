import test from 'node:test';
import assert from 'node:assert/strict';
import { blank, compare, example, inspect, edit, render, portable, validate } from './diagram.mjs';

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

const structure = { mode: 'structure' };
const add = item => ({ op: 'add', item });
const box = (id, x, text) => ({
  type: 'box', id, x, y: 180, w: 200, h: 110, text, tone: 'ocean', align: 'center', lang: 'en', size: 23,
});
const threeItems = [
  add(box('source', 80, 'Source')),
  add(box('target', 600, 'Target')),
  add({ id: 'flow', type: 'link', from: 'source', to: 'target', route: 'straight',
    reverse: false, period: 1500, tone: 'pine' }),
];

test('a blank drawing becomes a portable interactive diagram that remains editable', async () => {
  const initial = blank();
  const drawing = edit(initial, [
    ...threeItems,
    { op: 'retitleCue', id: 'start', title: 'Transfer', caption: 'Follow the first message.' },
    { op: 'addCue', id: 'end', title: 'Delivery', caption: 'Count accepted messages.' },
    { ...add(box('counter', 340, 'Received')), cue: 'end' },
    { op: 'rebind', id: 'counter', cue: 'end', binding: { signal: 'done', type: 'u32', unit: 'messages' } },
  ], [], structure);
  assert.deepEqual(initial, blank());
  assert.equal(drawing.revision, 2);
  assert.deepEqual(compare(initial, drawing).added, ['source', 'target', 'flow', 'counter']);
  assert.deepEqual(compare(initial, drawing).cues, ['start', 'end']);
  assert.equal(object(inspect(drawing), 'counter').value, 764);
  const updated = edit(drawing, [{ id: 'source', set: { text: 'Producer' } }]);
  assert.deepEqual(compare(drawing, updated).routes,
    [{ id: 'flow', before: 'Source → Target', after: 'Producer → Target' }]);
  const { chromium } = await import('playwright');
  const browser = await chromium.launch({ executablePath: process.env.CHROME });
  try {
    const page = await browser.newPage({ offline: true });
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.setContent(portable(updated));
    assert.deepEqual(errors, []);
    assert.equal(await page.locator('[data-id="flow"]').getAttribute('aria-label'), 'Producer → Target');
    assert.equal(await page.locator('[data-id="counter"]').count(), 0);
    await page.locator('nav button').last().click();
    assert.match(await page.locator('[data-id="counter"]').getAttribute('aria-label'), /764 messages/);
    await page.selectOption('#snapshot', 'missing');
    assert.match(await page.locator('[data-id="counter"]').getAttribute('aria-label'), /Unavailable/);
  } finally {
    await browser.close();
  }
});

test('moved endpoints change both shared and overlay routes, with indirect protections', () => {
  const original = example();
  const move = [{ op: 'move', id: 'worker', x: 360, y: 200 }];
  assert.throws(() => edit(original, move), /proposal/);
  for (const id of ['worker', 'hold', 'take', 'drain', 'unknown']) {
    assert.throws(() => edit(original, move, [id], structure), /protected/);
  }
  const moved = edit(original, move, ['inbox'], structure);
  const report = compare(original, moved);
  assert.deepEqual(report.changed, ['worker', 'take', 'deliver', 'hold', 'send-review']);
  assert.deepEqual(report.cues, ['normal', 'retry', 'drain']);
  const rebound = edit(moved, [{ op: 'rebind', id: 'take', from: 'inbox', to: 'delivered' }], [], structure);
  assert.deepEqual(compare(moved, rebound).routes, [
    { id: 'take', before: 'Inbox → Worker', after: 'Inbox → Delivered' },
  ]);
  const unbound = edit(rebound, [{ op: 'rebind', id: 'inbox', binding: null }], [], structure);
  assert.equal(object(inspect(unbound), 'inbox').binding, undefined);
  original.items.find(o => o.id === 'take').locked = true;
  assert.throws(() => edit(original, move, [], structure), /locked/);
  assert.throws(() => edit(original, [{ op: 'remove', id: 'take' }], [], structure), /locked/);
});

test('deletions, ordering and cue removal distinguish missing IDs from reordered survivors', () => {
  const source = example();
  const order = [{ op: 'order', id: 'worker', index: 0 }];
  const reordered = edit(source, order, [], structure);
  assert.deepEqual(compare(source, reordered).changed, ['inbox', 'worker']);
  assert.throws(() => edit(source, order, ['inbox'], structure), /protected/);
  const reduced = edit(source, [
    { op: 'remove', cue: 'retry', id: 'hold' },
    { op: 'remove', cue: 'retry', id: 'rejoin' },
    { op: 'remove', cue: 'retry', id: 'shelf' },
  ], [], structure);
  assert.deepEqual(compare(source, reduced).changed, ['shelf', 'hold', 'rejoin']);
  assert.deepEqual(compare(source, reduced).cues, ['retry']);
  const remove = [{ op: 'removeCue', id: 'drain' }];
  const fewer = edit(source, remove, [], { ...structure, cue: 'drain' });
  assert.deepEqual(compare(source, fewer, { cue: 'drain' }).removed, ['heading-3', 'review', 'send-review', 'note-3']);
  assert.deepEqual(compare(source, fewer).cues, ['drain']);
  assert.throws(() => edit(source, remove, ['review'], structure), /protected/);
  source.cues.at(-1).items[0].locked = true;
  assert.throws(() => edit(source, remove, [], structure), /locked/);
});

test('structural edits are atomic, scoped and reject invalid bindings, locks and topology', () => {
  const source = example();
  for (const [bad, pattern] of [
    [{ op: 'removeCue', id: undefined }, /identifiers/],
    [{ op: 'remove', id: 'worker' }, /connector/],
    [{ op: 'remove', id: 'shelf' }, /scope/],
    [{ op: 'remove', id: 'missing' }, /Missing/],
    [{ op: 'rebind', id: 'take', from: 'inbox', to: 'shelf' }, /scope/],
    [{ op: 'rebind', id: 'hold', cue: 'retry', from: 'review', to: 'worker' }, /scope/],
    [{ op: 'rebind', id: 'worker', binding: { signal: 'busy', unit: 'messages', type: 'u32' } }, /queue/],
    [{ op: 'move', id: 'worker', x: -1, y: 12 }, /outside/],
    [{ op: 'move', id: 'worker', x: 2, y: 3, locked: false }, /Invalid/],
    [{ op: 'addCue', id: 'retry', title: '', caption: '' }, /duplicate/],
    [{ op: 'order', id: 'worker', index: 40 }, /index/],
    [{ op: 'order', id: 'worker', index: 1 }, /nothing/],
  ]) assert.throws(() => edit(source, [bad], [], structure), pattern);
  assert.throws(() => edit(source, [threeItems[0], { op: 'remove', id: 'note-2', cue: 'retry' }],
    [], { ...structure, cue: 'normal' }), /selected cue/);
  assert.deepEqual(source, example());
  assert.throws(() => edit(blank(), [{ op: 'removeCue', id: 'start' }], [], structure), /cues/);
});
