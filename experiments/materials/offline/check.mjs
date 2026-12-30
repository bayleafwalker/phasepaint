import { chromium } from 'playwright';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { build,output } from './bundle.mjs';
import { read } from '../dist/materials/recording/trace.mjs';
import { openProgram } from '../dist/living/lifeblood/program.mjs';

const data=name=>readFileSync(new URL('../dist/'+name,import.meta.url));
const score=JSON.parse(data('materials/runs/views.json'));
const pins={
  headroom:[900,0,4,0,896,0],
  saturation:[1200,199,5,0,996,0],
  'bad-data':[600,0,2,6,539,53],
  retries:[900,57,5,8,764,66],
  'one-try':[900,0,4,0,807,89],
  interruption:[900,57,5,8,764,66],
  outage:[900,0,0,0,810,90],
  classify:[900,0,0,0,797,103],
};
const programs={
  'last-ferry':'ferry/last-ferry.qfp.gz',
  'north-mole':'lifeblood/programs/north-mole.qfp.gz',
  'reed-light':'lifeblood/programs/reed-light.qfp.gz',
};
assert.ok(Buffer.from(build()).equals(readFileSync(output)),'Re-run node bundle.mjs after changing the publication');
assert.deepEqual(score.cues.map(c=>c.id),Object.keys(pins));

