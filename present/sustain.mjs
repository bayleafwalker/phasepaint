// Run in present/ after node pack.mjs. Only --display launches a visible
// browser, reads the board meter and checks actual presentation feedback.
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import {cpu,pressure,feedback} from './display-feedback.mjs';
import {readFileSync,mkdtempSync,writeFileSync,rmSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {createHash} from 'node:crypto';
const display=process.argv.includes('--display');
const [, ,input='out/lock.html',repeat='18']=process.argv.filter(arg=>arg!=='--display');
const file=resolve(input);
const digest=bytes=>createHash('sha256').update(bytes).digest('hex');
const hash=digest(readFileSync(file));
assert.equal(hash,digest(readFileSync('out/lock.html')),'Supplied talk differs from the built talk');
const url=pathToFileURL(file).href;
const count=Number(repeat);
assert(Number.isInteger(count)&&count>0&&count<=60);
const meter=()=>JSON.parse(execFileSync('python3',['../experiments/materials/harbour/meter.py']));
const work=mkdtempSync(join(tmpdir(),'phasepaint-replay-')), trace=join(work,'feedback');
const wrapper=join(work,'launch');
const device=display?meter().device:undefined;
let browser,result;
const errors=[],requests=[];
try{
  if(display)writeFileSync(wrapper,`#!/usr/bin/env bash
exec env WAYLAND_DEBUG=client "$CHROME" "$@" 2> >(grep --line-buffered wp_presentation > "$PP_LOG")
`,{mode:0o700});
  browser=await chromium.launch(display?{executablePath:wrapper,headless:false,
    env:{...process.env,PP_LOG:trace},args:['--ozone-platform=wayland','--use-gl=angle','--use-angle=gl']}:{executablePath:process.env.CHROME||process.env.TEST_CHROME});
  const page=await browser.newPage({offline:true,reducedMotion:'reduce',viewport:{width:1250,height:770},deviceScaleFactor:1});
  page.on('pageerror',e=>errors.push(String(e)));
  page.on('console',m=>{if(m.type()==='error')errors.push(m.text())});
  page.on('request',r=>requests.push(r.url()));
  const cdp=await page.context().newCDPSession(page);
  // Keep the content window inert. A stray click or presentation key would
  // otherwise change time during a measurement. Window close remains available.
  const sheet=join(work,'monitor.html'),outer=pathToFileURL(sheet).href;
  writeFileSync(sheet,`<!doctype html><meta charset="utf-8"><title>Phasepaint playback test</title>
  <body style="margin:0;color:white;background:#0a1422;font:15px/36px system-ui;text-align:center">
  Offline playback measurement · ${count} passes · controls paused for measurement · close window to stop
  <iframe inert tabindex="-1" style="border:0;display:block;pointer-events:none" width="1250" height="734" src="${url}"></iframe></body>`);
  await page.goto(outer);
  const target=page.frames().find(f=>f.url()===url);
  assert(target,'Expected local talk frame');
  await target.locator('.art svg').first().waitFor({timeout:8000});
  const info=await target.evaluate(async display=>{
    await document.fonts.ready;
    const gl=display&&document.createElement('canvas').getContext('webgl');
    const renderer=gl&&gl.getParameter(gl.getExtension('WEBGL_debug_renderer_info').UNMASKED_RENDERER_WEBGL);
    if(gl)gl.getExtension('WEBGL_lose_context')?.loseContext();
    const svg=document.querySelector('.art svg'),play=document.querySelector('.start');
    const range=document.querySelector('.scrub input'),wind=document.querySelector('.air');
    const {width,height}=svg.getBoundingClientRect();
    range.value=0;
    range.dispatchEvent(new Event('input',{bubbles:true}));
    if(play.title!=='Play (Space)' || range.value!=='0')throw Error('Failed to return to the start');
    let hidden=document.hidden,active=false;
    const setAir=on=>{if((wind.getAttribute('aria-pressed')==='true')!==on)wind.click()};
    document.addEventListener('visibilitychange',()=>{if(document.hidden)hidden=true});
    window.replay=async start=>{
      if(hidden || document.hidden || active)throw Error('Invisible or busy');
      if(!['0','34000'].includes(range.value))throw Error('Invalid start '+range.value+' '+play.title);
      active=true;
      if(start)setAir(true);
      const positions=new Set(),cues=new Set();
      let previous=-1,updates=0;
      const elapsed=await new Promise((ok,fail)=>{
        const timeout=setTimeout(()=>{observe.disconnect();fail(Error('Timeout during replay'))},40000);
        const t=performance.now();
        const observe=new MutationObserver(()=>{
          const ms=+range.value;
          if(ms===previous&&ms!==34000)return;
          if(ms<previous){clearTimeout(timeout);observe.disconnect();fail(Error('Clock went backwards'));return}
          updates++;previous=ms;cues.add(document.querySelector('h1').textContent);
          if(ms<34000)positions.add(Math.floor(ms*24/1000));
          if(ms===34000 && play.title==='Replay (Space)'){
            clearTimeout(timeout);observe.disconnect();ok(performance.now()-t);
          }
        });
        observe.observe(range,{attributes:true,attributeFilter:['aria-valuetext']});
        play.click();
      });
      if(hidden||wind.getAttribute('aria-pressed')!=='true')throw Error('Incomplete timeline');
      active=false;
      return {elapsed,updates,slots:positions.size,cues:cues.size,
        elements:document.querySelectorAll('*').length,end:range.value};
    };
    window.still=()=>{setAir(false);if(hidden)throw Error('Page hidden')};
    return {renderer,width,height,svgElements:svg.querySelectorAll('*').length,duration:+range.max};
  },display);
  assert.equal(info.duration,34000);if(display)assert(info.renderer.includes(device));
  assert.equal(info.width,1200);assert.equal(info.height,600);
  const stats=async()=>{
    const dom=await cdp.send('Memory.getDOMCounters');
    const {usedSize}=await cdp.send('Runtime.getHeapUsage');
    return {...dom,usedSize};
  };
  result={display,count,complete:false,sha256:hash,device,browser:browser.version(),...info,windows:[]};
  const bounds=()=>({counter:display?meter():null,cpu:cpu()});
  const finish=async(mode,a,b,state)=>{
    const row={mode,...state,...display&&feedback(readFileSync(trace,'utf8'),a.counter,b.counter,mode==='replay'),
      group:pressure(a.cpu,b.cpu),memory:await stats()};
    if(mode==='replay'){
      assert.equal(state.cues,6);assert.equal(state.end,'34000');assert(state.elapsed>=33800 && state.elapsed<40000);
      assert(state.slots>0&&state.slots<=816);if(display)assert(row.presentations>0);
      if(state.index>1)assert.equal(state.elements,result.windows.find(w=>w.index===1).elements);
    }
    assert.deepEqual(errors,[]);assert.deepEqual(requests,[outer,url]);
    result.windows.push(row);
    console.error(JSON.stringify(row));
  };
  const hold=async()=>{
    await target.evaluate(()=>window.still());await page.waitForTimeout(1000);
    const a=bounds();await page.waitForTimeout(10000);await finish('held',a,bounds(),{});
  };
  if(display)await hold();
  let a=bounds();
  for(let i=1;i<=count;i++){
    const state=await target.evaluate(first=>window.replay(first),i===1);
    const b=bounds();
    await finish('replay',a,b,{index:i,...state});
    a=b;
  }
  if(display)await hold();
  result.networkRequests=requests.filter(u=>u!==url&&u!==outer).length;
  result.complete=true;
}finally{
  if(result)console.log(JSON.stringify({...result,errors},null,2));
  await browser?.close();rmSync(work,{recursive:true,force:true});
}
