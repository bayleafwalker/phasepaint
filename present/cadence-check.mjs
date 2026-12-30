// Feed the real talk and article hosts a deterministic display schedule.
// Observe updates to their actual time controls, including a long suspension.
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
const base=new URL(process.argv[2]||'http://127.0.0.1:8792/present/');
const browser=await chromium.launch({executablePath:process.env.CHROME||process.env.TEST_CHROME});
try{
  const c=await browser.newContext({reducedMotion:'reduce'});
  await c.addInitScript(()=>{
    const handles=new Map();
    let next=0,display,hidden=false;
    Object.defineProperty(document,'hidden',{get:()=>hidden});
    window.requestAnimationFrame=fn=>{handles.set(++next,fn);return next};
    window.cancelAnimationFrame=id=>handles.delete(id);
    window.IntersectionObserver=class{
      constructor(fn){display=value=>fn([{isIntersecting:value}])}
      observe(){display(true)}
      disconnect(){}
    };
    window.testClock={
      emit(t){
        const tasks=[...handles.values()];handles.clear();
        for(const fn of tasks)fn(t);
        return tasks.length;
      },
      canvas(value){display(value)},
      page(value){hidden=!value;document.dispatchEvent(new Event('visibilitychange'))}
    };
  });
  const errors=[];
  for(const name of ['','figure.html']){
    const page=await c.newPage();
    await page.goto(new URL(name+'?show=post&at=0',base).href);
    await page.locator('input[type=range]').waitFor({state:'attached'});
    const readings=await page.evaluate(()=>{
      const input=document.querySelector('input[type=range]'),control=document.querySelector('.start,.track button');
      const result=[];
      const seek=t=>{input.value=t;input.dispatchEvent(new Event('input'))};
      const {emit,canvas,page}=window.testClock;
      let t=1000;
      for(const hz of [24,30,50,59.94,60,75,90,120,144,165,240]){
        seek(0);control.click();
        let draws=0,previous=0;
        for(let i=0;i<=Math.floor(2*hz);i++){
          if(emit(Math.round((t+i*1000/hz)*10)/10)!==1)throw Error('Incorrect callback count');
          const current=+input.value;
          if(current!==previous)draws++;
          previous=current;
        }
        result.push({hz,draws,ms:previous});
        t+=2200;
      }
      for(const hide of [canvas,page]){
        const before=+input.value;
        hide(false);t+=100000;
        if(emit(t)!==0||+input.value!==before)throw Error('Advanced off screen');
        hide(true);emit(t+1);
        if(Math.abs(+input.value-before)>17)throw Error('Charged hidden time');
        emit(t+501);
        if(Math.abs(+input.value-before-500)>18)throw Error('Did not seek across late callback');
        t+=600;
      }
      seek(13998);control.click();emit(t);emit(t+4);
      if(input.value!=='14000'||emit(t+6)!==0)throw Error('Missed final pose or retained a callback');
      return result;
    });
    console.log(name||'talk',readings.map(r=>r.hz+' Hz '+r.draws).join(', '));
    for(const {hz,draws,ms} of readings){
      if(Math.abs(draws-2*Math.min(60,hz))>1 || Math.abs(ms-2000)>22)
        errors.push({name:name||'talk',hz,draws,ms});
    }
    await page.close();
  }
  assert.deepEqual(errors,[]);
  const page=await c.newPage();
  await page.goto(new URL('?show=mole&at=0',base).href);
  await page.locator('[data-id=painting]').waitFor({state:'attached'});
  const moving=await page.evaluate(()=>{
    document.querySelector('.start').click();
    const water=document.querySelector('[aria-label="Drag the water separately"]');
    for(let i=0;i<=60;i++){
      window.testClock.emit(1000+1000*i/60);
      water.dispatchEvent(new KeyboardEvent('keydown',{key:i%2?'ArrowLeft':'ArrowRight',bubbles:true,cancelable:true}));
    }
    return {ms:+document.querySelector('.scrub input').value,
      water:water.getAttribute('aria-valuenow'),wind:document.querySelector('.air').getAttribute('aria-pressed')};
  });
  assert.deepEqual(moving,{ms:1000,water:'5',wind:'false'},'Moving the water continuously should leave the beam running');
  console.log('The main clock advanced a second during 61 consecutive changes of the independent clock.');
}finally{await browser.close()}
