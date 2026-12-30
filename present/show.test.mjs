import test from 'node:test';
import assert from 'node:assert/strict';
import { createShow } from './show.mjs';

const cue = at => ({ id: 'cue-' + at, at, title: 'Arrival', body: 'At the pier' });
const show = changes => ({
  format: 'phasepaint.show/1', title: 'Mail', duration: 1000,
  cues: [cue(0)], palette: {}, tracks: {}, art: [], ...changes,
});
const reject = changes => assert.throws(() => createShow(show(changes)), JSON.stringify(changes).slice(0, 100));

test('cue boundaries, required fields and names', () => {
  for (const key of Object.keys(show())) {
    const data = show();
    delete data[key];
    assert.throws(() => createShow(data), key);
  }
  const last = { at: 3599999, id: 'a'.repeat(48), title: 't'.repeat(60),
    body: 'b'.repeat(180), notes: 'n'.repeat(2000) };
  const cues = [...Array.from({ length: 23 }, (_, i) => cue(i)), last];
  const valid = { duration: 3600000, cues, title: 't'.repeat(80) };
  createShow(show(valid));
  for (const key of ['id', 'title', 'body', 'notes'])
    reject({ ...valid, cues: [cue(0), { ...last, [key]: last[key] + 'a' }] });
  reject({ ...valid, title: valid.title + 'x' });
  reject({ ...valid, cues: Array.from({ length: 25 }, (_, i) => cue(i)) });
  for (const duration of [0, -1, 0.1, 3600001, '1000']) reject({ duration });
  for (const cues of [[], [cue(1)], [cue(0), cue(1000)], [cue(0), cue(5), cue(4)],
    [cue(0), { ...cue(2), at: 0 }], [cue(0), { ...cue(0), at: 1 }]]) reject({ cues });
  for (const id of ['Bad', '2rows', '-1', 'a_b', 'a/b', 'a b', '']) reject({ cues: [{ ...cue(0), id }] });
  reject({ art: [{ id: 'cue-0', text: 'duplicate' }] });
  reject({ art: [{ id: 'x', group: [{ id: 'x', text: '' }] }] });
});

test('aggregate budgets include children, clips and all tracks', () => {
  const entries = (n, v) => Object.fromEntries(Array.from({ length: n }, (_, i) => ['k' + i, v]));
  const keys = Array.from({ length: 12000 }, (_, i) => [i, -i]).flat();
  const tracks = { ...entries(255, { keys: [0, 1] }), long: { keys: keys.slice(510) } };
  const palette = entries(256, ['#AABBCC', '#001122']);
  createShow(show({ duration: 12000, tracks, palette }));
  reject({ duration: 12000, tracks: { ...tracks, long: { keys: keys.slice(508) } } });
  reject({ tracks: entries(257, { keys: [0, 1] }) });
  reject({ palette: { ...palette, extra: '#ffffff' } });
  const children = Array.from({ length: 1599 }, () => ({ text: 'x' }));
  createShow(show({ art: [{ group: children }] }));
  reject({ art: [{ group: [...children, { text: '' }] }] });
  let art = [{ text: 'x'.repeat(256) }];
  for (let i = 1; i < 12; i++) art = [{ group: art }];
  createShow(show({ art }));
  reject({ art: [{ group: art }] });
  reject({ art: [{ text: 'x'.repeat(257) }] });
  const path = 'M0 0'.repeat(6000);
  const seven = Array.from({ length: 7 }, () => ({ path }));
  const withClip = clip => ({ art: [...seven, { text: 'x', clip }] });
  createShow(show(withClip(path.slice(0, 12000))));
  reject(withClip(path.slice(0, 12000) + 'Z'));
  reject({ art: [{ path: path + 'Z' }] });
});

