// Host-side measurement only. No timer or hardware access in the player.
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {readdirSync,readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';

export function integrator(device){
  let prev,watts,mJ=0,intervals=0,maxSampleGapMs=0;
  return (ms,uW,mark=false)=>{
    assert(Number.isSafeInteger(uW)&&uW>0,'Invalid power reading');
    const gap=prev===undefined?0:ms-prev;
    assert(Number.isFinite(ms)&&(prev===undefined||gap>0&&gap<=500),'Invalid power sample interval');
    if(prev!==undefined){
      mJ+=gap*(watts+uW/1e6)/2;
      intervals++;
      maxSampleGapMs=Math.max(maxSampleGapMs,gap);
    }
    watts=uW/1e6;
    prev=ms;
    if(mark){
      const sample={ms,mJ,device,intervals,maxSampleGapMs};
      maxSampleGapMs=0;
      return sample;
    }
  };
}

export function verifyAmd(devices,renderer,id,device){
  // The integrated GPU can be first even when ANGLE uses the discrete card.
  const found=devices.filter(d=>d.vendorId===0x1002&&d.deviceId===id);
  assert.equal(found.length,1,'Missing or ambiguous AMD PCI device');
  assert(renderer?.includes(', '+device+' (')||renderer?.includes(', '+device+','),'Unexpected AMD renderer');
}

export function openMeter(){
  const card=process.env.PP_AMDGPU;
  if(card===undefined){
    const path=fileURLToPath(new URL('../experiments/materials/harbour/meter.py',import.meta.url));
    const read=()=>JSON.parse(execFileSync('python3',[path]));
    const {device}=read();
    return {device,read,verify:(_,renderer)=>assert(renderer?.includes(device),'Unexpected graphics device'),
      meta:{method:'NVML cumulative energy'},close(){}};
  }
  assert(/^card\d+$/.test(card),'Set PP_AMDGPU to a DRM card, e.g. card1');
  const root='/sys/class/drm/'+card+'/device/';
  const text=file=>readFileSync(file,'utf8').trim();
  assert.equal(Number(text(root+'vendor')),0x1002,'Expected AMD');
  const id=Number(text(root+'device')),revision=Number(text(root+'revision'));
  const ids=text(process.env.PP_AMDGPU_IDS||'/usr/share/libdrm/amdgpu.ids');
  const matches=ids.split('\n').map(line=>line.split(',').map(s=>s.trim()))
    .filter(([pci,rev])=>Number('0x'+pci)===id&&Number('0x'+rev)===revision);
  assert(matches.length===1&&matches[0][2],'Expected one AMD model in amdgpu.ids');
  const device=matches[0][2];
  const monitors=readdirSync(root+'hwmon').filter(dir=>/^hwmon\d+$/.test(dir)&&text(root+'hwmon/'+dir+'/name')==='amdgpu');
  assert.equal(monitors.length,1,'Missing or ambiguous amdgpu monitor');
  const sensor=root+'hwmon/'+monitors[0]+'/power1_average';
  const meta={method:'AMDGPU power1_average, trapezoidal estimate',pciId:id,revision,samplePeriodMs:100};
  const integrate=integrator(device);
  const now=()=>Number(process.hrtime.bigint())/1e6;
  const sample=mark=>{
    const a=now(),uW=Number(text(sensor)),b=now();
    return integrate((a+b)/2,uW,mark);
  };
  let timer,error;
  const close=()=>clearInterval(timer);
  return {
    device,meta,close,
    async verify(browser,renderer){
      const session=await browser.newBrowserCDPSession();
      try{
        const {gpu}=await session.send('SystemInfo.getInfo');
        verifyAmd(gpu.devices,renderer,id,device);
      }finally{await session.detach()}
    },
    read(){
      if(error)throw error;
      const reading=sample(true);
      timer??=setInterval(()=>{
        try{sample(false)}catch(e){error=e;close()}
      },meta.samplePeriodMs).unref();
      return reading;
    },
  };
}
