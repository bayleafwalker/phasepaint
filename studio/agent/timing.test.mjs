import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { pathToFileURL } from 'node:url';
import { randomBytes } from 'node:crypto';
import { chromium } from 'playwright';
import { run } from './index.mjs';
import { serve } from './http.mjs';
import * as diagram from './diagram.mjs';
import { timing } from './timing.mjs';

test('timing model distinguishes deadline equality, stale decisions and actual recovery', () => {
  const source = timing();
  const read = (state, cue, ms) => diagram.inspect(source, { state, cue, ms });
  const a = read({ delay: 2 });
  assert.equal(a.signals.margin, 0);
  assert.equal(a.signals.violation, false);
  assert.equal(a.signals.recovery, 'Idle');
  const late = read({ delay: 3 });
  assert.equal(late.signals.margin, -1);
  assert.equal(late.signals.nextVoltage, 4);
  assert.equal(late.signals.recovery, 'Retry');
  assert.match(late.description, /Retry · Late/);
  const frozen = read({ delay: 3, freeze: true, heldMargin: 2 }, 'recover', -750);
  assert.deepEqual(frozen.objects.find(o => o.id === 'monitor').dependsOn, []);
  assert.deepEqual(frozen.objects.find(o => o.id === 'recovery').dependsOn, ['clock', 'path']);
  assert.equal(frozen.signals.nextVoltage, 2);
  assert.equal(frozen.signals.recovery, 'Retry');
  assert.equal(frozen.turn, 0.75);
  assert.match(frozen.description, /Frozen \+2 ticks/);
  assert.deepEqual(read(frozen.state, 'control', 0).signals, frozen.signals);
  assert.equal(read({ frequency: 5 }).signals.violation, true);
  assert.equal(read({ delay: 3, voltage: 4 }).signals.violation, false);
  for (let voltage = 1; voltage <= 5; voltage++) for (let frequency = 1; frequency <= 5; frequency++)
    for (let delay = 0; delay <= 6; delay++) {
      const { signals:s } = read({ voltage, frequency, delay });
      assert.equal(s.margin, 2 + voltage - frequency - delay);
      assert.equal(s.violation, s.margin < 0);
      assert.ok(s.nextVoltage >= 1 && s.nextVoltage <= 5);
      assert.equal(s.nextVoltage - voltage, s.margin < 0 && voltage < 5 ? 1 : s.margin > 1 && voltage > 1 ? -1 : 0);
    }
});

test('reject malformed inputs, topology and edits before drawing', () => {
  const source = timing();
  for (const state of [null, [], { delay: 7 }, { voltage: 0 }, { voltage: 1.5 }, { frequency: '1' },
    { heldMargin: -13 }, { freeze: 1 }, { missing: false }])
    assert.throws(() => diagram.inspect(source, { state }), /timing/);
  assert.throws(() => diagram.inspect(source, { cue:'other' }), /cue/);
  assert.throws(() => diagram.inspect(source, { ms:Infinity }), /milliseconds/);
  assert.throws(() => diagram.inspect(source, { snapshot:'retries' }), /state/);
  assert.throws(() => diagram.validate({ ...source, items:[] }), /topology/);
  assert.throws(() => diagram.validate({ ...source, state:{} }), /record/);
  assert.throws(() => diagram.validate({ ...source, script:'' }), /record/);
  assert.throws(() => diagram.edit(source, [{ id:'monitor', set:{ voltage:3 } }]), /Cannot/);
  assert.throws(() => diagram.edit(source, [{ id:'clock', set:{ frequency:6 } }]), /input/);
  assert.throws(() => diagram.edit(source, [{ id:'path', set:{ text:'' } }]), /label/);
  assert.throws(() => diagram.edit(source, [{ id:'monitor', set:{ freeze:true } }], ['unknown']), /Unknown protected/);
  assert.throws(() => diagram.edit(source, [{ op:'remove', id:'monitor' }], [], { mode:'structure' }), /record/);
  const retitled = diagram.edit(source, [{ op:'retitleCue', id:'measure', title:'Check', caption:'Test the edge.' }], ['clock'], { mode:'structure' });
  assert.deepEqual(diagram.compare(source, retitled).cues, ['measure']);
  assert.deepEqual(source, timing());
});

function workspace(t) {
  const root = mkdtempSync(join(tmpdir(), 'pp-timing-'));
  const prior = process.env.PHASEPAINT_HOME;
  process.env.PHASEPAINT_HOME = root;
  t.after(() => {
    if (prior === undefined) delete process.env.PHASEPAINT_HOME;
    else process.env.PHASEPAINT_HOME = prior;
    rmSync(root, { recursive:true, force:true });
  });
  return root;
}

test('replayable bounded timing proposals protect derived values and restore via a bundle', async t => {
  workspace(t);
  const project = 'timing';
  const { revision, digest } = await run('open', { project, example:'timing' });
  const base = { project, revision, digest };
  const proposal = { ...base, intent:'Delay the result', operations:[{ id:'path', set:{ delay:3 } }] };
  await assert.rejects(run('edit', { ...proposal, protect:['recovery'] }), /Changed protected/);
  const edit = await run('edit', { ...proposal, protect:['clock'] });
  assert.deepEqual(edit.evidence.changed, ['controller','path','monitor','recovery']);
  assert.equal((await run('inspect', { project })).inspection.signals.violation, false);
  const inspect = await run('inspect', { project, proposal:edit.proposal });
  assert.equal(inspect.inspection.signals.violation, true);
  await run('history', { ...base, action:'accept', proposal:edit.proposal });
  const { review } = await run('review', { project, before:1, state:{ delay:1 } });
  assert.deepEqual(review.changed, ['path']);
  assert.deepEqual(review.before, review.after);
  const { bundle } = await run('export', { project, format:'bundle' });
  await run('open', { project:'copy', bundle });
  const resumed = await run('inspect', { project:'copy' });
  assert.deepEqual(resumed.inspection, inspect.inspection);
});