const browser=await chromium.launch({executablePath:process.env.CHROME});
try {
  const context=await browser.newContext({offline:true,reducedMotion:'reduce'});
  const requests=[],errors=[];
  context.on('request',req=>requests.push(req.url()));
  context.on('page',page=>{
    page.on('pageerror',err=>errors.push(String(err)));
    page.on('console',msg=>{if(msg.type()==='error')errors.push(msg.text());});
  });
  const page=await context.newPage();
  page.setDefaultTimeout(7500);
  const el=id=>page.locator('#'+id);
  const art=el('art');
  const figure=page.locator('phase-figure');
  const slider=figure.locator('input');
  const play=figure.locator('.play');
  const counts=async()=> (await figure.locator('dd').allTextContents()).map(Number);
  const painted=()=>art.evaluate(canvas=>canvas.toDataURL());
  async function checkCue(id) {
    await page.waitForFunction(id=>{
      const f=document.querySelector('phase-figure');
      return f?.getAttribute('view')===id && f.shadowRoot?.querySelector('output')!==null;
    },id);
    assert.deepEqual(await counts(),pins[id],id);
    assert.equal(await page.locator('#tabs [aria-current=step]').getAttribute('href'),'#'+id);
  }
  async function fits(width) {
    await page.setViewportSize({width,height:820});
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'page overflow at '+width);
    assert.ok(await figure.evaluate(f=>f.scrollWidth<=f.clientWidth),'figure overflow at '+width);
  }
  await page.goto(output.href);
  await checkCue('retries');
  assert.equal(await el('motion').textContent(),'Play painting');
  assert.deepEqual(await page.locator('#painting option').evaluateAll(ns=>ns.map(n=>n.value)),Object.keys(programs));
  assert.ok(await page.evaluate(()=>[...document.links].every(a=>a.getAttribute('href').startsWith('#'))));
  assert.equal(await page.locator('script[src],link[src],link[href],iframe,audio').count(),0);
  assert.equal(await page.locator('phase-figure link').count(),0);
  assert.equal(await page.locator('phase-figure style').count(),1);

  // The host starts paused at exactly two seconds in reduced motion. Compare
  // every pixel against the same published Wasm and program outside the DOM.
  for(const [id,path] of Object.entries(programs)){
    await el('painting').selectOption(id);
    await page.waitForFunction(name=>document.querySelector('#art').dataset.painting===name,id);
    const painter=await openProgram(data('living/lifeblood/life.wasm'),gunzipSync(data('living/'+path)));
    const expected=Buffer.from(painter.draw(BigInt(painter.hz)*2n));
    const actual=Buffer.from(await art.evaluate(c=>Array.from(c.getContext('2d').getImageData(0,0,c.width,c.height).data)));
    assert.ok(expected.equals(actual),id+' canvas mismatch at 2000 ms');
  }
  await el('painting').selectOption('last-ferry');
  await page.waitForFunction(()=>document.querySelector('#art').dataset.painting==='last-ferry');
  await page.keyboard.press('Escape');
  await el('heading').click();
  await page.keyboard.press('ArrowRight');await checkCue('one-try');
  await page.keyboard.press('ArrowLeft');await checkCue('retries');
  await el('next').click();await checkCue('one-try');
  await el('prev').click();await checkCue('retries');
  await slider.press('ArrowRight');
  assert.equal(await slider.inputValue(),'10100');
  assert.equal(await figure.getAttribute('view'),'retries','slider must not advance the talk');
  await figure.locator('.pin').click();
  await checkCue('retries');

  // A held painting must not move when only the recording plays, and vice versa.
  const still=await painted();
  await play.click();
  await page.waitForFunction(()=>document.querySelector('phase-figure').shadowRoot.querySelector('input').valueAsNumber>10000);
  await play.click();
  const stopped=await slider.inputValue();
  await page.waitForTimeout(160);
  assert.equal(await slider.inputValue(),stopped);
  assert.equal(await painted(),still);
  await figure.locator('.pin').click();
  await el('motion').click();
  await page.waitForFunction(old=>document.querySelector('#art').toDataURL()!==old,still);
  await el('motion').click();
  assert.equal(await slider.inputValue(),'10000');
  await checkCue('retries');
  await el('drawing').click();
  const dot=page.locator('#sketch [data-id=take] circle');
  const x=await dot.getAttribute('cx');
  await el('motion').click();
  await page.waitForFunction(x=>document.querySelector('#sketch [data-id=take] circle').getAttribute('cx')!==x,x);
  await el('motion').click();
  await el('counts').click();

  await el('prepare').click();
  await page.getByText('All recordings verified',{exact:true}).waitFor();
  let checked=0;
  for(const c of score.cues){
    await page.locator('#tabs a[href="#'+c.id+'"]').click();
    await checkCue(c.id);
    assert.equal(await el('heading').textContent(),c.heading);
    assert.equal(await el('caption').textContent(),c.caption);
    assert.equal(await slider.inputValue(),String(c.atMs));
    const trace=read(data('materials/runs/'+c.run+'.frames'));
    // Drive the public range input, then read the six rendered counters.
    const all=await slider.evaluate(slider=>{
      const rows=[];
      for(let ms=0;ms<=+slider.max;ms+=+slider.step){
        slider.valueAsNumber=ms;
        slider.dispatchEvent(new Event('input',{bubbles:true}));
        rows.push([...slider.getRootNode().querySelectorAll('dd')].map(n=>Number(n.textContent)));
      }
      return rows;
    });
    assert.equal(all.length,trace.count);
    for(const [i,row] of all.entries()){
      assert.deepEqual(row,Array.from(trace.at(i*trace.step)).slice(0,6),c.id+' sample '+i);
      checked++;
    }
    await figure.locator('.pin').click();
    await checkCue(c.id);
    await el('drawing').click();
    const id={normal:'heading-1',retry:'heading-2',drain:'heading-3'}[c.drawing];
    await page.locator('#sketch [data-id="'+id+'"]').waitFor();
    const values=await el('route-time').evaluate(range=>{
      const nodes=Array.from(document.querySelectorAll('#sketch [data-readout]'));
      const rows=[];
      // Use backwards seeks to catch accidental dependence on playback history.
      for(let ms=+range.max;ms>=0;ms-=+range.step){
        range.valueAsNumber=ms;
        range.dispatchEvent(new Event('input',{bubbles:true}));
        rows.push(Object.fromEntries(nodes.map(n=>[n.dataset.readout,n.isConnected?n.textContent:null])));
      }
      return rows.reverse();
    });
    const names=['arrived','waiting','busy','delayed','done','dead'];
    const expected=all.map(row=>Object.fromEntries(names.flatMap((name,i)=>
      (name==='delayed'&&c.drawing!=='retry')||(name==='dead'&&c.drawing==='normal')?[]:[[name,String(row[i])]])));
    assert.deepEqual(values,expected,c.id+' retained bound readouts');
    await el('route-reset').click();
    await el('counts').click();
    await checkCue(c.id);
  }
  assert.equal(checked,1368);
  for(const width of [1280,768,375,320])await fits(width);
  await el('prev').click();await checkCue('outage');
  await el('drawing').click();
  await page.locator('#sketch [data-id=shelf]').waitFor();
  await fits(320);
  await el('counts').click();
  await el('painting').selectOption('north-mole');
  await page.waitForFunction(()=>document.querySelector('#art').dataset.painting==='north-mole');
  await fits(320);

  // A fresh tab may enter a later cue directly. No adjacent file is needed.
  const fresh=await context.newPage();
  await fresh.goto(output.href+'#classify');
  await fresh.locator('phase-figure dd').first().waitFor();
  assert.deepEqual((await fresh.locator('phase-figure dd').allTextContents()).map(Number),pins.classify);
  assert.deepEqual(errors,[]);
  assert.deepEqual(requests.map(url=>url.split('#')[0]),[output.href,output.href]);
  console.log(checked,'counter samples in both directions, eight cues and all three 2 s painting frames matched.');
  console.log('Keyboard, independent clocks, offline hash entry, drawn routes and 320–1280 px layouts passed.');
  console.log('Two file: document loads, zero sidecars, zero network requests.');
}finally{await browser.close();}
