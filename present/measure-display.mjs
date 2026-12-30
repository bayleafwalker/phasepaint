// Display the same 816 logical positions from one verified video and its
// SVG source. Then exercise the audience player at its own playback rate.
import {chromium} from 'playwright';
import {readFileSync,mkdtempSync,writeFileSync,rmSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import assert from 'node:assert/strict';
import {feedback} from './display-feedback.mjs';
import {createShow} from './show.mjs';
import {inspect} from './inspect.mjs';
import {player} from './player.mjs';
import {figure} from './figure.mjs';

const [path,report,mode]=process.argv.slice(2);
if(mode && !['--hosts','--pair'].includes(mode))throw Error('Expected --hosts or --pair');
const order=mode==='--pair'?['held','before','talk','talk','before','held']:mode?['held','talk','held','figure','held']:['held','svg','video','video','svg','held','talk','held'];
if(!path||!report)throw Error('Use node measure-display.mjs video.mp4 encode.json');
const read=file=>readFileSync(new URL(file,import.meta.url));
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const spec=read('examples/lock.json'),video=readFileSync(path),encode=JSON.parse(readFileSync(report));
assert.equal(encode.videoSha256,sha(video),'Video differs from encode report');
assert.equal(encode.source.sha256,sha(spec),'Changed artwork');
assert.equal(encode.reader.sha256,sha(read('show.mjs')),'Changed reader');
const data=JSON.parse(spec);
assert.equal(data.duration,34000);
assert.equal(encode.info.nb_frames,'816');
const meter=()=>JSON.parse(execFileSync('python3',[fileURLToPath(new URL('../experiments/materials/harbour/meter.py',import.meta.url))]));
const {device}=meter();
// The pair compares the earlier host, pinned to a specific reviewed commit.
// Only the clock policy differs. Neither authoring code nor a different scene
// is part of this comparison.
const first='bfed1b95f5907c1391ff962aed7bec35202138e7';
const old=mode!=='--pair'?'':execFileSync('git',['show',first+':present/player.mjs'],{encoding:'utf8'});
const previous=old.replace(/^import .*$/gm,'').replace('export function player(','function before(');
const cg=()=>readFileSync('/proc/self/cgroup','utf8').match(/^0::(.*)$/m)?.[1];
function cpu(){
  try{
    const root=join('/sys/fs/cgroup',cg());
    const limit=readFileSync(join(root,'cpu.max'),'utf8').trim();
    const raw=readFileSync(join(root,'cpu.stat'),'utf8').trim();
    return {limit,...Object.fromEntries(raw.split('\n').map(s=>s.split(' ')))};
  }catch{return null}
}
function pressure(a,b){
  if(!a||!b || a.limit!==b.limit)return undefined;
  return {limit:a.limit,periods:b.nr_periods-a.nr_periods,throttled:b.nr_throttled-a.nr_throttled,
    usageMs:(b.usage_usec-a.usage_usec)/1000,throttledMs:(b.throttled_usec-a.throttled_usec)/1000};
}
const dir=mkdtempSync(join(tmpdir(),'phasepaint-lock-display-'));
const trace=join(dir,'feedback'),wrapper=join(dir,'launch');
const result={sha256:{video:sha(video),spec:sha(spec),reader:encode.reader.sha256,player:sha(read('player.mjs')),figure:sha(read('figure.mjs')),inspect:sha(read('inspect.mjs'))},device,decoder:{},windows:[]};
if(old)result.sha256.before=sha(old);
let browser;
try{
  writeFileSync(wrapper,`#!/usr/bin/env bash
exec env WAYLAND_DEBUG=client "$CHROME" "$@" 2> >(grep --line-buffered wp_presentation > "$PP_LOG")
`,{mode:0o700});
  browser=await chromium.launch({executablePath:wrapper,headless:false,env:{...process.env,PP_LOG:trace},
    args:['--ozone-platform=wayland','--use-gl=angle','--use-angle=gl']});
  result.browser=browser.version();
  const page=await browser.newPage({offline:true,viewport:{width:1200,height:704},deviceScaleFactor:1});
  const cdp=await page.context().newCDPSession(page);
  cdp.on('Media.playerPropertiesChanged',({properties})=>{
    for(const {name,value} of properties){
      if(['kVideoDecoderName','kIsPlatformVideoDecoder'].includes(name))result.decoder[name]=value;
    }
  });
  await cdp.send('Media.enable');
  await page.setContent('<title>Phasepaint · Canal lock playback measurement</title><style>body{margin:0;color:#ddd;background:#0a1422}main{width:1200px;height:600px}</style><main></main><video width="1200" height="600" muted playsinline hidden></video><article hidden></article>');
  await page.addScriptTag({content:[createShow,inspect,player,figure,previous].join('\n')});
  result.renderer=await page.evaluate(async({data,mp4})=>{
    const canvas=document.createElement('canvas'),gl=canvas.getContext('webgl');
    const renderer=gl.getParameter(gl.getExtension('WEBGL_debug_renderer_info').UNMASKED_RENDERER_WEBGL);
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    const main=document.querySelector('main'),movie=document.querySelector('video'),host=document.querySelector('article');
    const scene=createShow(data).mount(main);
    movie.src=URL.createObjectURL(new Blob([Uint8Array.from(atob(mp4),c=>c.charCodeAt(0))],{type:'video/mp4'}));
    await new Promise((resolve,reject)=>{movie.onloadeddata=resolve;movie.onerror=()=>reject(Error('H.264 unavailable'))});
    if(movie.videoWidth!==1200 || movie.videoHeight!==600 || movie.duration!==34)throw Error('Unexpected MP4');
    let talk,frames,last,samples,hidden,release,observer;
    document.addEventListener('visibilitychange',()=>{if(document.hidden)hidden=true});
    window.prepare=async mode=>{
      frames=0;last=-1;samples=new Set();hidden=false;
      movie.pause();
      main.hidden=!['held','svg'].includes(mode);
      movie.hidden=mode!=='video';
      host.hidden=!['talk','before','figure'].includes(mode);
      observer?.disconnect();
      release?.();release=null;
      talk?.destroy();talk=null;
      if(mode==='talk'||mode==='before')talk=(mode==='talk'?player:before)(host,data,{play:false,breeze:true,change:s=>{
        if(s.ms!==last){frames++;last=s.ms;samples.add(Math.floor(s.ms*24/1000))}
      }});
      if(mode==='figure'){
        release=figure(host,data,{play:false});
        const input=host.querySelector('input');
        observer=new MutationObserver(()=>{
          const ms=+input.value;
          if(ms!==last){frames++;last=ms;samples.add(Math.floor(ms*24/1000))}
        });
        observer.observe(input,{attributes:true,attributeFilter:['aria-valuetext']});
      }
      if(mode==='video'&&movie.currentTime>0){
        const ready=new Promise(resolve=>{movie.onseeked=resolve});
        movie.currentTime=0;await ready;
      }
      scene.seek(0);
      await document.fonts.ready;
    };
    window.run=async(mode,duration)=>{
      const start=performance.now();
      let dropped;
      if(mode==='held')await new Promise(r=>setTimeout(r,duration));
      else if(mode==='video'){
        const before=movie.getVideoPlaybackQuality();
        const ready=new Promise((resolve,reject)=>{
          movie.onended=resolve;movie.onerror=()=>reject(Error('Video interrupted'));
        });
        let handle;
        const mark=(_,s)=>{
          samples.add(Math.round(s.mediaTime*24));frames++;
          handle=movie.requestVideoFrameCallback(mark);
        };
        handle=movie.requestVideoFrameCallback(mark);
        await movie.play();await ready;
        movie.cancelVideoFrameCallback(handle);
        dropped=movie.getVideoPlaybackQuality().droppedVideoFrames-before.droppedVideoFrames;
      }else{
        if(talk)talk.toggle();
        if(mode==='figure')host.querySelector('button').click();
        await new Promise((resolve,reject)=>{
          const tick=t=>{
            const elapsed=Math.max(0,t-start);
            if(document.hidden)return reject(Error('Window hidden'));
            if(elapsed>duration+3000)return reject(Error('Playback timed out'));
            if(mode==='figure'){
              if(host.querySelector('input').value===String(duration))return resolve();
            }else if(talk){
              if(!talk.state().playing)return resolve();
            }else{
              if(elapsed>=duration)return resolve();
              const slot=Math.floor(elapsed*24/1000);
              if(slot!==last){last=slot;scene.seek(slot*1000/24);samples.add(slot);frames++}
            }
            requestAnimationFrame(tick);
          };
          tick(start);
        });
      }
      if(document.hidden||hidden)throw Error('Lost visibility');
      return {elapsed:performance.now()-start,frames,slots:[...samples].filter(n=>n<816).length,dropped};
    };
    return renderer;
  },{data,mp4:video.toString('base64')});
  assert(result.renderer.includes(device),'Unexpected graphics device');
  const run=(mode,d)=>page.evaluate(([m,ms])=>window.run(m,ms),[mode,d]);
  const prepare=async mode=>{
    await page.evaluate(m=>window.prepare(m),mode);
    await page.waitForTimeout(500);
  };
  await prepare('svg');await run('svg',1500);
  for(const mode of order){
    await prepare(mode);
    const a=meter(),baseline=cpu();
    const counts=await run(mode,mode==='held'?10000:34000);
    const groupCpu=pressure(baseline,cpu()),b=meter();
    await page.waitForTimeout(100);
    const row={mode,...counts,groupCpu,...feedback(readFileSync(trace,'utf8'),a,b,mode!=='held')};
    if(mode!=='held')assert(row.slots>0 && counts.elapsed>=33000,'Incomplete playback');
    result.windows.push(row);
    console.error(mode,row.slots,row.presentations,row.watts.toFixed(2),row.p95Ms,groupCpu?.throttled);
  }
  console.log(JSON.stringify(result,null,2));
}finally{
  await browser?.close();
  rmSync(dir,{recursive:true,force:true});
}