async function browserPage(t) {
  const browser = await chromium.launch({ executablePath:process.env.CHROME });
  const page = await browser.newPage({ viewport:{ width:960, height:950 } });
  page.setDefaultTimeout(45000);
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  t.after(async () => { await browser.close(); assert.deepEqual(errors, []); });
  return page;
}

test('offline player matches the SDK frame, keeps presentation, feedback and time independent', async t => {
  const root = workspace(t);
  const source = timing(), project = 'cycles';
  source.title = '</script><script>throw 7</script>';
  await run('open', { project, kind:'diagram', source });
  const args = { project, cue:'control', ms:900, state:{ delay:3 } };
  const { data } = await run('export', { ...args, format:'portable' });
  const file = join(root, 'timing.html');
  writeFileSync(file, Buffer.from(data, 'base64'));
  const page = await browserPage(t);
  await page.context().setOffline(true);
  const network = [];
  page.on('request', req => { if (!req.url().startsWith('file:')) network.push(req.url()); });
  await page.goto(pathToFileURL(file).href);
  assert.equal(await page.title(), source.title);
  const { inspection } = await run('inspect', args);
  assert.equal(await page.locator('#status').textContent(), inspection.description);
  const { image } = await run('render', args);
  const frame = await page.locator('#diagram').screenshot();
  assert.ok(frame.equals(Buffer.from(image.data, 'base64')), 'SDK and standalone initial frames differ');
  const pulse = page.locator('[data-scan]');
  const start = await pulse.getAttribute('x');
  await page.locator('#play').click();
  await page.locator('#cue').selectOption('recover');
  await page.waitForFunction(x => document.querySelector('[data-scan]').getAttribute('x') !== x, start);
  assert.equal(await page.locator('#play').textContent(), 'Pause');
  await page.locator('#ms').press('Home');
  assert.equal(await page.locator('#play').textContent(), 'Play');
  assert.equal(await pulse.getAttribute('x'), '232');
  await page.locator('[name=freeze]').check();
  await page.locator('[name=delay]').press('Home');
  assert.match(await page.locator('#status').textContent(), /Frozen -1 tick.*Idle · On time.*Actual margin \+2 ticks/);
  await page.getByText('Apply feedback', { exact:true }).click();
  assert.equal(await page.locator('[name=voltage]').inputValue(), '4');
  await page.getByText('Reset inputs').click();
  assert.equal(await page.locator('#cue').inputValue(), 'recover');
  assert.equal(await pulse.getAttribute('x'), '232');
  await page.setViewportSize({ width:360, height:740 });
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  assert.deepEqual(network, []);
});

test('Studio shares a precise frozen reading and stages a change against the authored state', async t => {
  workspace(t);
  const project = 'controller', token = randomBytes(32).toString('base64url');
  await run('open', { project, example:'timing' });
  const server = serve({ project, token, access:'edit' });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => server.close());
  const page = await browserPage(t);
  await page.goto('http://127.0.0.1:' + server.address().port + '/#' + new URLSearchParams({ project, token }));
  const preview = page.frameLocator('iframe');
  await preview.locator('[name=freeze]').check();
  await preview.locator('[name=delay]').press('End');
  await preview.locator('#component').selectOption('path');
  await preview.locator('#share').click();
  await page.locator('#selection').waitFor();
  assert.match(await page.locator('#evidence').innerText(), /Margin -4 · monitor 1/);
  assert.equal(await page.locator('#object').inputValue(), 'path');
  await page.locator('#field').selectOption('delay');
  assert.equal(await page.locator('#value').inputValue(), '1');
  await page.locator('#value').fill('3');
  await page.locator('#intent').fill('Show late arrival');
  await page.getByText('Stage proposal').click();
  await page.locator('#accept').waitFor();
  await preview.locator('#compare').waitFor();
  assert.match(await preview.locator('#caption').textContent(), /Retry · Late/);
  // A sandboxed app may read only the source pinned to its comparison.
  const refused = await preview.locator('#compare').evaluate(async (_, project) => {
    const attempts = [{project:'other'}, {revision:2}, {format:'bundle'}, {proposal:'other'}];
    return Promise.all(attempts.map((extra, i) => new Promise(resolve => {
      const id = 'probe-' + i;
      function receive({data}) {
        if (data?.id !== id) return;
        window.removeEventListener('message', receive);
        resolve(data.error?.code);
      }
      window.addEventListener('message', receive);
      parent.postMessage({jsonrpc:'2.0', id, method:'tools/call', params:{name:'phasepaint_export',
        arguments:{project, revision:1, format:'source', ...extra}}}, '*');
    })));
  }, project);
  assert.deepEqual(refused, [-32602, -32602, -32602, -32602]);
  await preview.locator('#compare').click();
  await preview.getByText(/Idle · On time/, { exact:false }).first().waitFor();
  assert.equal(await preview.locator('[name=delay]').inputValue(), '1');
});
