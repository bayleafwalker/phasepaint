// The shipped browser show never loads the original LFB program or Wasm.
// This check reads both locally to compare actual Chromium output.
import {chromium} from 'playwright';
import sharp from 'sharp';
import assert from 'node:assert/strict';
import {reference} from './examples/mole.mjs';

const base=new URL(process.argv[2]||'http://127.0.0.1:8792/present/');
const browser=await chromium.launch({executablePath:process.env.CHROME||process.env.TEST_CHROME});
try{
  const c=await browser.newContext({viewport:{width:1500,height:940},reducedMotion:'reduce'});
  const p=await c.newPage();
  const el=q=>p.locator(q);
  const errors=[],requests=[];
  p.setDefaultTimeout(7500);
  p.on('pageerror',e=>errors.push(String(e)));
  p.on('console',m=>{if(m.type()==='error')errors.push(m.text())});
  p.on('request',req=>requests.push(req.url()));
  await p.goto(new URL('?show=mole&at=2014&air=36&labels=0',base).href);
  await el('[data-id=painting]').waitFor();
  assert.ok(requests.every(u=>new URL(u).origin===base.origin&&!/\.wasm|\.qfp|\/studio|\/export|\/examples\/(lock|post)/.test(u)));
  const count=requests.length;
  await c.setOffline(true);
  await p.addStyleTag({content:'main{margin-top:20px}#surface{max-width:1200px;width:1200px}'});
  const painting=el('[data-id=painting]');
  const time=el('.scrub input');
  const ms=async()=>Number(await time.inputValue());
  const beam=p.getByRole('slider',{name:'Drag the beam and flag'});
  const water=p.getByRole('slider',{name:'Drag the water separately'});
  const state=el('[data-id=window] g');
  const slider=async el=>Number(await el.getAttribute('aria-valuenow'));
  const check=async (t,a)=>{
    const ref=reference.drawPhases([[Math.floor(t*144/1000),720],[Math.floor(a*144/1000)+36,192]]);
    const expected=Buffer.from(ref.buffer,ref.byteOffset);
    const png=await painting.screenshot({animations:'disabled'});
    const {data,info}=await sharp(png).ensureAlpha().raw().toBuffer({resolveWithObject:true});
    assert.equal(info.width,768);
    assert.equal(info.height,384);
    for(let i=0;i<96*48;i++){
      const index=(Math.floor(i/96)*8+4)*768+(i%96)*8+4;
      if(data.readUInt32LE(4*index)!==expected.readUInt32LE(4*i))
        assert.fail('Changed pixel '+i+' at '+t+' ms / '+a+' ms');
    }
    assert.equal(+(await state.getAttribute('opacity')),+reference.events(Math.floor(t*144/1000)).includes('passing-light'));
  };
  await check(2014,36);
  await water.press('Home');
  await beam.press('Home');
  await check(0,0);
  for(const [t,a] of [[1999,0],[2000,0],[2083,0],[2084,0],[5400,0],[16667,0],[17500,0],[20000,0]]){
    await time.evaluate((e,t)=>{e.value=t;e.dispatchEvent(new Event('input'))},t);
    await check(t,a);
  }
  await water.press('End');
  await check(20000,3999);
  assert.equal(await slider(beam),100);
  await beam.press('Home');
  await check(0,3999);
  await el('.air').click();
  await p.waitForFunction(()=>document.querySelector('[aria-label="Drag the water separately"]').getAttribute('aria-valuenow')<95);
  assert.equal(await ms(),0);
  await el('.start').click();
  await water.press('Home');
  assert.equal(await el('.air').getAttribute('aria-pressed'),'false');
  await p.waitForFunction(()=>Number(document.querySelector('.scrub input').value)>120);
  assert.equal(await slider(water),0);
  await el('.start').click();
  await p.getByRole('button',{name:'Inspect the passing light'}).click();
  await p.mouse.move(1,1);
  assert.equal(await ms(),17014);
  await check(17014,0);
  assert.equal(requests.length,count);
  assert.deepEqual(errors,[]);
  console.log('North Mole verified 13 Chromium captures against Blood, both clock holds and offline controls.');
}finally{
  await browser.close();
}
