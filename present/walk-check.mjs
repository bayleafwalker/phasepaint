// Check the public tour, fresh recordings and the recorder prepared by Export.
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import {mkdtempSync,readFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {walkthrough} from './walk.mjs';
import {walkTrace} from './walk-trace.mjs';
import {checkWalk,walkReadings} from './read-proof.mjs';

const base=new URL(process.argv[2]||'http://127.0.0.1:8792/present/');
const browser=await chromium.launch({executablePath:process.env.CHROME||process.env.TEST_CHROME});
const dir=mkdtempSync(join(tmpdir(),'phasepaint-tour-'));
const errors=[];
const file=name=>readFileSync(new URL(name,import.meta.url));
const click=(p,id)=>p.evaluate(id=>document.getElementById(id).click(),id);
const seek=(p,t)=>p.evaluate(t=>{
  const slider=document.querySelector('#time');
  slider.value=t;slider.dispatchEvent(new Event('input'));
},t);
const tick=(p,t)=>p.evaluate(t=>window.advance(t),t);
let n=0;
async function save(page,button='#save'){
  const [download]=await Promise.all([page.waitForEvent('download'),page.locator(button).evaluate(b=>b.click())]);
  const path=join(dir,++n+'-'+download.suggestedFilename());
  await download.saveAs(path);
  const html=readFileSync(path,'utf8');
  assert.equal(html.split('</script>').length,3);
  assert.ok(html.includes('function createShow('));
  const args=JSON.parse(html.match(/id="performance">([^<]+)<\/script>/)[1]);
  assert.ok(args[0].cues.every(c=>!Object.hasOwn(c,'notes')));
  return {url:pathToFileURL(path),args,html};
}
async function open(url,fake=true,touch=false){
  const page=await browser.newPage({offline:url.protocol==='file:',reducedMotion:'reduce',
    acceptDownloads:true,hasTouch:touch,viewport:{width:1280,height:840}});
  page.setDefaultTimeout(7500);
  page.on('pageerror',e=>errors.push(String(e)));
  page.on('console',m=>{if(m.type()==='error')errors.push(m.text())});
  if(fake)await page.addInitScript(()=>{
    let now=1000,id=0,hidden=false;
    const frames=new Map();
    performance.now=()=>now;
    window.requestAnimationFrame=fn=>{frames.set(++id,fn);return id};
    window.cancelAnimationFrame=key=>frames.delete(key);
    window.advance=ms=>{
      now+=ms;
      const batch=[...frames.values()];frames.clear();
      for(const fn of batch)fn(now);
      return batch.length;
    };
    Object.defineProperty(document,'hidden',{get:()=>hidden});
    window.hide=on=>{hidden=on;document.dispatchEvent(new Event('visibilitychange'))};
  });
  const requests=[];
  page.on('request',req=>requests.push(req.url()));
  const reply=await page.goto(url.href);
  if(url.protocol!=='file:')assert.equal((await reply.body()).toString(),walkthrough());
  assert.deepEqual(requests,[url.href]);
  page.on('request',req=>errors.push(req.url()));
  assert.equal(await page.locator('.plate svg').count(),1);
  return page;
}
const current=p=>p.evaluate(()=>[+document.querySelector('#time').value,document.querySelector('h1').textContent,
  document.querySelector('#spot').hidden,document.querySelector('[data-note]')?.getAttribute('display')==='none']);
const reading=p=>p.locator('[data-id=retry-result]').getAttribute('opacity');
const pick=(p,data)=>p.locator('#file').setInputFiles({name:'local.show.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(data))});
try{
  const path=new URL('walk.html',base);
  const demo=await open(path,false);
  assert.deepEqual(await demo.evaluate(checkWalk),walkReadings);
  for(const [width,height] of [[320,720],[375,780],[390,824],[600,900],[706,900],[768,1024],[568,320],[667,375],[844,390],[1060,730],[1440,940]]){
    await demo.setViewportSize({width,height});
    for(const t of [0,5617,9300,12100]){
      await seek(demo,t);
      assert.ok(await demo.evaluate(()=>{
        const box=s=>document.querySelector(s).getBoundingClientRect();
        const words=box('.words'),plate=box('.plate'),bar=box('.controls');
        return document.documentElement.scrollWidth<=innerWidth &&
          (words.left>=plate.right?Math.max(bar.bottom,box('#record').bottom)<=innerHeight:
           words.top>=plate.bottom-.5?words.bottom<=bar.top+.5:
            words.bottom<=plate.top+.25*plate.height)&&
          box('#play').right<=innerWidth&&box('#record').right<=innerWidth;
      }),width+'px at '+t);
    }
  }
  await seek(demo,12000);
  await click(demo,'play');
  await demo.waitForFunction(()=>+document.getElementById('time').value>12030);
  await click(demo,'play');
  const first=await save(demo);
  await demo.close();
  const p=await open(first.url);
  assert.deepEqual(await p.evaluate(checkWalk),walkReadings);
  await seek(p,1700);
  await click(p,'record');
  await click(p,'play');
  await click(p,'ambient');
  await tick(p,0);await tick(p,150);
  const b=await p.locator('.plate').boundingBox();
  const xy=(x,y)=>[b.x+b.width*x/1200,b.y+b.height*y/600];
  await p.mouse.move(...xy(457,393));await p.mouse.down();
  await tick(p,40);await p.mouse.move(...xy(550,360));
  await tick(p,46);await p.mouse.up();
  await tick(p,14);
  await click(p,'labels');
  await click(p,'ambient');
  await tick(p,100);
  await seek(p,2000);
  await tick(p,150);
  await seek(p,11800);
  await tick(p,100);
  await click(p,'finish');
  const captured=await save(p);
  assert.equal(captured.args[1].end,600);
  const tour=walkTrace(20000).open(captured.args[1]);
  for(const [t,ms,air,hidden,showLabels] of [[0,1700,1700,true,1],[149,1700,1700,true,1],
    [151,1850,1850,false,1],[190,1890,1890,false,1],[236,1936,1936,true,1],[250,1950,1950,true,0],
    [350,2000,1950,true,0],[499,2000,1950,true,0],[600,11800,1950,true,0]]){
    const pose=tour.at(t);
    assert.deepEqual([pose.ms,pose.air,!pose.point,pose.labels],[ms,air,hidden,showLabels]);
  }
  assert.equal(tour.at(190).point,1+550+1201*360);
  await p.close();
  const q=await open(captured.url);
  await click(q,'play');await tick(q,0);await tick(q,190);
  assert.deepEqual(await current(q),[190,'Two clocks at North Mole',false,false]);
  await tick(q,60);
  assert.deepEqual(await current(q),[250,'Two clocks at North Mole',true,true]);
  await click(q,'try');await seek(q,17014);await click(q,'back');
  assert.deepEqual(await current(q),[250,'Two clocks at North Mole',true,true]);
  await seek(q,500);
  assert.deepEqual(await current(q),[500,'One turn, two movements',true,true]);
  await click(q,'record');await tick(q,100);await click(q,'cancel');
  assert.deepEqual((await save(q)).args,captured.args);
  await click(q,'record');await tick(q,1321);
  await q.evaluate(()=>{window.hide(true);window.hide(false)});
  assert.match(await q.locator('#notice').textContent(),/left view/);
  assert.equal((await save(q)).args[1].end,1321);
  await click(q,'record');await click(q,'play');await tick(q,0);await tick(q,180100);
  assert.equal((await save(q)).args[1].end,180000);
  assert.equal(await tick(q,20),0);
  const source=JSON.parse(file('examples/post.json'));
  source.title='Paper </script><script>window.injected=true</script> & $&';
  source.cues[1].notes='Unpublished cue 452';
  await pick(q,source);
  await q.waitForFunction(()=>document.querySelector('[data-id=retry-result]'),null,{polling:25});
  assert.equal(await q.locator('#save').isDisabled(),true);
  await pick(q,{...source,unexpected:true});
  await q.waitForFunction(()=>document.querySelector('#notice').textContent.includes('Unexpected property'),null,{polling:25});
  await seek(q,6888);
  assert.equal(await reading(q),'0');
  await click(q,'record');await tick(q,400);
  await q.keyboard.press('.');assert.equal(await reading(q),'1');
  await tick(q,600);await q.keyboard.press(',');await tick(q,200);
  await click(q,'finish');
  const exact=await save(q);
  assert.ok(!exact.html.includes('Unpublished cue 452'));
  assert.equal(exact.args[0].title,source.title);
  await q.close();
  const r=await open(exact.url);
  assert.equal(await r.evaluate(()=>Boolean(window.injected)),false);
  for(const [t,expected] of [[399,'0'],[400,'1'],[999,'1'],[1000,'0'],[0,'0'],[401,'1']]){
    await seek(r,t);assert.equal(await reading(r),expected);
  }
  await r.close();

  const mobile=await open(first.url,false,true);
  await mobile.setViewportSize({width:390,height:844});
  await mobile.locator('#record').tap();
  const touch=await mobile.context().newCDPSession(mobile);
  const area=await mobile.locator('[aria-label="Drag the water separately"]').boundingBox();
  for(const [type,percent] of [['touchStart',.1],['touchMove',.6],['touchEnd',null]]){
    await touch.send('Input.dispatchTouchEvent',{type,touchPoints:percent?[{x:area.x+percent*area.width,y:area.y+area.height/2,id:11}]:[]});
    await mobile.waitForTimeout(70);
  }
  await mobile.locator('#finish').tap();
  const water=await save(mobile);
  const changed=water.args[1].changes;
  assert.ok(changed.some(row=>row[3]>0));
  const gesture=walkTrace(20000).open(water.args[1]);
  assert.equal(gesture.at(gesture.end).point,0);
  assert.ok(Math.abs(gesture.at(gesture.end).air-2400)<30);
  await mobile.close();

  const editor=await browser.newPage({reducedMotion:'reduce',acceptDownloads:true});
  editor.setDefaultTimeout(7500);
  // On a cold connection the toolbar can paint before the first scene arrives.
  const gate=Promise.withResolvers();
  await editor.route('**/examples/mole.json',async route=>{
    await gate.promise;await route.continue();
  },{times:1});
  try{
    await Promise.all([editor.waitForRequest('**/examples/mole.json'),
      editor.goto(new URL('?show=mole&at=17014&air=1555&labels=0',base).href)]);
    assert.equal(await editor.locator('.art svg').count(),0);
    assert.equal(await editor.locator('#choose').isEnabled(),true);
    assert.equal(await editor.locator('.actions button:disabled').count(),4,'drawing commands while opening');
  }finally{gate.resolve()}
  await editor.locator('#export').click();
  assert.equal(await editor.locator('.actions button:disabled').count(),0);
  const prepared=await save(editor,'button.row:has-text("Walkthrough recorder")');
  assert.deepEqual(prepared.args[2],[17014,1555,0]);
  const fresh=await open(prepared.url);
  assert.deepEqual(await current(fresh),[17014,'Catch a passing light',true,true]);
  await click(fresh,'record');await tick(fresh,300);await click(fresh,'finish');
  const hold=await save(fresh);
  assert.deepEqual(hold.args[1],{end:300,changes:[[0,17014,1555,0,0]]});
  await fresh.close();
  await editor.locator('#choose').click();
  const [opened]=await Promise.all([editor.context().waitForEvent('page'),editor.getByText('Record a walkthrough',{exact:true}).click()]);
  await opened.waitForLoadState('domcontentloaded');
  assert.equal(opened.url(),path.href);
  assert.equal(await opened.evaluate(()=>window.opener),null);
  await opened.close();
  // An unavailable example must still leave a route to the user's own work.
  await editor.route('**/examples/mole.json',route=>route.fulfill({status:503,body:'Unavailable'}),{times:1});
  await editor.goto(new URL('?show=mole',base).href);
  await editor.locator('#player p').filter({hasText:'Could not open'}).waitFor();
  assert.equal(await editor.locator('.actions button:disabled').count(),4);
  await editor.locator('#choose').click();
  const [picker]=await Promise.all([editor.waitForEvent('filechooser'),editor.getByText('Open local files',{exact:true}).click()]);
  await picker.setFiles({name:'post.show.json',mimeType:'application/json',buffer:file('examples/post.json')});
  await editor.locator('#player [data-id=retry-result]').waitFor({state:'attached'});
  await editor.locator('#panel').waitFor({state:'hidden'});
  assert.equal(await editor.locator('.actions button:disabled').count(),0);
  await editor.close();
  assert.deepEqual(errors,[]);
  console.log('Walkthrough passed. 44 layouts, both clocks, pointer and touch, two offline revisions, cancellation, time limit, hidden page, one-millisecond reversal and pinned workshop export.');
}finally{
  await browser.close();
  rmSync(dir,{recursive:true,force:true});
}
