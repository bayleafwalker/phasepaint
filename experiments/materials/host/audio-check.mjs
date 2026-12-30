// Synthetic silence. No fetched media. Run against the built publication.
import { chromium } from 'playwright';
import { readFileSync } from 'node:fs';
import { extname } from 'node:path';
import assert from 'node:assert/strict';
const origin='https://edition.invalid';
const media='https://station.invalid';
const root=new URL('../dist/',import.meta.url);
const mime={'.html':'text/html;charset=utf-8','.mjs':'text/javascript','.css':'text/css','.json':'application/json','.wasm':'application/wasm'};
function silent(seconds=20) {
  const size=8000*seconds,bytes=Buffer.alloc(44+size);
  bytes.write('RIFF');bytes.writeUInt32LE(size+36,4);bytes.write('WAVEfmt ',8);
  bytes.writeUInt32LE(16,16);bytes.writeUInt16LE(1,20);bytes.writeUInt16LE(1,22);
  bytes.writeUInt32LE(8000,24);bytes.writeUInt32LE(8000,28);bytes.writeUInt16LE(1,32);
  bytes.writeUInt16LE(8,34);bytes.write('data',36);bytes.writeUInt32LE(size,40);bytes.fill(128,44);
  return bytes;
}
const browser=await chromium.launch({executablePath:process.env.CHROME||undefined});
try{
  const page=await browser.newPage({reducedMotion:'reduce'});
  page.setDefaultTimeout(7500);
  const external=[],errors=[];
  page.on('pageerror',error=>errors.push(String(error)));
  await page.route('**/*',async r=>{
    const url=new URL(r.request().url());
    if(url.origin!==origin) {
      external.push(url.href);
      return r.abort('failed');
    }
    const file=url.pathname.slice(1);
    let body=readFileSync(new URL(file,root));
    if(file==='materials/room.json'){
      const d=JSON.parse(body);
      d.station={name:'Local test fixture',origins:[media],home:media+'/',stream:media+'/silence'};
      body=Buffer.from(JSON.stringify(d));
    }
    return r.fulfill({body,contentType:mime[extname(file)]||'application/octet-stream'});
  });
  await page.goto(origin+'/materials/room.html#scene=last-ferry&at=2000',{waitUntil:'networkidle'});
  await page.waitForSelector('canvas[data-painting="last-ferry"]');
  assert.deepEqual(external,[]);
  assert.equal(await page.locator('#sound').getAttribute('src'),null);
  const file=page.locator('#file'),connect=page.locator('#connect');
  await file.setInputFiles({name:'silence.wav',mimeType:'audio/wav',buffer:silent()});
  assert.equal(await page.locator('#sound').getAttribute('src'),null);
  await connect.click();
  const audio=page.locator('#sound');
  await page.waitForFunction(()=>document.querySelector('audio').currentTime>0.15);
  const before=await audio.evaluate(el=>[el.src,el.currentTime]);
  await page.locator('#motion').click();
  await page.locator('#scene').selectOption('reed-light');
  await page.waitForSelector('canvas[data-painting="reed-light"]');
  await page.locator('#motion').click();
  const after=await audio.evaluate(el=>[el.src,el.currentTime,el.paused]);
  assert.equal(after[0],before[0]);assert.ok(after[1]>before[1]);assert.equal(after[2],false);
  assert.deepEqual(external,[]);
  await connect.click();
  assert.equal(await audio.getAttribute('src'),null);
  assert.deepEqual(errors,[]);
  console.log('No external traffic. Explicit local playback survived a painting switch and pause. Disconnect released the source.');
} finally {await browser.close();}