test('UTF-8 budget counts bytes even for short multibyte labels', () => {
  const data = show({ art: Array.from({ length: 1000 }, () => ({ text: '街'.repeat(170) })) });
  const remaining = 524288 - Buffer.byteLength(JSON.stringify(data));
  for (let i = 0; i < remaining; i++) data.art[i % data.art.length].text += 'x';
  assert.equal(Buffer.byteLength(JSON.stringify(data)), 524288);
  createShow(data);
  data.art[0].text += 'y';
  assert.ok(data.art[0].text.length <= 256);
  assert.throws(() => createShow(data));
});

test('reject invalid tracks, malformed bindings and executable surfaces before mounting', () => {
  for (const keys of [[], [0], [1, 2, 1, 3], [4, 1, 3, 0], [1001, 0], [-1, 2],
    [0.1, 1], [1, NaN], [1, Infinity], [1, '2']]) reject({ tracks: { speed: { keys } } });
  for (const props of [{ period: 0 }, { period: 1.5 }, { period: 4 }, { curve: 'cubic' }, { expr: 'x()' }])
    reject({ tracks: { speed: { keys: [0, 1, 5, 2], ...props } } });
  for (const color of ['red', '#1234', '#eeeeee66', 'url(https://example.invalid/paint)',
    ['#000000'], Array(9).fill('#222222'), ['#ffffff', 'var(--x)']]) reject({ palette: { paper: color } });
  const tracks = { valid: { keys: [0, 1] } };
  for (const x of ['constructor', 'unknown', ['valid', 2], ['valid', 2, 0, 1], ['absent', 2, 3],
    ['valid', null, 2], ['valid', 1, Infinity], 'fetch(1)', {}]) reject({ tracks, art: [{ text: 'a', x }] });
  for (const o of [{}, { path: 'M0 0', text: 'x' }, { group: [], text: 'x' }, { group: 'bad' },
    { text: 'x', style: 'url(#bad)' }, { text: 'x', onclick: 'alert(1)' }, { text: 'x', note: 1 },
    { text: 'x', fill: 'url(#bad)' }, { text: 'x', weight: 300 }, { text: 'x', align: 'left' },
    { path: 'M0 0', dash: [1, 0] }, { path: 'M0 0', stroke: 'constructor' },
    { path: 'M0 0"><script>' }, { text: 'x', clip: 'url(https://example.invalid)' }])
    reject({ art: [{ group: [o] }] });
  reject(JSON.parse('{"__proto__":{"bad":true}}'));
  reject({ tracks: JSON.parse('{"__proto__":{"keys":[0,1]}}') });
});

test('reserved colour name and numeric limits', () => {
  reject({ palette: { none: '#eeeeee' } });
  createShow(show({
    palette: { sunset: Array(8).fill('#001122') },
    tracks: { arc: { keys: [0, -1e6, 3600000, 1e6], period: 3600000 } },
    art: [{ path: 'M1e2,0 A3 4 0 1 0 9 10', width: 1000, dash: [.01, 10000], fill: 'none' },
      { text: 'a', size: 400, x: ['arc', -1e6, 1e6] }],
  }));
  reject({ tracks: { x: { keys: [0, 1], period: 3600001 } } });
  reject({ tracks: { x: { keys: [0, -1000001] } } });
  for (const style of [{ width: 0 }, { width: 1001 }, { dash: [10001] }, { dash: Array(17).fill(1) }])
    reject({ art: [{ path: 'M0 0', ...style }] });
  for (const style of [{ size: 401 }, { size: 0 }, { x: 1000001 }])
    reject({ art: [{ text: 'a', ...style }] });
});

test('diagram labels stay on one line', () => {
  for (const newline of ['\n', '\r', '\r\n']) reject({ art: [{ text: 'a' + newline + 'b' }] });
});

test('both path and clip require complete SVG commands', () => {
  for (const path of ['M0', 'M0 0L', 'M0 0A3 4 0 2 0 9 10', 'M0 0 Z 1 2', 'M0 0C1 2 3'])
    for (const o of [{ path }, { text: 'clipped', clip: path }]) reject({ art: [o] });
});

