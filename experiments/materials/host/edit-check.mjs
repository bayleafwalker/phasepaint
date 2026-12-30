// Browse, open a foreign drawing, pin a layer, save twice, return to the desk.
// The isolated fixture shares no build output with other publication tests.
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import {pathToFileURL} from 'node:url';
import {readFileSync,writeFileSync} from 'node:fs';
import {dirname,join} from 'node:path';
import {openCapture} from './capture.mjs';
import {workspace} from '../acceptance/workspace.mjs';

const work=await workspace();
const directory=dirname(work.source);
const errors=[],requests=[];
const file=name=>join(directory,name);
const asInput=data=>({name:'Yöposti.drawing.json',mimeType:'application/json',
  buffer:Buffer.isBuffer(data)?data:Buffer.from(JSON.stringify(data))});
const readout=(page,id)=>page.locator('#sketch [data-id="'+id+'"] [data-readout]');
const layer=page=>page.locator('#route-view');
const waitPin=async(page,id,value)=>{
  await page.waitForFunction(([id,value])=>
    document.querySelector('#sketch [data-id="'+id+'"] [data-readout]')?.textContent===String(value),
    [id,value]);
};
async function download(page,id,name){
  const [saved]=await Promise.all([page.waitForEvent('download'),page.locator('#'+id).click()]);
  assert.ok(saved.suggestedFilename().endsWith(name.slice(name.lastIndexOf('.'))));
  await saved.saveAs(file(name));
  return readFileSync(file(name));
}
let browser;
async function tab(offline=false){
  const ctx=await browser.newContext({offline,reducedMotion:'reduce',acceptDownloads:true,
    serviceWorkers:'block',viewport:{width:1080,height:940}});
  const page=await ctx.newPage();
  page.setDefaultTimeout(7500);
  page.on('pageerror',e=>errors.push(String(e)));
  page.on('console',m=>{if(m.type()==='error')errors.push(m.text());});
  page.on('request',req=>requests.push(req.url()));
  await ctx.route('**/*',r=>{
    const url=new URL(r.request().url());
    if(url.protocol==='file:'||(!offline&&url.origin===work.origin))return r.continue();
    errors.push('Unexpected request '+url.origin);
    return r.abort();
  });
  return page;
}
const draw=structuredClone(work.example);
const label='Päivä · e\u0301 · بريد';
draw.id='yo';
draw.title='</script><script>window.injected=true</script>\u2028\u2029';
draw.cues[1].id='another';
draw.cues[1].title='Pitkä nimi '.repeat(7);
draw.items[0].text=label;
draw.items[0].locked=true;
draw.items[1].binding={signal:'busy',type:'u32',unit:'workers'};
draw.items[2].binding={signal:'done',type:'u32',unit:'messages'};
draw.cues[1].items.find(o=>o.id==='shelf').binding={signal:'delayed',type:'u32',unit:'messages'};
try{
  writeFileSync(work.source,JSON.stringify(work.example));
  work.publish();
  browser=await chromium.launch({executablePath:process.env.CHROME||process.env.TEST_CHROME});
  const p=await tab();
  await p.goto(work.origin+'/materials/#retries');
  await p.locator('#drawing').click();
  await waitPin(p,'inbox',57);
  // A painting is optional presentation material. Corrupt one program after
  // the talk has opened and prove the recording remains usable: the host
  // should surface a local notice instead of turning a bad image into a dead
  // presentation. Remove the fault and select the same painting again to
  // verify recovery without reloading the document.
  await p.route('**/reed-light.qfp.gz',route=>route.fulfill({
    status:200, contentType:'application/octet-stream', body:Buffer.from('not a gzip stream')
  }));
  await p.selectOption('#painting','reed-light');
  await p.getByText('This painting is unavailable. The recording still works.',{exact:true}).waitFor();
  assert.equal(await readout(p,'inbox').textContent(),'57');
  await p.locator('#next').click();
  await waitPin(p,'inbox',0);
  await p.unroute('**/reed-light.qfp.gz');
  await p.selectOption('#painting','reed-light');
  await p.locator('canvas[data-painting="reed-light"]').waitFor();
  await p.locator('#prev').click();
  await waitPin(p,'inbox',57);
  const local=p.locator('#route-file');
  await local.setInputFiles(asInput(draw));
  await p.getByText('Choose a drawing layer for this view below.').waitFor();
  assert.equal(await p.locator('#sketch svg').count(),0);
  await layer(p).selectOption('another');
  await waitPin(p,'inbox',57);
  for(const [id,value] of [['worker',5],['delivered',764],['shelf',8]])
    assert.equal(await readout(p,id).textContent(),String(value));
  assert.equal(await p.locator('#route-title').textContent(),draw.title);
  assert.equal(await p.evaluate(()=>window.injected),undefined);
  await p.setViewportSize({width:320,height:900});
  assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'narrow layer picker');
  await p.setViewportSize({width:1200,height:930});
  await p.locator('#all-views').click();
  await p.locator('#next').click();
  await waitPin(p,'inbox',0);
  assert.equal(await layer(p).inputValue(),'another');
  await layer(p).selectOption('normal');
  await p.locator('#prev').click();
  await waitPin(p,'inbox',57);
  const mark=p.locator('#sketch [data-id=take] circle');
  const held=await mark.getAttribute('cx');
  await p.locator('#route-play').click();
  await p.waitForFunction(()=>Number(document.getElementById('route-time').value)>10200);
  await p.locator('#route-play').click();
  assert.equal(await mark.getAttribute('cx'),held,'held art, playing queue');
  assert.equal(await p.locator('#route-time').inputValue(),await p.locator('phase-figure input').inputValue());
  assert.equal(await readout(p,'inbox').textContent(),await p.locator('phase-figure .wait dd').textContent());
  await p.locator('#route-reset').click();
  const invalid=structuredClone(draw);
  invalid.items[0].binding.type='string';
  for(const bad of [invalid,Buffer.of(0xff),Buffer.alloc(2000001),{...draw,html:'not supported'}]){
    await local.setInputFiles(asInput(bad));
    await p.locator('#route-status[data-error=true]').waitFor();
    assert.equal(await layer(p).inputValue(),'another');
    assert.equal(await readout(p,'inbox').textContent(),'57');
    await p.locator('#all-views').click();
  }
  await p.locator('#prepare').click();
  await p.getByText('All views ready in this tab').waitFor();
  await p.context().setOffline(true);
  const offlineStart=requests.length;
  for(const id of ['north-mole','last-ferry','reed-light']){
    await p.selectOption('#painting',id);
    await p.locator('canvas[data-painting="'+id+'"]').waitFor();
  }
  await p.locator('#route-time').press('End');
  await waitPin(p,'inbox',0);
  const bytes=await download(p,'save-talk','first.html');
  assert.ok(!bytes.includes(draw.title));
  assert.ok(!bytes.includes(label));
  assert.equal(requests.length,offlineStart,'download and painting switches made no requests');
  await p.locator('#restore').click();
  assert.equal(await layer(p).inputValue(),'retry');
  assert.equal(await p.locator('#route-title').textContent(),work.example.title);
  await p.context().close();

  const first=await tab(true);
  await first.goto(pathToFileURL(file('first.html')).href);
  await waitPin(first,'inbox',57).catch(async e=>{
    console.error(errors,await first.locator('body').innerText().then(s=>s.slice(0,600)));
    throw e;
  });
  await first.locator('canvas[data-painting="reed-light"]').waitFor();
  assert.equal(await first.locator('#route-title').textContent(),draw.title);
  assert.equal(await first.evaluate(()=>window.injected),undefined);
  assert.equal(await layer(first).inputValue(),'another');
  await first.locator('#next').click();
  await waitPin(first,'inbox',0);
  await first.locator('#mapping summary').click();
  await layer(first).selectOption('normal');
  await download(first,'save-talk','second.html');
  await first.context().close();

  const second=await tab(true);
  await second.goto(pathToFileURL(file('second.html')).href);
  await waitPin(second,'inbox',0);
  await second.locator('canvas[data-painting="reed-light"]').waitFor();
  assert.equal(await layer(second).inputValue(),'normal');
  await second.locator('#prev').click();
  await waitPin(second,'inbox',57);
  assert.equal(await layer(second).inputValue(),'another');
  await second.locator('#mapping summary').click();
  const copy=await download(second,'save-source','from-talk.drawing.json');
  delete draw.items[0].locked;
  assert.deepEqual(JSON.parse(copy),draw);
  await second.locator('#route-time').press('ArrowRight');
  const recording=await download(second,'save-run','from-talk.queue.json');
  const sample=openCapture(recording);
  assert.equal(sample.atMs,10100);
  assert.equal(sample.name,'Retries');
  assert.equal(String(sample.at(10100).waiting.value),await readout(second,'inbox').textContent());
  await second.context().close();
  assert.deepEqual(requests.slice(offlineStart),['first.html','second.html'].map(s=>pathToFileURL(file(s)).href));
  const editor=await tab();
  await editor.goto(work.origin+'/desk/');
  await editor.locator('#file').setInputFiles(file('from-talk.drawing.json'));
  await editor.waitForFunction(title=>document.querySelector('#title').value===title,draw.title);
  await editor.selectOption('#pick','inbox');
  assert.equal(await editor.locator('#text').inputValue(),label);
  assert.equal(await editor.locator('#binding').inputValue(),'waiting');
  await editor.waitForLoadState('networkidle');
  await editor.context().setOffline(true);
  const localStart=requests.length;
  await editor.locator('#capture-file').setInputFiles(file('from-talk.queue.json'));
  await editor.waitForFunction(()=>document.querySelector('#capture-time').value==='10100');
  const atDesk=editor.locator('#picture [data-id=inbox] [data-readout]');
  assert.equal(await atDesk.textContent(),String(sample.at(10100).waiting.value));
  await editor.locator('#capture-time').press('End');
  assert.equal(await atDesk.textContent(),'0');
  assert.equal(requests.length,localStart);
  assert.deepEqual(errors,[]);
  console.log('Web to two offline generations to desk, four readouts, hostile text, invalid input, held marks and all three prepared paintings passed.');
} finally {
  await browser?.close();
  await work.close();
}
