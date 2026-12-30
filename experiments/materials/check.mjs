// Run after publish.mjs. Serve real bytes to an isolated loopback browser.
import {chromium} from 'playwright';
import {createServer} from 'node:http';
import {readFileSync,existsSync} from 'node:fs';
import {join,resolve,extname,sep} from 'node:path';
import {fileURLToPath} from 'node:url';
import assert from 'node:assert/strict';
import {gzipSync} from 'node:zlib';
const dir=fileURLToPath(new URL('./dist/',import.meta.url));
const room=JSON.parse(readFileSync(join(dir,'materials/room.json')));
const full=room.paintings.some(x=>x.id==='talvisatama');
const mime={'.html':'text/html;charset=utf-8','.mjs':'text/javascript','.css':'text/css','.json':'application/json','.wasm':'application/wasm'};
const server=createServer((req,res)=>{
  let url=new URL(req.url,'http://localhost').pathname;
  if(url.endsWith('/'))url+='index.html';
  const file=resolve(dir,'.'+url);
  if(!file.startsWith(resolve(dir)+sep)||!existsSync(file)){res.writeHead(404);res.end();return;}
  res.setHeader('content-type',mime[extname(file)]||'application/octet-stream');
  res.setHeader('cache-control','no-store');
  res.end(readFileSync(file));
});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
const origin='http://127.0.0.1:'+server.address().port;
const browser=await chromium.launch({executablePath:process.env.CHROME||process.env.TEST_CHROME||undefined});
const errors=[], requests=[];
async function tab(width=1280) {
  const page=await browser.newPage({reducedMotion:'reduce',viewport:{width,height:915}});
  page.setDefaultTimeout(7500);
  page.on('pageerror',e=>errors.push(String(e)));
  page.on('console',m=>{if(/Content Security Policy|violates.*directive/.test(m.text()))errors.push(m.text());});
  await page.route('**/*',r=>{
    const url=new URL(r.request().url());
    if(url.origin!==origin) {errors.push('Unexpected request to '+url.origin);return r.abort();}
    requests.push(url.pathname);return r.continue();
  });
  return page;
}
const open=async(p,path)=>{
  requests.length=0;
  await p.goto(origin+'/materials/'+path,{waitUntil:'networkidle'});
  cost(path);
};
function cost(path,first=0) {
  const paths=requests.slice(first).filter(x=>x!=='/favicon.ico');
  const resources=paths.map(x=>readFileSync(join(dir,x)));
  console.log(path,resources.length,'assets',resources.reduce((n,x)=>n+x.length,0),'bytes',
    resources.reduce((n,x)=>n+Math.min(x.length,gzipSync(x).length),0),'bytes if individually compressed when smaller');
};
async function fits(page) {
  for(const width of [320,390,780,1280]){
    await page.setViewportSize({width,height:840});
    assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'Overflow at '+width+' '+page.url());
  }
}
async function pixels(page) {
  return page.locator('canvas').evaluate(async c=>{
    const a=c.getContext('2d').getImageData(0,0,c.width,c.height).data;
    const digest=await crypto.subtle.digest('SHA-256',a);
    return Array.from(new Uint8Array(digest),n=>n.toString(16).padStart(2,'0')).join('');
  });
}
try{
  const f=await tab();
  await open(f,'figure.html#retries');
  assert(!requests.some(s=>/wasm|paint\.mjs|model\.mjs|qfp|harbour|studio/.test(s)));
  assert.equal(requests.filter(s=>s.endsWith('.frames')).length,1);
  assert.deepEqual(await f.locator('phase-figure dd').allTextContents(),['900','57','5','8','764','66']);
  await fits(f);
  await f.close();

  const p=await tab();
  await open(p,'index.html#interruption');
  assert(!requests.some(s=>/model\.mjs|harbour|studio/.test(s)));
  const el=p.locator('phase-figure');
  await p.waitForSelector('canvas[data-painting="last-ferry"]');
  assert.equal(await el.evaluate(e=>e.positionMs),10000);
  const a=await pixels(p);
  await p.locator('#motion').click();
  await p.waitForTimeout(500);
  assert.notEqual(await pixels(p),a);
  assert.equal(await el.evaluate(e=>e.positionMs),10000);
  await p.locator('#motion').click();
  const initial=requests.length;
  await p.locator('#drawing').click();
  await p.locator('#sketch [data-id=inbox] [data-readout]').waitFor();
  cost('Add drawn route',initial);
  const loaded=requests.length;
  await p.locator('#counts').click();
  await p.locator('#prepare').click();
  await p.getByText('All views ready in this tab').waitFor();
  cost('Add offline preparation',loaded);
  cost('Whole prepared tab');
  assert.equal(requests.filter(x=>x.endsWith('life.wasm')).length,1,'share runtime bytes');
  assert.equal(requests.filter(x=>x.endsWith('.frames')).length,7,'each run once');
  const prepared=requests.length;
  await p.context().setOffline(true);
  for(const [id,value] of [['one-try','0'],['outage','0'],['retries','57'],['interruption','57']]){
    await p.locator('#tabs a[href="#'+id+'"]').click();
    await p.waitForFunction(([id,value])=>{
      const e=document.querySelector('phase-figure');
      return e.getAttribute('view')===id && e.shadowRoot.querySelector('.wait dd')?.textContent===value;
    },[id,value]);
  }
  await p.locator('#drawing').click();
  await p.locator('#sketch svg').waitFor();
  await fits(p);
  await p.locator('#counts').click();
  await el.locator('button.play').click();
  await p.waitForFunction(()=>document.querySelector('phase-figure').positionMs>10200);
  await el.locator('button.pin').click();
  assert.equal(await el.evaluate(e=>e.positionMs),10000);
  await fits(p);
  assert.equal(requests.length,prepared,'prepared cue and recording changes stay in this tab');
  await p.close();

  const h=await tab();
  await open(h,'handout.html');
  assert.equal(await h.locator('article').count(),8);
  assert.equal(await h.locator('article').nth(3).locator('dd').nth(1).textContent(),'57');
  assert(!requests.some(s=>/wasm|qfp|model\.mjs/.test(s)));
  await fits(h);
  await h.close();

  const r=await tab();
  await open(r,'room.html');
  assert(!requests.some(s=>/frames|queue|model|studio|figure|\/runs\//.test(s)));
  assert.equal(await r.locator('audio').getAttribute('src'),null);
  await fits(r);
  if(full) {
    await r.locator('[data-time="138000"]').click();
    const first=await pixels(r);
    await r.context().setOffline(true);
    await r.locator('#branch').selectOption('cancelled');
    const second=await pixels(r);
    assert.notEqual(first,second);
    await r.locator('[data-time="200000"]').click();
    const mid=await pixels(r);
    await r.locator('#branch').selectOption('crossing');
    assert.equal(await pixels(r),mid);
    await r.locator('[data-time="138000"]').click();
    assert.equal(await pixels(r),first);
    await r.context().setOffline(false);
  }
  // An empty local file exercises the error path. No music or network required.
  const before=await pixels(r);
  await r.locator('#file').setInputFiles({name:'invalid.wav',mimeType:'audio/wav',buffer:Buffer.from('invalid')});
  await r.locator('#connect').click();
  await r.waitForFunction(()=>document.querySelector('#audio-state').textContent.startsWith('Audio unavailable'));
  assert.equal(await pixels(r),before);
  await r.locator('#scene').selectOption('north-mole');
  await r.locator('canvas[data-painting="north-mole"]').waitFor();
  assert.notEqual(await pixels(r),before);
  await r.close();
  assert.deepEqual(errors,[]);
  console.log('Verified four hosts, on-demand requests, disconnected seeks, layout, drawing and audio failure.');
} finally {
  await browser.close();server.close();
}
