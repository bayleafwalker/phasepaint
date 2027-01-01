import {chromium} from 'playwright';
import assert from 'node:assert/strict';
const base=new URL(process.argv[2]||'http://127.0.0.1:8792/present/');
const browser=await chromium.launch({executablePath:process.env.CHROME});
const results=[];
try{
  const c=await browser.newContext({hasTouch:true,isMobile:true,viewport:{width:375,height:812},deviceScaleFactor:2,reducedMotion:'reduce'});
  const p=await c.newPage();
  const errors=[];
  p.setDefaultTimeout(9000);
  p.on('pageerror',e=>errors.push(String(e)));
  const el=q=>p.locator(q);
  const cdp=await c.newCDPSession(p);
  const touch=async(target,axis,from,to)=>{
    await target.scrollIntoViewIfNeeded();
    const b=await target.boundingBox();
    const point=f=>({x:b.x+(axis==='x'?f:.5)*b.width,y:b.y+(axis==='y'?f:.5)*b.height,id:1});
    await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[point(from)]});
    for(let i=1;i<=8;i++)await cdp.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[point(from+(to-from)*i/8)]});
    await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
    return +await target.getAttribute('aria-valuenow');
  };
  for(const name of ['lock','post','mole','tick']){
    await p.goto(new URL('?show='+name+'&at=0',base).href);
    await el('.art svg').first().waitFor();
    await el('button.explore').tap();
    assert.equal(await el('button.explore').getAttribute('aria-pressed'),'true');
    const slider=el('[data-inspect] [role=slider]').first();
    const axis=name==='lock'?'y':'x';
    const value=await touch(slider,axis,.18,.79);
    console.error(name,'drag to 79%, value',value);
    assert.ok(Math.abs(value-(axis==='y'?21:79))<=3,'Unexpected touch value '+value);
    await el('button.explore').tap();
    await el('.zoom').tap();
    assert.equal(await el('.zoom').getAttribute('aria-pressed'),'true');
    const before=await el('.art').evaluate(e=>e.scrollLeft);
    await touch(el('.art'),'x',.6,.25);
    await p.waitForTimeout(230);
    const after=await el('.art').evaluate(e=>e.scrollLeft);
    console.error(name,'pan',before,after);
    assert(after>before+25,'Pan did not move');
    await el('.zoom').tap();
    for(const [width,height] of [[320,568],[375,812],[412,915],[568,320],[667,375],[812,375],[844,390],[932,430],[768,1024],[1024,768],[1366,768],[1920,1080]]){
      await p.setViewportSize({width,height});
      await p.evaluate(()=>scrollTo(0,0));
      for(const mode of ['page','presentation']){
        if(mode==='presentation'){
          await el('#present').tap();
          await p.waitForFunction(()=>!!document.fullscreenElement);
        }
        await p.waitForTimeout(70);
        const row=await p.evaluate(()=>{
          const box=q=>document.querySelector(q).getBoundingClientRect();
          const holder=document.querySelector('.pp');
          const top=box('.stage').top,controls=box('.controls').bottom;
          return {width:innerWidth,height:innerHeight,
            docOverflow:document.documentElement.scrollWidth-innerWidth,
            playerOverflow:holder.scrollWidth-holder.clientWidth,
            top:Math.round(top),bottom:Math.round(controls),room:holder.scrollHeight-holder.clientHeight,
            title:Math.round(box('h1').top),heading:parseFloat(getComputedStyle(document.querySelector('h1')).fontSize),
            theatre:holder.classList.contains('theatre'),native:!!document.fullscreenElement};
        });
        row.name=name;row.mode=mode;results.push(row);
        if(mode==='presentation'){
          assert(row.theatre);
          if(width===568&&name==='lock'&&process.env.PP_SHOT)await p.screenshot({path:process.env.PP_SHOT});
          await el('.expand').tap();
          await p.waitForFunction(()=>!document.querySelector('.pp').classList.contains('theatre')&&!document.fullscreenElement);
        }
      }
    }
    await p.setViewportSize({width:375,height:812});
  }
  assert.deepEqual(errors,[]);
  if(process.env.PP_LAYOUT_JSON)console.log(JSON.stringify(results,null,2));
  const failures=results.filter(r=>r.docOverflow>1||r.playerOverflow>1||(r.theatre&&(r.top < -1 || r.title < -1 || r.bottom>r.height+2||r.room>2)));
  console.error(failures.length,'layout errors in',results.length,'views.');
  for(const r of failures.slice(0,10))console.error(r.name,r.width,r.height,r.mode,r.top,r.title,r.bottom,r.room,r.docOverflow,r.playerOverflow);
  assert(!failures.length);
}finally{await browser.close()}
