// One cold HTTP response, two real browser downloads, then a disconnected
// article and a workshop import. Run after node present/pack.mjs.
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {mkdtempSync,readFileSync,rmSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {pathToFileURL} from 'node:url';
import {chromium} from 'playwright';
import sharp from 'sharp';
import {checkMail,mailReadings} from './read-proof.mjs';
import {tick,receipts} from './examples/tick.mjs';

const base=new URL(process.argv[2]||'http://127.0.0.1:8792/present/');
const browser=await chromium.launch({executablePath:process.env.CHROME||process.env.TEST_CHROME});
const tmp=mkdtempSync(join(tmpdir(),'phasepaint-receipts-'));
const errors=[];
const page=async options=>{
  const p=await browser.newPage({viewport:{width:1280,height:960},reducedMotion:'reduce',...options});
  p.setDefaultTimeout(10000);
  p.on('pageerror',e=>errors.push(String(e)));
  p.on('console',m=>{if(m.type()==='error')errors.push(m.text())});
  return p;
};
try{
  const p=await page({hasTouch:true,acceptDownloads:true});
  const el=q=>p.locator(q);
  const requests=[];
  p.on('request',req=>requests.push(req.url()));
  const url=new URL('tick.html',base);
  const response=await p.goto(url.href);
  assert.ok((await response.body()).equals(readFileSync(new URL('tick.html',import.meta.url))));
  await el('[data-id=letter]').waitFor();
  // Sample the lower flap of each envelope, below the triangular opening.
  const shot=await el('#plate').screenshot();
  const {data,info}=await sharp(shot).removeAlpha().raw().toBuffer({resolveWithObject:true});
  for(const [index,[a,b]] of receipts.entries()){
    const r=Math.floor(index/60);
    const x=Math.floor((92+index%60*18)*info.width/1200);
    const y=Math.floor((186+r*17+(r>=10?13:0))*info.height/600);
    const offset=(y*info.width+x)*3;
    const actual=data.subarray(offset,offset+3).toString('hex');
    assert.equal('#'+actual,tick.palette[a===b?'quiet':a<b?'gold':'aqua'],'envelope '+(index+1));
  }
  assert.deepEqual(await p.evaluate(checkMail),mailReadings);
  const letters=el('.envelopes');
  await letters.press('Home');
  assert.equal(await el('[data-id=letter]').textContent(),'Letter 1');
  await letters.press('ArrowDown');
  assert.equal(await el('[data-id=letter]').textContent(),'Letter 61');
  await el('#next').click();
  assert.equal(await el('[data-id=letter]').textContent(),'Letter 62');
  const point=async index=>{
    await letters.scrollIntoViewIfNeeded();
    const b=await letters.boundingBox(),r=Math.floor(index/60);
    await p.touchscreen.tap(b.x+(index%60+.5)*b.width/60,b.y+(9+17*r+(r>=10?13:0))*b.height/234);
    assert.equal(+await letters.getAttribute('aria-valuenow'),index+1);
  };
  for(const width of [320,375,414,430,580,600,720,768,888,889,1024,1440]){
    await p.setViewportSize({width,height:900});
    for(const index of [0,200,260,599,600,779])await point(index);
    assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'Overflow at '+width);
    await el('.transport input').evaluate((slider,cues)=>{
      for(const {at,title} of cues){
        slider.value=at;
        slider.dispatchEvent(new Event('input'));
        const words=document.querySelector('.cue').getBoundingClientRect();
        const sheet=document.querySelector('.sheet').getBoundingClientRect();
        if(words.bottom>sheet.top+sheet.height*154/600)throw Error('Caption crosses rule at '+innerWidth+' '+title);
      }
    },tick.cues);
  }
  await el('[data-tick="38460"]').click();
  await el('#play').click();
  const time=()=>el('.transport input').inputValue();
  await p.waitForFunction(()=>document.querySelector('#play').textContent==='Resume');
  assert.equal(await time(),'14400');
  await p.waitForTimeout(100);
  assert.equal(await time(),'14400');
  await el('#play').click();
  await p.waitForFunction(()=>+document.querySelector('.transport input').value>14401);
  await el('#play').click();
  const paused=await time();
  assert(+paused>14401&&+paused<38460);
  await p.waitForTimeout(100);
  assert.equal(await time(),paused);
  await el('[data-tick="19800"]').click();
  for(const format of ['A4','Letter']){
    const pdf=await p.pdf({format,tagged:true,printBackground:true});
    const body=execFileSync('pdftotext',['-layout','-','-'],{input:pdf,encoding:'utf8',timeout:15000});
    assert.equal(body.split('\f').filter(s=>s.trim()).length,1);
    for(const text of ['220 letters took longer.','Letter 201','15,780 ticks later','8.383 s'])assert(body.includes(text),text);
    assert.doesNotMatch(body,/See the split|Save offline|Letter 261/);
    await p.waitForFunction(()=>document.querySelector('[data-id=letter]').textContent==='Letter 261');
    assert.equal(await time(),'19800');
  }
  const save=async id=>{
    const [download]=await Promise.all([p.waitForEvent('download'),el(id).click()]);
    const path=join(tmp,download.suggestedFilename());
    await download.saveAs(path);
    return path;
  };
  const local=await save('#save'),source=await save('#source');
  assert.deepEqual(JSON.parse(readFileSync(source)),tick);
  assert.deepEqual(requests,[url.href]);
  await el('footer [data-talk]').click();
  await el('.art svg').first().waitFor();
  assert.equal(await el('h1').textContent(),'The first difference');
  await p.keyboard.press('.');
  assert.equal(await el('h1').textContent(),'One tick later');
  await el('#choose').click();
  assert.equal(await el('.row b').filter({hasText:'Inspect the sorting office'}).count(),1);
  await p.close();

  const offline=await page({offline:true});
  const seen=[];
  offline.on('request',req=>seen.push(req.url()));
  const file=pathToFileURL(local).href,workshop=new URL('out/Phasepaint-workshop.html',import.meta.url).href;
  await offline.goto(file);
  assert.deepEqual(await offline.evaluate(checkMail),mailReadings);
  await offline.goto(workshop);
  await offline.locator('#choose').click();
  const [dialog]=await Promise.all([offline.waitForEvent('filechooser'),offline.getByText('Open local files',{exact:true}).click()]);
  await dialog.setFiles(source);
  await offline.getByRole('slider',{name:'Scrub the two timelines'}).press('End');
  assert.equal(await offline.locator('[data-id=count-later]').textContent(),'220');
  await offline.locator('#chapters button').filter({hasText:'Split'}).click();
  await offline.locator('#edit').click();
  const cursor=offline.locator('[data-id=cursor]');
  const splitPosition=await cursor.getAttribute('transform');
  const duration=offline.getByLabel('Duration (ms)');
  assert.equal(await duration.inputValue(),'1');
  await offline.getByText('Split cue',{exact:true}).click();
  assert.match(await offline.locator('.warning').textContent(),/Lengthen/);
  await duration.fill('3000');
  await duration.press('Tab');
  assert.equal(await duration.inputValue(),'3000');
  assert.equal(await cursor.getAttribute('transform'),splitPosition);
  await offline.locator('#undo').click();
  assert.equal(await duration.inputValue(),'1');
  assert.equal(await offline.locator('[data-id=count-later]').textContent(),'1');
  assert.deepEqual(seen,[file,workshop]);
  assert.deepEqual(errors,[]);
  console.log('Checked 780 envelope colours, 72 touches, 120 captions, the first-split pause, both paper sizes, the hosted talk and both downloads with offline editing.');
}finally{
  await browser.close();rmSync(tmp,{recursive:true,force:true});
}
