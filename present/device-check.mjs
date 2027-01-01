// Run node present/device-check.mjs [base URL] [--realtime] with Chromium and Poppler.
import assert from 'node:assert/strict';
import {mkdtempSync,readFileSync,rmSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {pathToFileURL} from 'node:url';
import {chromium} from 'playwright';
import {checkDeviceSheet} from './print-proof.mjs';
import {verifyReport} from './device-report.mjs';
import {device} from './device.mjs';

const base=new URL(process.argv.slice(2).find(a=>!a.startsWith('--'))||'http://127.0.0.1:8792/present/');
const browser=await chromium.launch({executablePath:process.env.CHROME||process.env.TEST_CHROME});
const dir=mkdtempSync(join(tmpdir(),'phasepaint-check-')),errors=[];
let count=0;
async function save(page,button,name){
  const [file]=await Promise.all([page.waitForEvent('download'),page.locator(button).evaluate(el=>el.click())]);
  assert.equal(file.suggestedFilename(),name);
  const target=join(dir,++count+'-'+name);
  await file.saveAs(target);
  return target;
}
async function report(page){
  const data=JSON.parse(readFileSync(await save(page,'#report','Phasepaint-playback.json')));
  verifyReport(data);
  return data;
}
async function open(url,clock){
  const page=await browser.newPage({offline:url.protocol==='file:',reducedMotion:'reduce',
    acceptDownloads:true,viewport:{width:1280,height:840}});
  page.setDefaultTimeout(9000);
  page.on('pageerror',e=>errors.push(String(e)));
  page.on('console',m=>{if(m.type()==='error')errors.push(m.text())});
  const requests=[];
  page.on('request',req=>requests.push(req.url()));
  if(clock)await page.addInitScript(()=>{
    const frames=new Map(),intersections=[];
    let id=0,t=300,hidden=false;
    performance.now=()=>t;
    window.requestAnimationFrame=fn=>{frames.set(++id,fn);return id};
    window.cancelAnimationFrame=key=>frames.delete(key);
    Object.defineProperty(document,'hidden',{get:()=>hidden});
    window.IntersectionObserver=class{
      constructor(fn){intersections.push(fn)}
      observe(){}
      disconnect(){}
    };
    window.test={
      tick(delta){
        t+=delta;
        const batch=[...frames.values()];frames.clear();
        for(const fn of batch)fn(t);
        return batch.length;
      },
      visible(value){
        hidden=!value;
        document.dispatchEvent(new Event('visibilitychange'));
      },
      inside(value){for(const fn of intersections)fn([{isIntersecting:value}])},
      click(id){document.getElementById(id).click()},
    };
  });
  const reply=await page.goto(url.href);
  if(url.protocol!=='file:')assert.equal((await reply.body()).toString(),device());
  await page.waitForFunction(()=>!document.querySelector('#start').disabled,null,{polling:40});
  assert.deepEqual(requests,[url.href]);
  page.on('request',req=>errors.push(req.url()));
  return page;
}
try{
  const menu=await browser.newPage({reducedMotion:'reduce'});
  await menu.goto(base.href);
  await menu.locator('#choose').click();
  for(const [name,path] of [['Test this browser','device.html'],['Lift the boat step by step','guide.html']]){
    const [opened]=await Promise.all([menu.context().waitForEvent('page'),menu.getByText(name,{exact:true}).click()]);
    await opened.waitForLoadState('domcontentloaded');
    assert.equal(opened.url(),new URL(path,base).href);
    assert.equal(await opened.evaluate(()=>window.opener),null);
    await opened.close();
  }
  await menu.context().close();
  const web=await open(new URL('device.html',base),true);
  assert.equal(await web.evaluate(()=>test.tick(100)),0,'Idle page requested a frame');
  assert.deepEqual(await web.locator('#samples small').allInnerTexts().then(a=>a.slice(0,3)),['2 lines','2 lines','2 lines']);
  // A coarse schedule deliberately visits every cue while missing most positions.
  await web.evaluate(async()=>{
    test.click('long');test.click('start');
    for(let i=0;i<18;i++){
      if(test.tick(20)!==1)throw Error('Missing opening frame');
      for(let j=0;j<34;j++)test.tick(1000);
      await Promise.resolve();
    }
  });
  const coarse=await report(web);
  assert.equal(coarse.completed,18);
  assert.equal(coarse.summary.reached,108);
  assert.equal(coarse.summary.positions,18*34);
  // The first pose is presented on click. The first distinct update includes
  // the 20 ms wait for the first callback plus the one-second interval.
  assert.equal(coarse.summary.maxGapMs,1020);
  assert.equal(await web.locator('#bars .missed').count(),34);
  assert.equal(await web.locator('tbody tr').count(),18);
  assert.equal(await web.evaluate(()=>test.tick(500)),0);
  const copy=await save(web,'#offline','Phasepaint-device.html');
  assert.ok(!readFileSync(copy,'utf8').includes(coarse.startedUTC));
  const file=await open(pathToFileURL(copy),true);
  assert.equal(await file.locator('#report').isHidden(),true);
  assert.equal(await file.locator('tbody tr').count(),0);
  await file.evaluate(()=>{
    test.click('start');
    for(let i=0;i<=1700;i++)test.tick(20);
  });
  const single=await report(file);
  assert.equal(single.completed,1);
  assert.equal(single.summary.positions,816);
  assert.equal(single.summary.p95GapMs,20);
  assert.equal(single.summary.maxGapMs,40);
  assert.equal(single.summary.reached,6);
  assert.equal(single.build,coarse.build);
  assert.equal(single.labels.find(l=>l.id==='rtl').direction,'rtl');
  assert.ok(single.labels.every(l=>l.clipped===false&&l.width===360&&l.height===170));
  assert.equal(await file.locator('#bars .missed').count(),0);
  await file.evaluate(()=>{
    test.click('start');test.tick(20);test.tick(17500);test.tick(16500);
  });
  const stall=await report(file);
  assert.equal(stall.summary.reached,3);
  assert.match(await file.innerText('#status'),/skipped cues/);
  for(const reason of ['hidden','off screen','stopped','Printing']){
    await file.evaluate(reason=>{
      test.visible(true);test.inside(true);
      test.click('start');test.tick(30);test.tick(1000);
      if(reason==='hidden')test.visible(false);
      if(reason==='off screen')test.inside(false);
      if(reason==='stopped')window.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape'}));
      if(reason==='Printing'){
        window.dispatchEvent(new Event('beforeprint'));
        window.dispatchEvent(new Event('afterprint'));
      }
    },reason);
    const partial=await report(file);
    assert.ok(partial.interrupted.includes(reason));
    assert.equal(partial.completed,0);
    assert.equal(await file.evaluate(()=>test.tick(1500)),0);
  }
  await file.evaluate(()=>test.click('start'));
  await file.setViewportSize({width:1180,height:820});
  await file.waitForFunction(()=>!document.querySelector('#report').hidden,null,{polling:50});
  assert.match((await report(file)).interrupted,/size/);
  for(const [width,height] of [[320,640],[375,800],[430,930],[568,320],[667,375],[844,390],[768,1024],[990,700],[1280,720],[1920,1080]]){
    await file.setViewportSize({width,height});
    const layout=await file.evaluate(()=>{
      const sample=document.querySelector('#samples .specimen div');
      return [document.documentElement.scrollWidth,sample.clientWidth,sample.clientHeight,
        ...[...document.querySelectorAll('#run button')].map(n=>n.scrollWidth<=n.clientWidth)];
    });
    assert.equal(layout[0],width,'Horizontal overflow');
    assert.deepEqual(layout.slice(1,3),[360,170]);
    assert.ok(layout.slice(3).every(Boolean));
  }
  const print=format=>file.pdf({format,printBackground:true});
  for(const format of ['A4','Letter'])checkDeviceSheet(await print(format),'Chromium '+format);
  await file.addStyleTag({content:'@media print{#printArt svg{visibility:hidden!important}}'});
  const blank=await print('A4');
  assert.throws(()=>checkDeviceSheet(blank,'hidden art'),/Missing plate/);
  const second=await open(pathToFileURL(await save(file,'#offline','Phasepaint-device.html')),false);
  assert.equal(await second.locator('#report').isHidden(),true);
  assert.equal(await second.innerText('#edition'),'Edition '+single.build.slice(0,12));
  if(process.argv.includes('--realtime')){
    await second.locator('#start').click();
    await second.locator('#report').waitFor({state:'visible',timeout:47000});
    const actual=await report(second);
    assert.equal(actual.completed,1);
    assert.equal(actual.summary.reached,6);
    assert.ok(actual.elapsedMs>33500);
    console.log('Timed play',actual.elapsedMs.toFixed(1),'ms,',actual.summary.positions,'positions,',actual.summary.maxGapMs,'ms longest gap');
  }
  assert.deepEqual(errors,[]);
  console.log('Device check passed two offline saves, ten layouts, two print sizes, 18 controlled passes, a skipped cue and five interruptions.');
}finally{
  await browser.close();
  rmSync(dir,{recursive:true,force:true});
}
