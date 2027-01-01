// Node 24, stock Firefox with WebDriver BiDi. Serve the repository over loopback.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { checkArticle, readings, checkMail, mailReadings, checkSteps, stepReadings,
  checkDevice, deviceReadings, checkWalk, walkReadings } from './read-proof.mjs';
import { check, checkGuide, checkDeviceSheet } from './print-proof.mjs';
import { standalone } from './export.mjs';

const base = new URL(process.argv[2] || 'http://127.0.0.1:8792/present/');
assert.ok(base.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(base.hostname));
if (!base.pathname.endsWith('/')) base.pathname += '/';
const lock = JSON.parse(readFileSync(new URL('./examples/lock.json', import.meta.url)));
const post = JSON.parse(readFileSync(new URL('./examples/post.json', import.meta.url)));

async function exercise(small) {
  const $ = sel => document.querySelector(sel);
  const wait = async f => {
    const until = performance.now() + 5000;
    while (!f()) {
      if (performance.now() > until) throw Error('Timed out: ' + f + ' / ' + document.body.innerText.slice(0, 170));
      await new Promise(resolve => setTimeout(resolve, 30));
    }
  };
  const time = () => +$('input[type=range]').value;
  const seek = ms => {
    const input = $('input[type=range]');
    input.value = ms;
    input.dispatchEvent(new Event('input', { bubbles: true }));
  };
  await wait(() => $('input[type=range]') && $('main svg [data-id]'));
  if (small) {
    const counts = () => [time(), ...['skip', 'retry'].map(id =>
      +$('[data-id=' + id + '-total] text:nth-child(2)').textContent)];
    const initial = counts();
    seek(14000);
    const end = counts();
    $('.track button').click();
    await wait(() => time() > 0 && time() < 14000);
    $('.track button').click();
    seek(10000);
    return [initial, end, counts(), $('figcaption b').textContent];
  }
  const bob = () => $('[data-id=sisu]').getAttribute('transform');
  const start = [time(), $('h1').textContent, bob()];
  $('.next').click();
  const next = time();
  seek(5500);
  const held = bob();
  $('.air').click();
  await wait(() => bob() !== held);
  $('.air').click();
  const paused = time(), still = bob();
  $('.start').click();
  await wait(() => time() > paused);
  $('.start').click();
  const airHeld = still === bob();
  $('.tags').click();
  return [start, next, paused, held === start[2], airHeld, $('[data-note]').getAttribute('display')];
}

