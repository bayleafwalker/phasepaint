// Isolated stock Firefox profile for file and loopback checks with Node 24.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

export async function withFirefox(run, timeoutMs = 15000) {
  return withFirefoxProfile(launch => launch(run, timeoutMs));
}

// Only this disposable profile survives between sequential browser runs.
export async function withFirefoxProfile(work) {
  const tmp = mkdtempSync(join(tmpdir(), 'phasepaint-firefox-'));
  try {
    mkdirSync(join(tmp, 'profile'));
    return await work((run, timeoutMs = 15000) => launchFirefox(tmp, run, timeoutMs));
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
}

async function launchFirefox(tmp, run, timeoutMs) {
  const profile = join(tmp, 'profile');
  let firefox, socket;
  try {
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
      const timer = setTimeout(() => reject(Error('Firefox BiDi unavailable')), timeoutMs);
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
      const signal = AbortSignal.timeout(timeoutMs);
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
    await run({tmp, send, capabilities, requests, context});
    await send('session.end');
  } finally {
    socket?.close();
    if (firefox?.pid && firefox.exitCode === null) {
      const done = once(firefox, 'exit');
      firefox.kill();
      await done;
    }
  }
}
