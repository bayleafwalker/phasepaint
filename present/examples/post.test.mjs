import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { simulatePolicy } from '../../experiments/materials/event/policy-oracle.mjs';
import { createShow } from '../show.mjs';
import { post } from './post.mjs';

const file = readFileSync(new URL('post.json', import.meta.url), 'utf8');
const data = JSON.parse(file);
const show = createShow(data);
const policies = ['skip', 'retry'];
const histories = policies.map(name => simulatePolicy({ outage: true, classified: name === 'skip' }));

test('published show matches its generator and fits in 10 KiB gzip', () => {
  assert.equal(file, JSON.stringify(post) + '\n');
  assert.ok(gzipSync(file).length < 10240);
  assert.deepEqual(data.cues.map(c => c.at), [0, 4000, 5506, 6889, 10000, 12000]);
});

test('delivery totals and the plotted lead follow the independent agenda in both seek directions', () => {
  const traces = ['future', 'history'].map(id => {
    const group = data.art.find(item => item.id === id).group;
    return id === 'future' ? group : group[0].group;
  });
  assert.deepEqual(...traces);
  const [positive, negative] = traces[0];
  const d = positive.group[1].path;
  assert.equal(negative.group[1].path, d);
  assert.match(d, /^M235 341(H[\d.]+V\d+)+H1145$/);
  const corners = [...d.matchAll(/H([\d.]+)V(\d+)/g)];
  const counts = histories.map(events => {
    const deliveries = events.filter(e => e.kind === 'ack');
    return Array.from({ length: 141 }, (_, i) =>
      deliveries.filter(e => e.tick <= i * 360).length);
  });
  const point = data.art.find(item => item.id === 'playhead').group.find(item => item.id === 'reading');
  assert.deepEqual(point.y, ['lead', -3, 341]);
  for (let i = 140; i >= 0; i--) {
    const expected = counts[0][i] - counts[1][i];
    const x = 235 + 6.5 * i;
    const corner = corners.findLast(([, at]) => Number(at) <= x);
    assert.equal(Number(corner?.[2] ?? 341), 341 - expected * 3);
    assert.ok(Math.abs(show.sample('cursor', i * 100) - x) < 1e-8);
    for (const ms of [i * 100, Math.min(i * 100 + 99, 14000)]) {
      assert.equal(show.sample('skip', ms, 0), counts[0][i]);
      assert.equal(show.sample('retry', ms, 94444), counts[1][i]);
      assert.equal(show.sample('lead', ms), expected);
    }
  }
  assert.deepEqual([10000, 11100, 11799, 11800, 14000].map(t => show.sample('lead', t)),
    [37, 45, 5, -3, -13]);
  const attempts = histories.map(events => events.filter(e => e.kind === 'start').length);
  assert.equal(attempts[1] - attempts[0], 176);
});

test('letter #357 marks reveal each completion on the first eligible millisecond', () => {
  histories.forEach((events, index) => {
    const name = policies[index];
    const row = data.art.find(o => o.id === name + '-letter').group;
    const outcomes = events.filter(e => e.id === 357 && ['delay', 'dead', 'ack'].includes(e.kind));
    assert.deepEqual(outcomes.map(e => e.kind), ['delay', 'delay', index ? 'ack' : 'dead']);
    for (const { tick, attempt } of outcomes) {
      const ms = Math.ceil(tick * 1000 / 3600);
      const key = name + '-attempt-' + attempt;
      const marker = row.find(o => o.id === key);
      assert.ok(Math.abs(marker.x - (235 + tick * 65 / 3600)) <= 0.00051);
      assert.equal(marker.group[1].opacity, key);
      assert.equal(show.sample(key, ms, 0), 1);
      assert.equal(show.sample(key, ms - 1, 99999), 0);
      if (attempt === 3) {
        assert.equal(row.find(o => o.id === name + '-result').opacity, key);
        assert.equal(data.cues[show.cueAt(ms)].id, index ? 'saved' : 'spent');
        assert.equal(show.cueAt(ms - 1), show.cueAt(ms) - 1);
      }
    }
  });
});