const tmp = mkdtempSync(join(tmpdir(), 'phasepaint-firefox-'));
const profile = join(tmp, 'profile');
let firefox, socket;
try {
  mkdirSync(profile);
  writeFileSync(join(profile, 'user.js'), [
    'user_pref("network.proxy.type", 1);',
    'user_pref("network.proxy.http", "127.0.0.1");',
    'user_pref("network.proxy.http_port", 1);',
    'user_pref("network.proxy.ssl", "127.0.0.1");',
    'user_pref("network.proxy.ssl_port", 1);',
    'user_pref("network.proxy.no_proxies_on", "localhost,127.0.0.1,::1");',
  ].join('\n'));
  firefox = spawn(process.env.FIREFOX || 'firefox', ['-headless', '-no-remote', '-profile', profile,
    '--remote-debugging-port', '0', 'about:blank'], { stdio: ['ignore', 'ignore', 'pipe'] });
  const endpoint = await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(Error('Firefox BiDi unavailable')), 15000);
    firefox.once('error', e => { clearTimeout(timer); reject(e); });
    firefox.stderr.on('data', chunk => {
      const match = String(chunk).match(/WebDriver BiDi listening on (ws:\/\/127\.0\.0\.1:\d+)/);
      if (match) { clearTimeout(timer); resolve(match[1]); }
    });
  });
  socket = new WebSocket(endpoint + '/session');
  await once(socket, 'open');
  let id = 0;
  const requests = [];
  socket.onmessage = event => {
    const msg = JSON.parse(event.data);
    if (msg.method === 'network.beforeRequestSent') requests.push(msg.params.request.url);
  };
  async function send(method, params = {}) {
    socket.send(JSON.stringify({ id: ++id, method, params }));
    const signal = AbortSignal.timeout(15000);
    while (true) {
      const [event] = await once(socket, 'message', { signal });
      const reply = JSON.parse(event.data);
      if (reply.id !== id) continue;
      assert.equal(reply.type, 'success', reply.message);
      return reply.result;
    }
  }
  const { capabilities } = await send('session.new', { capabilities: {} });
  const { contexts: [{ context }] } = await send('browsingContext.getTree');
  await send('session.subscribe', { events: ['network.beforeRequestSent'], contexts: [context] });
  for (const local of [false, true]) for (const small of [false, true]) {
    const at = small ? 10000 : 8500, air = 1350;
    const url = new URL(small ? 'figure.html?show=post' : './?show=lock', base);
    url.searchParams.set('at', at);
    url.searchParams.set('air', air);
    const file = join(tmp, small ? 'figure.html' : 'talk.html');
    if (local) writeFileSync(file, await standalone(small ? post : lock,
      { small, options: { at, air, play: false, breeze: false } }));
    const target = local ? pathToFileURL(file).href : url.href;
    requests.length = 0;
    await send('browsingContext.navigate', { context, url: target, wait: 'complete' });
    const answer = await send('script.evaluate', { target: { context }, awaitPromise: true,
      expression: '(' + exercise + ')(' + small + ').then(JSON.stringify)' });
    assert.equal(answer.type, 'success', answer.exceptionDetails?.text);
    assert.deepEqual(JSON.parse(answer.result.value), small
      ? [[10000, 692, 655], [14000, 797, 810], [10000, 692, 655], post.cues[4].title]
      : [[8500, lock.cues[2].title, 'translate(0 -2)'], 16100, 5500, true, true, 'none']);
    if (local) {
      assert.deepEqual(requests.filter(u => u !== target), []);
      const result = await send('script.evaluate', { target: { context }, awaitPromise: false,
        expression: "performance.getEntriesByType('resource').length" });
      assert.equal(result.result.value, 0);
    } else {
      const fixture = new URL(small ? 'examples/post.json' : 'examples/lock.json', base);
      assert.ok(requests.includes(fixture.href), 'Missing network observation for ' + fixture.href);
      assert.ok(requests.every(u => u.startsWith(base.origin + '/') || u.startsWith('data:')));
    }
    console.log('Firefox', capabilities.browserVersion, local ? 'file' : 'HTTP', small ? 'figure' : 'talk', 'passed');
  }
  for (const url of [new URL('read.html', base), new URL('read.html', import.meta.url)]) {
    requests.length = 0;
    await send('browsingContext.navigate', { context, url: url.href, wait: 'complete' });
    const answer = await send('script.evaluate', { target: { context }, awaitPromise: false,
      expression: 'JSON.stringify((' + checkArticle + ')())' });
    assert.equal(answer.type, 'success', answer.exceptionDetails?.text);
    assert.deepEqual(JSON.parse(answer.result.value), readings);
    if (url.protocol === 'file:' && process.env.PP_PRINT === '1') {
      const evaluate = async expression => {
        const answer = await send('script.evaluate', {target: {context}, awaitPromise: false, expression});
        assert.equal(answer.type, 'success', answer.exceptionDetails?.text);
        return answer.result.value;
      };
      await evaluate(`document.querySelector('#post [data-at="10000"]').click()`);
      const values = "Array.from(document.querySelectorAll('.value'),v=>v.textContent).join('|')";
      const screen = 'Passing light|4.0 m rise|10.000 s';
      assert.equal(await evaluate(values),screen);
      for (const [format, width, height] of [['A4',21,29.7],['Letter',21.59,27.94]]) {
        const {data} = await send('browsingContext.print', { context, background:true, page:{width,height} });
        const pdf = Buffer.from(data, 'base64');
        check(pdf,'Firefox '+format);
        assert.equal(await evaluate(values),screen);
        console.log('Firefox',format,pdf.length,'bytes, three searchable plates with links and restored poses');
      }
    }
    assert.deepEqual(requests.filter(u => u !== url.href && !u.startsWith('data:')), []);
    console.log('Firefox', capabilities.browserVersion, url.protocol, 'single-file article passed');
  }
  for (const entry of [base,import.meta.url]) {
    const url=new URL('tick.html',entry);
    requests.length=0;
    await send('browsingContext.navigate',{context,url:url.href,wait:'complete'});
    const check=await send('script.evaluate',{target:{context},awaitPromise:false,
      expression:'JSON.stringify(('+checkMail+')())'});
    assert.equal(check.type,'success',check.exceptionDetails?.text);
    assert.deepEqual(JSON.parse(check.result.value),mailReadings);
    assert.deepEqual(requests.filter(u=>u!==url.href&&!u.startsWith('data:')),[]);
    console.log('Firefox',capabilities.browserVersion,url.protocol,'one-tick comparison passed');
    const guide=new URL('guide.html',entry);
    requests.length=0;
    await send('browsingContext.navigate',{context,url:guide.href,wait:'complete'});
    const steps=async()=>{
      const reply=await send('script.evaluate',{target:{context},awaitPromise:false,
        expression:'JSON.stringify(('+checkSteps+')())'});
      assert.equal(reply.type,'success',reply.exceptionDetails?.text);
      assert.deepEqual(JSON.parse(reply.result.value),stepReadings);
    };
    await steps();
    if(guide.protocol==='file:'&&process.env.PP_PRINT==='1'){
      for (const [format,width,height] of [['A4',21,29.7],['Letter',21.59,27.94]]){
        const {data}=await send('browsingContext.print',{context,background:true,page:{width,height}});
        checkGuide(Buffer.from(data,'base64'),'Firefox '+format,stepReadings);
        const result=await send('script.evaluate',{target:{context},awaitPromise:false,
          expression:'document.querySelector("#step-fill input").value'});
        assert.equal(result.result.value,'12250');
        console.log('Firefox guide',format,'six illustrated steps at chosen times');
      }
    }
    assert.deepEqual(requests.filter(u=>u!==guide.href&&!u.startsWith('data:')),[]);
    console.log('Firefox',capabilities.browserVersion,guide.protocol,'illustrated guide passed');
    const tour=new URL('walk.html',entry);
    requests.length=0;
    await send('browsingContext.navigate',{context,url:tour.href,wait:'complete'});
    const walked=await send('script.evaluate',{target:{context},awaitPromise:false,
      expression:'JSON.stringify(('+checkWalk+')())'});
    assert.equal(walked.type,'success',walked.exceptionDetails?.text);
    assert.deepEqual(JSON.parse(walked.result.value),walkReadings);
    assert.deepEqual(requests.filter(u=>u!==tour.href&&!u.startsWith('data:')),[]);
    console.log('Firefox',capabilities.browserVersion,tour.protocol,'walkthrough passed');
    const trial=new URL('device.html',entry);
    requests.length=0;
    await send('browsingContext.navigate',{context,url:trial.href,wait:'complete'});
    const device=await send('script.evaluate',{target:{context},awaitPromise:true,
      expression:'('+checkDevice+')().then(JSON.stringify)'});
    assert.equal(device.type,'success',device.exceptionDetails?.text);
    assert.deepEqual(JSON.parse(device.result.value),deviceReadings);
    if(trial.protocol==='file:'&&process.env.PP_PRINT==='1'){
      for(const [format,width,height] of [['A4',21,29.7],['Letter',21.59,27.94]]){
        const {data}=await send('browsingContext.print',{context,background:true,page:{width,height}});
        checkDeviceSheet(Buffer.from(data,'base64'),'Firefox '+format);
      }
    }
    assert.deepEqual(requests.filter(u=>u!==trial.href&&!u.startsWith('data:')),[]);
    console.log('Firefox',capabilities.browserVersion,trial.protocol,'device check passed');
  }
  await send('session.end');
} finally {
  socket?.close();
  if (firefox?.pid && firefox.exitCode === null) {
    const done = once(firefox, 'exit');
    firefox.kill();
    await done;
  }
  rmSync(tmp, { recursive: true, force: true });
}
