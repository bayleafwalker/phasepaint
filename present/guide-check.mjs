// Run node present/pack.mjs first. Exercise the hosted workshop, its
// disconnected counterpart, and reader-chosen frames saved two times.
import assert from 'node:assert/strict';
import {mkdtempSync,readFileSync,rmSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {pathToFileURL} from 'node:url';
import {chromium} from 'playwright';
import {checkGuide} from './print-proof.mjs';
import {illustrated} from './export.mjs';
import {checkSteps,stepReadings} from './read-proof.mjs';

const base=new URL(process.argv[2]||'http://127.0.0.1:8792/present/');
const browser=await chromium.launch({executablePath:process.env.CHROME||process.env.TEST_CHROME});
const temp=mkdtempSync(join(tmpdir(),'phasepaint-guide-'));
const errors=[];
const file=name=>new URL(name,import.meta.url);
const show=name=>JSON.parse(readFileSync(file('examples/'+name+'.json')));
const open=async(offline=false)=>{
  const page=await browser.newPage({offline,acceptDownloads:true,reducedMotion:'reduce',
    viewport:{width:1366,height:840}});
  page.setDefaultTimeout(12000);
  page.on('pageerror',e=>errors.push(String(e)));
  page.on('console',m=>{if(m.type()==='error')errors.push(m.text())});
  if(offline)page.on('request',req=>{if(!req.url().startsWith('file:'))errors.push(req.url())});
  return page;
};
async function download(page,button,name){
  const [output]=await Promise.all([page.waitForEvent('download'),button.click()]);
  assert(output.suggestedFilename().endsWith('-guide.html'));
  const dest=join(temp,name+'.html');
  await output.saveAs(dest);
  return pathToFileURL(dest);
}
const print=(page,format)=>page.pdf({format,tagged:true,printBackground:true});
try{
  const live=await open(),requests=[];
  live.on('request',r=>requests.push(r.url()));
  const sample=new URL('guide.html',base);
  const served=await live.goto(sample.href);
  assert.ok((await served.body()).equals(readFileSync(file('guide.html'))));
  await live.locator('.plate svg').first().waitFor();
  assert.deepEqual(await live.evaluate(checkSteps),stepReadings);
  assert((await live.locator('.plate svg').count())<6,'Offscreen pictures should rest');
  const first=live.locator('section').first();
  await first.locator('button').click();
  await live.waitForFunction(()=>+document.querySelector('input').value>0);
  await first.locator('button').click();
  const stopped=await first.locator('input').inputValue();
  assert(+stopped>0 && +stopped<5499);
  await live.waitForTimeout(100);
  assert.equal(await first.locator('input').inputValue(),stopped);
  await first.locator('input').press('End');
  assert.equal(await first.locator('input').inputValue(),'5499');
  assert.equal(await first.locator('button').textContent(),'Replay');
  const fill=live.locator('#step-fill');
  await fill.scrollIntoViewIfNeeded();
  await fill.locator('svg').waitFor();
  assert.equal(await fill.locator('[data-id=gauge]').textContent(),'2 m');
  await fill.locator('input').press('ArrowRight');
  const copy=await download(live,live.locator('#save'),'once');
  assert.deepEqual(requests,[sample.href]);
  await live.close();

  const page=await open(true);
  await page.goto(copy.href);
  const times=()=>page.locator('section input').evaluateAll(nodes=>nodes.map(i=>+i.value));
  const expected=[5499,7000,12251,17700,22100,29450];
  assert.deepEqual(await times(),expected);
  await page.locator('#step-reset input').press('End');
  expected[5]=34000;
  const twice=await download(page,page.locator('#save'),'twice');
  await page.goto(twice.href+'#step-fill');
  await page.locator('#step-fill svg').waitFor();
  assert.deepEqual(await times(),expected);
  assert.equal(await page.locator('#step-fill [data-id=gauge]').textContent(),'2 m');
  assert.equal(await page.locator('section').count(),6);
  assert.equal(await page.locator('script').count(),3);
  assert((await page.locator('#step-fill').boundingBox()).y<100);
  for(const format of ['A4','Letter']){
    checkGuide(await print(page,format),format,expected);
    assert.deepEqual(await times(),expected);
  }
  await page.locator('#step-reset .plate').evaluate(e=>e.style.visibility='hidden');
  const broken=await print(page,'Letter');
  assert.throws(()=>checkGuide(broken,'Letter',expected),/missing diagram/);
  await page.close();

  for(const name of ['lock','post','mole','tick']){
    const proof=await open(true);
    const src=file('out/'+name+'-guide.html');
    assert.equal(readFileSync(src,'utf8'),await illustrated(show(name)));
    await proof.goto(src.href);
    const frames=await proof.evaluate(()=>JSON.parse(document.getElementById('poses').textContent).map(a=>a[0]));
    for(const width of [320,390,580,820,821,1024,1440]){
      await proof.setViewportSize({width,height:790});
      const ok=await proof.evaluate(()=>document.documentElement.scrollWidth<=innerWidth&&
        [...document.querySelectorAll('button')].every(b=>b.scrollWidth<=b.clientWidth&&b.clientHeight<48));
      assert(ok,name+' guide controls at '+width);
    }
    if(name==='tick'){
      const instant=proof.locator('#step-split');
      await instant.scrollIntoViewIfNeeded();
      await instant.locator('svg').waitFor();
      assert.equal(await instant.locator('input').count(),0);
      assert.equal(await instant.locator('.step span').textContent(),'14.400 s');
      assert.equal(await instant.locator('[data-id=count-later]').textContent(),'1');
    }
    for(const format of ['A4','Letter'])checkGuide(await print(proof,format),format,frames);
    await proof.close();
  }

  for(const offline of [false,true]){
    const source=offline?file('out/Phasepaint-workshop.html'):base;
    const workshop=await open(offline),issued=[];
    workshop.on('request',req=>issued.push(req.url()));
    const url=new URL('?show=mole&at=17014&air=444&labels=0',source);
    await workshop.goto(url.href);
    await workshop.locator('.art svg').waitFor();
    await workshop.locator('#export').click();
    await workshop.getByLabel('Start paused',{exact:false}).check();
    await workshop.getByLabel('Include speaker notes',{exact:false}).check();
    const button=workshop.locator('.row').filter({hasText:'Illustrated guide'});
    assert(issued.every(r=>!r.endsWith('guide.mjs')));
    const result=await download(workshop,button,'mole-'+offline);
    const html=readFileSync(result,'utf8');
    assert(!html.includes(show('mole').cues[0].notes));
    assert.equal(html,await illustrated(show('mole'),{ms:17014,air:444,labels:false}));
    if(offline)assert.deepEqual(issued,[url.href]);
    await workshop.close();

    const opened=await open(true);
    await opened.goto(result.href+'#step-blink');
    const light=opened.locator('#step-blink');
    await light.locator('svg').waitFor();
    assert.equal(await light.locator('input').inputValue(),'17014');
    assert.equal(await light.locator('[data-id=window] g').getAttribute('opacity'),'1');
    assert.equal(await light.locator('[data-note]').first().getAttribute('display'),'none');
    await opened.close();
  }
  assert.deepEqual(errors,[]);
  console.log('Guide passed HTTP and offline export, two successive saves, chosen frames, 28 layouts and both paper sizes for all four shows.');
}finally{
  await browser.close();
  rmSync(temp,{recursive:true,force:true});
}
