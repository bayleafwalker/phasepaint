import {chromium} from 'playwright';
import assert from 'node:assert/strict';
import {mkdtempSync,readFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {workshop} from './offline.mjs';

const base=new URL(process.argv[2]||'http://127.0.0.1:8792/present/');
const temp=mkdtempSync(join(tmpdir(),'phasepaint-studio-'));
const file=join(temp,'phasepaint.html');
const browser=await chromium.launch({executablePath:process.env.CHROME||process.env.TEST_CHROME});
try{
  for(const offline of [false,true]){
    const c=await browser.newContext({reducedMotion:'reduce',acceptDownloads:true,offline,
      viewport:{width:1280,height:800}});
    c.setDefaultTimeout(7500);
    const errors=[],requests=[];
    c.on('page',page=>{
      page.on('pageerror',e=>errors.push(String(e)));
      page.on('console',m=>{if(m.type()==='error')errors.push(m.text())});
    });
    c.on('request',req=>requests.push(req.url()));
    const page=await c.newPage();
    const el=q=>page.locator(q);
    const url=new URL('?show=lock&at=12250&air=444',offline?pathToFileURL(file):base);
    await page.goto(url.href);
    await el('.art svg').waitFor();
    if(!offline){
      await el('#choose').click();
      const [download]=await Promise.all([page.waitForEvent('download'),page.getByText('Save offline workshop').click()]);
      await download.saveAs(file);
      const built=await workshop(async url=>readFileSync(url,'utf8'));
      assert.ok(readFileSync(file,'utf8')===built,'hosted builder must match the local artifact');
    }
    await el('.notes').click();
    assert.ok(await el('.sheet').isVisible());
    const [pop]=await Promise.all([page.waitForEvent('popup'),el('#speaker').click()]);
    const speaker=q=>pop.locator(q);
    await speaker('.notes').waitFor();
    assert.equal(await pop.evaluate(()=>window.opener),null);
    assert.ok(await el('.sheet').isHidden());
    assert.ok(await el('.notes').isHidden());
    await page.keyboard.press('n');
    assert.ok(await el('.sheet').isHidden());
    assert.match(await speaker('.notes').textContent(),/fill valve/i);
    assert.equal(await speaker('h2').textContent(),'Match the upper canal');
    assert.ok(await speaker('.preview [data-id=boat]').count());
    if(process.env.SPEAKER_SHOT&&!offline)await pop.screenshot({path:process.env.SPEAKER_SHOT});
    await speaker('.next').click();
    assert.equal(await el('h1').textContent(),'Match the upper canal');
    await el('.prev').click();
    assert.match(await speaker('h1').textContent(),/gravity/);
    await speaker('input').check();
    assert.ok(await el('.sheet input').isChecked());
    await el('.scrub input').evaluate(i=>{i.value=16098;i.dispatchEvent(new Event('input'))});
    await speaker('.start').click();
    await pop.waitForFunction(()=>document.querySelector('.start').textContent==='Play');
    assert.equal(await el('.scrub input').inputValue(),'16099');
    await pop.keyboard.press('PageDown');
    assert.equal(await el('.scrub input').inputValue(),'16100');
    await el('#chapters button').last().click();
    assert.equal(await speaker('h2').textContent(),'End of presentation');
    assert.ok(await speaker('.preview').isHidden());
    await pop.close();
    await el('.notes').waitFor();
    assert.equal(await el('#speaker').getAttribute('aria-pressed'),'false');
    await page.setViewportSize({width:375,height:802});
    await el('.zoom').click();
    const pan=()=>el('.art').evaluate(n=>[n.scrollLeft,n.scrollTop,n.scrollWidth,n.clientWidth]);
    const before=await pan();
    assert.ok(before[0]>0 && before[2]>2*before[3]);
    const b=await el('.art').boundingBox();
    await page.mouse.move(b.x+27,b.y+30);
    await page.mouse.down();
    await page.mouse.move(b.x+99,b.y+67,{steps:5});
    await page.mouse.up();
    assert.ok((await pan())[0]<before[0]-60);
    await page.keyboard.press('Escape');
    assert.equal((await pan())[0],0);
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
    if(offline)assert.deepEqual(requests,[url.href]);
    assert.deepEqual(errors,[]);
    console.log(offline?'Cold workshop':'Web workshop','passed speaker, presenter controls and zoom.');
    await c.close();
  }
}finally{await browser.close();rmSync(temp,{recursive:true,force:true})}
