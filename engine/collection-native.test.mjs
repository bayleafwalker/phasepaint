import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { collect } from '../experiments/living/collection.mjs';
import { compileLivingCollection } from './living-bridge.mjs';

const player = process.env.PHASEPAINT_PLAYER;
const fixture = JSON.parse(fs.readFileSync(new URL('../experiments/living/legacy.json', import.meta.url), 'utf8'));

test('native collection switching resets time and rejects malformed packs without losing the active scene', { skip: !player }, async () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'phasepaint-native-collection-'));
  const input = path.join(directory, 'collection.living');
  const packs = path.join(directory, 'packs');
  const second = structuredClone(fixture);
  second.id = 'second';
  second.layers[0].color = '#b74291';
  try {
    fs.writeFileSync(input, await collect([fixture, second]));
    const outputs = await compileLivingCollection(input, packs);
    assert.deepEqual(outputs.map(pack => pack.id), ['reed-light', 'second']);
    fs.writeFileSync(path.join(packs, 'zz-bad.qfp.gz'), Buffer.from('not a gzip pack'));

    const invoke = (...args) => spawnSync(player, args, {
      env: { ...process.env, PP_PACK_DIR: packs }, encoding: 'utf8', timeout: 15000
    });
    const valid = invoke('--switch-check', '0', '1');
    assert.equal(valid.status, 0, `${valid.stdout}\n${valid.stderr}`);
    assert.match(valid.stderr, /target clock reset to zero/);
    const baseline = invoke('--check');
    assert.equal(baseline.status, 0, `${baseline.stdout}\n${baseline.stderr}`);

    const malformed = invoke('--switch-check', '0', '2');
    assert.equal(malformed.status, 0, `${malformed.stdout}\n${malformed.stderr}`);
    assert.match(malformed.stderr, /Malformed collection switch rejected; active scene and clock retained/);

    const siblings = path.join(directory, 'siblings');
    fs.mkdirSync(siblings);
    fs.copyFileSync(new URL('../blood-native/packs/demo.qfp.gz', import.meta.url), path.join(siblings, 'demo.qfp.gz'));
    fs.writeFileSync(path.join(siblings, 'aaa.qfp.gz'), Buffer.from('unrelated sibling'));
    const seek = spawnSync(player, ['--seek', 'demo', '0'], {
      env: { ...process.env, PP_PACK_DIR: siblings }, timeout: 15000,
      maxBuffer: 8 * 1024 * 1024
    });
    assert.equal(seek.status, 0, `${seek.stdout}\n${seek.stderr}`);
    assert.equal(seek.stdout.length, 1720 * 720 * 4);

    const tooMany = path.join(directory, 'too-many');
    fs.mkdirSync(tooMany);
    for (let i = 0; i < 65; i++) fs.writeFileSync(path.join(tooMany, `scene-${String(i).padStart(2, '0')}.qfp.gz`), Buffer.from('bad'));
    const overflow = spawnSync(player, ['--switch-check', '0', '1'], {
      env: { ...process.env, PP_PACK_DIR: tooMany }, encoding: 'utf8', timeout: 15000
    });
    assert.notEqual(overflow.status, 0, 'catalogue silently truncated more than 64 packs');
  } finally {
    fs.rmSync(directory, { recursive: true, force: true });
  }
});