// This oracle is written directly from the four timelines. It does not search
// key arrays or derive one clock from the other.
const movie = show({
  cues: [cue(0), cue(250), cue(751)],
  tracks: {
    level: { keys: [100, -5, 400, 10, 800, -10] },
    gate: { keys: [0, 11, 250, 22, 751, 33, 1000, 44], curve: 'step' },
    beat: { keys: [0, 1, 37, 2, 99, 3, 100, 4], curve: 'step', period: 100 },
    wave: { keys: [25, 1, 125, -1, 225, 1], curve: 'smooth', period: 250 },
  },
});
function witness(t, air) {
  const turn = air % 250;
  const u = Math.min(1, Math.abs(turn - 125) / 100);
  return {
    level: t < 100 ? -5 : t < 400 ? (t - 200) / 20 : t < 800 ? (600 - t) / 20 : -10,
    gate: t < 250 ? 11 : t < 751 ? 22 : t < 1000 ? 33 : 44,
    beat: air % 100 < 37 ? 1 : air % 100 < 99 ? 2 : 3,
    wave: -1 + 6 * u ** 2 - 4 * u ** 3,
  };
}

test('direct access, independent holds, backwards seeks and exact loop boundaries', () => {
  const reader = createShow(movie);
  assert.equal(reader.ambient, true);
  assert.equal(createShow(show()).ambient, false);
  function verify(t, air) {
    assert.equal(reader.cueAt(t), t < 250 ? 0 : t < 751 ? 1 : 2);
    for (const [track, expected] of Object.entries(witness(t, air))) {
      const actual = reader.sample(track, t, air);
      assert.ok(Math.abs(actual - expected) < 1e-12, JSON.stringify({ track, t, air, expected, actual }));
    }
  }
  for (let t = 1000; t >= 0; t--) {
    verify(t, 37);
    verify(250, t);
    verify(t, t);
  }
  let seed = 0x7142;
  const next = () => seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
  for (let i = 0; i < 512; i++) verify((next() % 4001) / 4, next());
  verify(750.999, Number.MAX_SAFE_INTEGER);
  verify(751, 1000000000000);
  assert.equal(reader.sample('beat', 137), 2);
});

test('mount writes literal text and updates transforms, labels and stroke on seek', t => {
  // A minimal SVG sink records the actual writes. No HTML parser or browser.
  class Node {
    attrs = {};
    children = [];
    setAttribute(k, v) { this.attrs[k] = String(v); }
    append(el) { this.children.push(el); }
    replaceChildren(el) { this.children = [el]; }
  }
  const saved = globalThis.document;
  globalThis.document = { createElementNS: () => new Node() };
  t.after(() => {
    if (saved === undefined) delete globalThis.document;
    else globalThis.document = saved;
  });
  const reader = createShow({ ...movie, art: [
    { group: [{ text: '<script> {} {}', value: ['level', 2, 1], note: true }],
      x: 'gate', y: ['beat', 5, -1], turn: 'level', sx: 2 },
    { path: 'M0 0L10 15', offset: 'beat' },
  ] });
  const root = new Node();
  const { seek } = reader.mount(root);
  const [, group, path] = root.children[0].children;
  const [label] = group.children;
  assert.equal(path.attrs.fill, 'none');
  assert.equal(label.textContent, '<script> -9 {}');
  assert.equal(seek(751, 99, false), 2);
  assert.equal(label.attrs.display, 'none');
  assert.equal(path.attrs['stroke-dashoffset'], '3');
  assert.equal(seek(250, 100), 1);
  assert.equal(label.attrs.display, 'inline');
  assert.equal(label.textContent, '<script> 6 {}');
  assert.equal(group.attrs.transform, 'translate(22 4) rotate(2.5) scale(2 1)');
  for (const pair of [[-1, 0], [1001, 0], [0, -1], [0, NaN], [0, 2 ** 53]])
    assert.throws(() => seek(...pair));
  assert.equal(label.textContent, '<script> 6 {}');
});
