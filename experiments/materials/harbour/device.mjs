// Run on a real Wayland desktop. Collect only this browser's presentation protocol.
import {chromium} from 'playwright';
import {mkdtempSync,readFileSync,writeFileSync,rmSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import assert from 'node:assert/strict';

const duration=Number(process.argv[2]??30)*1000;
assert(duration>=3 && duration<=300000);
const dir=mkdtempSync(join(tmpdir(),'phasepaint-display-'));
const log=join(dir,'feedback'), wrapper=join(dir,'launch');
const meter=()=>JSON.parse(execFileSync('python3',['harbour/meter.py']));
const result={browser:null,windows:[]};
let browser;
try {
  const {device}=meter();
  writeFileSync(wrapper,`#!/usr/bin/env bash
exec env WAYLAND_DEBUG=client "$CHROME" "$@" 2> >(grep --line-buffered wp_presentation > "$PP_LOG")
`,{mode:0o700});
  browser=await chromium.launch({executablePath:wrapper,headless:false,
    env:{...process.env,PP_LOG:log},args:['--ozone-platform=wayland','--use-gl=angle','--use-angle=gl']});
  result.browser=browser.version();
  const page=await browser.newPage({viewport:{width:1100,height:720}});
  const allowed=['harbour.mjs','webgl.mjs','packs/kipinakoski.harbour.gz'];
  await page.route('**/*',route=>{
    const key=route.request().url().slice('https://harbour.invalid/'.length);
    if(!key)return route.fulfill({contentType:'text/html',body:'<style>body{background:#111;margin:0}canvas{width:100%}</style><canvas></canvas>'});
    return allowed.includes(key)?route.fulfill({path:'harbour/'+key,contentType:key.endsWith('.mjs')?'text/javascript':'application/octet-stream'}):route.abort();
  });
  await page.goto('https://harbour.invalid/');
  result.renderer=await page.evaluate(async()=>{
    const {openHarbour}=await import('./harbour.mjs');
    const {createWebGLHost}=await import('./webgl.mjs');
    const room=await openHarbour('kipinakoski',{damage:true});
    let dirty=false;
    const host=createWebGLHost(document.querySelector('canvas'),{
      width:room.width,height:room.height,draw:(...args)=>room.draw(...args),
      get dirtyRects(){return dirty?room.dirtyRects:null}
    });
    const gl=host.gl;
    window.play=(mode,ms)=>new Promise((resolve,reject)=>{
      dirty=mode==='dirty';
      let frames=0,pixels=0,last=-1,start=performance.now();
      function tick(){
        const elapsed=performance.now()-start, slot=Math.floor(elapsed*24/1000);
        if(document.hidden||gl.isContextLost())return reject(Error('Lost visibility or context'));
        if(elapsed>=ms)return resolve({frames,pixels,elapsed});
        if(slot!==last && mode!=='held'){
          last=slot;
          pixels+=host.draw(450000+Math.floor(slot*1000/24),'tended').submittedPixels;
          frames++;
        }
        requestAnimationFrame(tick);
      }
      tick();
    });
    return gl.getParameter(gl.getExtension('WEBGL_debug_renderer_info').UNMASKED_RENDERER_WEBGL);
  });
  assert(result.renderer.includes(device), 'NVML device differs from WebGL renderer');
  await page.evaluate(()=>play('full',2000));
  for(const mode of ['held','full','dirty','dirty','full','held']){
    const a=meter();
    const counts=await page.evaluate(([mode,d])=>play(mode,d),[mode,mode==='held'?Math.min(duration,10000):duration]);
    const b=meter();
    assert(b.mJ>a.mJ && b.ms>a.ms);
    await page.waitForTimeout(100);
    const trace=readFileSync(log,'utf8');
    assert(trace.includes('.clock_id(1)'),'Expected CLOCK_MONOTONIC');
    const times=[],refresh=new Set(),flags=new Set();
    for(const [,args] of trace.matchAll(/wp_presentation_feedback#\d+\.presented\(([^)]+)\)/g)){
      const [hi,lo,ns,period,,,kind]=args.split(',').map(Number);
      const t=(hi*2**32+lo)*1000+ns/1e6;
      if(t>=a.ms && t<b.ms){times.push(t);refresh.add(period);flags.add(kind)}
    }
    const gaps=times.slice(1).map((t,i)=>t-times[i]).sort((a,b)=>a-b);
    if(mode!=='held')assert(times.length>2 && refresh.size===1 && gaps[0]>=0,'Missing or ambiguous presentation feedback');
    const row={mode,...counts,ms:b.ms-a.ms,joules:(b.mJ-a.mJ)/1000,watts:(b.mJ-a.mJ)/(b.ms-a.ms),
      presentations:times.length,refreshNs:[...refresh],flags:[...flags],medianMs:gaps[Math.floor(gaps.length*.5)],p95Ms:gaps[Math.floor(gaps.length*.95)],maxMs:gaps.at(-1)};
    result.windows.push(row);
    console.error(mode,row.frames,row.presentations,row.watts);
  }
  console.log(JSON.stringify(result,null,2));
} finally {
  await browser?.close();
  rmSync(dir,{recursive:true,force:true});
}
