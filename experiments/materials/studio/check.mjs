import { chromium } from 'playwright';
import assert from 'node:assert/strict';
import { mkdtemp,readFile,rm,writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { gzipSync } from 'node:zlib';
import { createServer } from 'node:http';
import { example } from './example.mjs';
import { exportReader } from './present.mjs';

const tmp=await mkdtemp(join(tmpdir(),'phasepaint-studio-'));
const errors=[];
const server=createServer(async (req,res)=>{
  try {
    const file=req.url==='/'?'index.html':req.url.slice(1);
    if (!/^[a-z-]+\.(?:html|css|mjs)$/.test(file)) throw Error('Unsupported path');
    const data=await readFile(new URL(file,import.meta.url));
    res.writeHead(200,{'Content-Type':file.endsWith('.html')?'text/html':file.endsWith('.css')?'text/css':'text/javascript'});
    res.end(data);
  } catch {res.writeHead(404);res.end();}
});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
const origin='http://127.0.0.1:'+server.address().port+'/';
let browser;
function observe(page) {
  page.setDefaultTimeout(5000);
  page.on('pageerror',e=>errors.push(String(e)));
  page.on('console',m=>{ if (m.type()==='error') errors.push(m.text()); });
}
async function download(page,id) {
  const [file]=await Promise.all([page.waitForEvent('download'),page.click(id)]);
  const name=join(tmp,file.suggestedFilename());
  await file.saveAs(name);
  return name;
}
async function fits(page,width) {
  await page.setViewportSize({width,height:820});
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'overflow at '+width);
}
async function pointer(page,points) {
  const stage=page.locator('#stage');
  await stage.scrollIntoViewIfNeeded();
  const b=await stage.boundingBox();
  for (const [i,[x,y]] of points.entries()) {
    await page.mouse.move(b.x+x*b.width/960,b.y+y*b.height/540,{steps:i?5:1});
    if (i===0) await page.mouse.down();
  }
  await page.mouse.up();
}
try {
  browser=await chromium.launch({executablePath:process.env.CHROME});
  const context=await browser.newContext({reducedMotion:'reduce'});
  const p=await context.newPage();
  observe(p);
  await p.goto(origin);
  const parity=await p.evaluate(async()=>{
    const {drawScene}=await import('./reader.mjs');
    const {example}=await import('./example.mjs');
    const host=document.createElement('div');
    let checked=0;
    for (const id of ['drain','normal','retry','normal','drain','retry']) {
      const first=drawScene(host,example,id,0);
      for (const ms of [620,1234567,0,1800,230,8*3600*1000]){
        const elapsed=drawScene(host,example,id,ms);
        const fresh=drawScene(document.createElement('div'),example,id,ms);
        if(first!==elapsed || elapsed.outerHTML!==fresh.outerHTML) return false;
        checked++;
      }
    }
    return checked;
  });
  assert.equal(parity,36,'direct rendering and retained updates agree');
  const el=id=>p.locator('#'+id);
  const mark=id=>p.locator('#picture [data-id="'+id+'"]');
  const cue=i=>p.locator('#cues button').nth(i).click();
  assert.equal(await el('play').textContent(),'Play');
  assert.equal(await mark('worker').textContent(),'Worker');
  for (const w of [320,375,780,1000,1280]) await fits(p,w);
  if (process.env.SCREENSHOT) await p.screenshot({path:process.env.SCREENSHOT,fullPage:true});
  await el('time').fill('620');
  const handle=await el('resize').boundingBox();
  await p.mouse.move(handle.x+5,handle.y+5);await p.mouse.down();
  await p.mouse.move(handle.x+32,handle.y+25,{steps:4});await p.mouse.up();
  assert.ok(+await el('w').inputValue()>200,'resize handle enlarged the box');
  await el('undo').click();
  assert.equal(await el('w').inputValue(),'200');
  const cx=()=>mark('take').locator('circle').getAttribute('cx');
  const at620=await cx();
  await cue(1);
  assert.equal(await cx(),at620);
  await cue(2);await cue(0);
  assert.equal(await cx(),at620);
  await el('time').fill('2220');
  assert.equal(await cx(),at620,'1600 ms link loop');
  await el('play').click();await p.waitForFunction(x=>document.querySelector('[data-id=take] circle').getAttribute('cx')!==x,at620);
  await el('play').click();const held=await cx();
  await p.waitForTimeout(140);assert.equal(await cx(),held);
  await context.setOffline(true);
  const requests=[];
  context.on('request',req=>{if(/^https?:/.test(req.url())) requests.push(req.url());});

  // Move an endpoint and type on the page. A different cue uses the same port.
  const path=()=>mark('take').locator('polyline').first().getAttribute('points');
  const before=await path();
  await pointer(p,[[450,260],[470,280]]);
  assert.notEqual(await path(),before);
  await el('undo').click();assert.equal(await path(),before);
  await el('redo').click();assert.notEqual(await path(),before);
  await mark('worker').locator('foreignObject').dblclick();
  assert.ok(await el('direct').isVisible(),'double-click edits a label');
  await el('direct').fill('Työntekijä');
  await el('direct').press('Control+Enter');
  await cue(1);
  assert.equal(await mark('worker').textContent(),'Työntekijä');
  await el('pick').selectOption('worker');
  await el('text').fill('hyvinpitkäyhdyssana'.repeat(12));
  assert.ok(await el('overflow').isVisible());
  await el('undo').click();
  assert.equal(await mark('worker').textContent(),'Työntekijä');
  await el('delete').click();
  assert.match(await el('notice').textContent(),/connector/);
  await el('pick').selectOption('rejoin');
  const wire=await mark('rejoin').locator('polyline').first().getAttribute('points');
  await el('reverse').check();
  assert.equal(await mark('rejoin').locator('polyline').first().getAttribute('points'),wire.split(' ').reverse().join(' '));
  await el('period').fill('2000');await el('period').press('Tab');
  await el('animate').uncheck();
  assert.equal(await mark('rejoin').locator('circle').count(),0);
  await el('animate').check();
  assert.equal(await el('period').inputValue(),'2000');
  await el('scope').selectOption('local');
  await p.click('[data-tool=ink]');
  await pointer(p,[[100,180],[140,171],[185,165],[250,166]]);
  const ink=await el('pick').inputValue();
  assert.ok(ink.startsWith('ink-'));
  assert.equal(await mark(ink).count(),1);
  await cue(0);assert.equal(await mark(ink).count(),0);
  await cue(1);assert.equal(await mark(ink).count(),1);

  // The comparison renders the same absolute phase on both sides.
  await el('pick').selectOption('worker');
  await p.getByText('Review a proposed edit').click();
  await el('sample').click();
  const prop=JSON.parse(await el('proposal').inputValue());
  prop.edits[0].set.text='مراجعة';
  await el('proposal').fill(JSON.stringify(prop));
  await el('preview').click();
  assert.ok(await el('review').isVisible());
  assert.equal(await p.locator('#before [data-id=take] circle').getAttribute('cx'),await p.locator('#after [data-id=take] circle').getAttribute('cx'));
  await el('discard').click();assert.equal(await mark('worker').textContent(),'Työntekijä');
  await el('preview').click();await el('accept').click();
  assert.equal(await mark('worker').textContent(),'مراجعة');
  await el('undo').click();assert.equal(await mark('worker').textContent(),'Työntekijä');
  await el('preview').click();assert.match(await el('notice').textContent(),/stale/);
  await el('lock').check();
  prop.revision=Number((await el('revision').textContent()).match(/\d+/)[0]);
  await el('proposal').fill(JSON.stringify(prop));await el('preview').click();
  assert.match(await el('notice').textContent(),/locked/);
  assert.ok(await el('text').isDisabled());
  await el('proposal').fill('private discarded proposal');
  const source=await download(p,'#save');
  const payload=await readFile(source,'utf8');
  assert.ok(!payload.includes('private discarded'));
  await el('new').click();
  await el('file').setInputFiles(source);
  await el('file').setInputFiles({name:'invalid.json',mimeType:'application/json',buffer:Buffer.from('{"format":"unknown"}')});
  assert.match(await el('notice').textContent(),/Unsupported drawing/);
  const savedAgain=await download(p,'#save');
  assert.equal(await readFile(savedAgain,'utf8'),payload);
  await cue(1);
  await el('present').click();
  await p.keyboard.press('ArrowRight');
  assert.equal(await mark('review').count(),1);
  await p.keyboard.press('Escape');
  await cue(1);
  const html=await download(p,'#export');
  const copy=await readFile(html,'utf8');
  assert.ok(!copy.includes('private discarded'));
  const r=await context.newPage();observe(r);
  await r.goto(pathToFileURL(html).href);
  assert.equal(await r.locator('#view [data-id=shelf]').count(),1);
  assert.equal(await r.locator('#view [data-id=worker]').textContent(),'Työntekijä');
  assert.equal(await r.locator('#view [data-id="'+ink+'"]').count(),1);
  await r.keyboard.press('ArrowLeft');
  assert.equal(await r.locator('#view [data-id=shelf]').count(),0);
  const rstart=await r.locator('[data-id=take] circle').getAttribute('cx');
  await r.click('#motion');
  await r.waitForFunction(x=>document.querySelector('[data-id=take] circle').getAttribute('cx')!==x,rstart);
  await r.click('#motion');
  for(const w of [320,375,1024]) await fits(r,w);
  await r.locator('summary').click();
  assert.match(await r.locator('ul').textContent(),/Inbox → Työntekijä/);
  const pdf=await r.pdf({preferCSSPageSize:true,printBackground:true});
  assert.equal((pdf.toString('latin1').match(/\/Type\s*\/Page\b/g) || []).length,3,'one printed sheet per cue');
  if (process.env.PDF) await writeFile(process.env.PDF,pdf);

  // Author a separate drawing from scratch, including keyboard insertion.
  await el('new').click();
  await p.locator('[data-tool=box]').press('Shift+Enter');
  await el('text').fill('Lähetys');
  const box=await el('pick').inputValue();
  await el('x').fill('100');await el('x').press('Tab');
  await p.click('[data-tool=ellipse]');await pointer(p,[[690,235],[860,360]]);
  const oval=await el('pick').inputValue();
  await p.click('[data-tool=link]');
  await el('pick').selectOption(box);await el('pick').selectOption(oval);
  assert.equal(await p.locator('#picture circle').count(),1);
  await el('add-cue').click();
  await p.click('[data-tool=text]');await pointer(p,[[410,120]]);
  assert.ok(await el('direct').isVisible());
  await el('direct').fill('A\u0308 · البريد · 🚂\n</script><script>window.injected=true</script>');
  await el('direct').press('Control+Enter');
  const text=await el('pick').inputValue();
  await el('stage').press('ArrowRight');
  const x=Number(await el('x').inputValue());
  await el('stage').press('Shift+ArrowLeft');
  assert.equal(Number(await el('x').inputValue()),x-10);
  await cue(0);assert.equal(await mark(text).count(),0);
  await cue(1);await el('copy-cue').click();
  await el('undo').click();assert.equal(await p.locator('#cues button').count(),2);
  await cue(1);
  const safe=await download(p,'#export');
  await r.goto(pathToFileURL(safe).href);
  assert.equal(await r.evaluate(()=>window.injected),undefined);
  assert.match(await r.locator('#view [data-id="'+text+'"]').textContent(),/<\/script>/);
  assert.deepEqual(requests,[],'no network traffic after loading editor');
  await context.setOffline(false);
  await r.goto(origin+'reader.html');
  await r.locator('input[type=file]').setInputFiles(source);
  await r.locator('#view [data-id=worker]').getByText('Työntekijä',{exact:true}).waitFor();
  assert.deepEqual(errors,[]);
  console.log('Passed desktop, narrow, keyboard, authoring, proposal, reopen, offline file, print and markup checks.');
  const sourceBytes=JSON.stringify(example);
  const shipped=exportReader(example,'normal');
  for (const [label,text] of [['Example drawing',sourceBytes],['Example reader',shipped]]) {
    console.log(label,Buffer.byteLength(text),'bytes,',gzipSync(text,{level:9}).length,'gzip');
  }
} finally {
  await browser?.close();
  server.close();
  await rm(tmp,{recursive:true,force:true});
}
