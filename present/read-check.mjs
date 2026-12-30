// The same single HTML file must work at the served URL and after a cold
// launch from disk with no network. No page-level player controls are assumed.
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import {readFileSync} from 'node:fs';
const base=new URL(process.argv[2]||'http://127.0.0.1:8792/present/');
const local=new URL('read.html',import.meta.url);
const browser=await chromium.launch({executablePath:process.env.CHROME||process.env.TEST_CHROME});
try{
  for(const offline of [true,false]){
    const url=offline?local:new URL('read.html',base);
    const c=await browser.newContext({offline,reducedMotion:'reduce',viewport:{width:1280,height:900}});
    const requests=[],errors=[];
    c.on('request',req=>requests.push(req.url()));
    const p=await c.newPage();
    p.setDefaultTimeout(10000);
    p.on('pageerror',e=>errors.push(String(e)));
    p.on('console',m=>{if(m.type()==='error')errors.push(m.text())});
    const response=await p.goto(url.href);
    if(!offline)assert.ok((await response.body()).equals(readFileSync(local)),'Different article at deployed URL');
    const el=q=>p.locator(q);
    const press=async(id,t)=>el('#'+id+' [data-at="'+t+'"]').click();
    const held=async (q,ms=200)=>{
      const start=await el(q).getAttribute('aria-valuenow');
      await p.waitForTimeout(ms);
      assert.equal(await el(q).getAttribute('aria-valuenow'),start);
    };
    const advances=async q=>{
      const v=await el(q).getAttribute('aria-valuenow');
      await p.waitForFunction(([q,v])=>document.querySelector(q).getAttribute('aria-valuenow')!==v,[q,v]);
    };
    await el('#mole svg').waitFor();
    assert.equal(await el('.plate>svg').count(),3);
    const allIDs=await p.evaluate(()=>Array.from(document.querySelectorAll('[id]'),e=>e.id));
    assert.equal(new Set(allIDs).size,allIDs.length);
    const lamp='#mole [aria-label="Drag the beam and flag"]';
    const sea='#mole [aria-label="Drag the water separately"]';
    await held(lamp);await held(sea);
    await el('#mole [data-play]').click();await advances(lamp);
    await held(sea);
    await press('mole',17014);
    assert.equal(await el('#mole .value').textContent(),'Passing light');
    await el('#mole [data-air]').click();await advances(sea);await held(lamp);
    await el('#lock').evaluate(e=>e.scrollIntoView());
    await p.waitForTimeout(100);
    await held(sea);
    for(const [at,value] of [[9400,'0.0'],[12250,'2.0'],[15100,'4.0']]){
      await press('lock',at);
      assert.equal(await el('#lock .value').textContent(),value+' m rise');
    }
    await el('#lock [data-play]').click();
    await p.waitForFunction(()=>document.querySelector('#lock .value').textContent==='4.0 m rise'&&
      document.querySelector('#lock [data-play]').textContent==='Lift the boat');
    await p.getByRole('button',{name:'See water drain to the lower canal'}).click();
    assert.equal(await el('#lock [data-id=boat]').getAttribute('transform'),'translate(1048 282)');
    const mark=el('#post [data-id=retry-attempt-3] g');
    for(const [at,v] of [[6889,'1'],[6888,'0'],[6889,'1']]){
      await press('post',at);assert.equal(await mark.getAttribute('opacity'),v);
    }
    for(const [at,n] of [[10000,'37'],[14000,'-13']]){
      await press('post',at);assert.equal(await el('#post [data-id=lead-count]').textContent(),n);
    }
    for(const width of [320,375,640,768,1024,1440]){
      await p.setViewportSize({width,height:800});
      assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'Overflow at '+width);
    }
    assert.deepEqual(requests,[url.href]);
    assert.deepEqual(errors,[]);
    await c.close();
    console.log(offline?'Cold article':'Served article','one file, three figures, independent holds, full lift and one-millisecond reversal.');
  }
}finally{await browser.close()}
