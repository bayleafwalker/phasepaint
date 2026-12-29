// NVML measures the entire GPU, including the compositor and unrelated work.
const assert=require('node:assert/strict')
const {spawn}=require('node:child_process')
const {createInterface}=require('node:readline')
const {join}=require('node:path')
const {chromium}=require('playwright')
const local=require('../giga/local.cjs')
const now=()=>Number(process.hrtime.bigint())
const ms=(a,b)=>(b-a)/1e6
const round=x=>Math.round(x*1000)/1000
const order=['pmd','dmp','mdp','pdm','dpm','mpd']
const names={p:'paused',m:'moving',d:'dense'}

function windowEnergy(reads,left,right){
  const samples=reads.filter(([t,end])=>t>=left&&end<=right)
  let prior,first,last,changes=0,maxGap=0
  for(const [t,end,total] of samples){
    assert.ok([t,end,total].every(Number.isSafeInteger)&&end>=t&&total>=0,'Malformed counter')
    if(prior){
      assert.ok(t>=prior.end&&total>=prior.total,'Counter reset')
      maxGap=Math.max(maxGap,ms(prior.t,end))
      if(total>prior.total){
        changes++
        first??={t,total}
        last={t,total}
      }
    }
    prior={t,end,total}
  }
  assert.ok(changes>=10&&ms(first.t,last.t)>=2500,'Missing or frozen meter')
  assert.ok(maxGap<=100&&ms(left,first.t)<350&&ms(last.t,right)<350,
    'Meter gap ms, largest poll / leading / trailing: '+[maxGap,ms(left,first.t),ms(last.t,right)].map(round).join(' / '))
  const elapsed=ms(first.t,last.t),energy=last.total-first.total
  return {reads:samples.length,changes,maxPollGapMs:round(maxGap),startOffsetMs:round(ms(left,first.t)),
    endOffsetMs:round(ms(last.t,right)),milliseconds:round(elapsed),millijoules:energy,watts:round(energy/elapsed)}
}

function validate(state,start,end){
  const count=end.submitted-start.submitted
  for(const snapshot of [start,end]){
    assert.equal(snapshot.visible,true)
    assert.equal(snapshot.load,state==='d'?8:0,'Load interrupted')
    assert.equal(snapshot.paused,state==='p','Unexpected playback')
    assert.equal(snapshot.stride,20)
  }
  assert.ok(state==='p'?count===0:count>1,'Unexpected submission count')
  if(state==='d')assert.equal(end.draws-start.draws,count*8)
  return count
}

function stats(xs){
  const mean=xs.reduce((a,b)=>a+b)/xs.length
  const sd=Math.sqrt(xs.reduce((a,b)=>a+(b-mean)**2,0)/(xs.length-1))
  return {mean:round(mean),sd:round(sd),min:Math.min(...xs),max:Math.max(...xs)}
}
function summarize(blocks){
  assert.deepEqual(blocks.map(b=>b.order),order)
  const result={}
  for(const name of Object.values(names)){
    const windows=blocks.map(b=>b[name])
    result[name]={watts:stats(windows.map(w=>w.watts)),submissionsPerSecond:stats(windows.map(w=>w.perSecond))}
    if(name!=='paused')result[name].abovePausedWatts=stats(blocks.map(b=>round(b[name].watts-b.paused.watts)))
  }
  result.dense.aboveMovingWatts=stats(blocks.map(b=>round(b.dense.watts-b.moving.watts)))
  return result
}

async function run(){
  assert.ok(process.env.HEADED==='1'&&process.env.WAYLAND_DISPLAY==='phase-display','Use virtual-display.sh --energy')
  const browser=await chromium.launch({executablePath:process.env.CHROME,headless:false,
    args:['--enable-gpu','--use-angle=gl','--ozone-platform=wayland']})
  const meter=spawn('python3',[join(__dirname,'board.py')],{stdio:['ignore','pipe','inherit']})
  const rows=createInterface({input:meter.stdout})
  const reads=[]
  let meta
  rows.on('line',line=>{
    if(!meta)meta=JSON.parse(line)
    else reads.push(JSON.parse(line))
  })
  try{
    const page=await browser.newPage({viewport:{width:3440,height:1440}})
    await local(page,true)
    await page.goto('http://127.0.0.1:8080/experiments/giga/?still')
    await page.waitForFunction(()=>window.probe?.submitted>0,null,{timeout:15000})
    const info=await page.evaluate(()=>{
      const {gl,engine}=probe
      return {engine,renderer:gl.getParameter(gl.getExtension('WEBGL_debug_renderer_info').UNMASKED_RENDERER_WEBGL),
        size:[gl.drawingBufferWidth,gl.drawingBufferHeight]}
    })
    assert.deepEqual(info.size,[3440,1440])
    assert.equal(info.engine,'blood')
    assert.ok(meta?.device&&info.renderer.includes(meta.device),'WebGL and NVML devices must match')
    assert.ok(reads.length>1&&Math.abs(ms(reads.at(-1)[0],now()))<150,'Unaligned clock')
    await page.keyboard.press('s')
    await page.locator('#mode').selectOption('8')
    await page.evaluate(()=>document.querySelector('#status').hidden=true)
    const snapshot=()=>page.evaluate(()=>({
      submitted:probe.submitted,load:probe.load,draws:probe.draws,stride:probe.view[2],
      visible:!document.hidden&&probe.ready&&!probe.gl.isContextLost(),
      paused:document.querySelector('#playback').textContent==='Play'
    }))
    const blocks=[],retries=[]
    async function measureBlock(sequence){
      const block={order:sequence}
      for(const state of sequence){
        const button=state==='m'?'#playback':'#run'
        if(state!=='p')await page.locator(button).click()
        await page.waitForTimeout(1500)
        const start=await snapshot(),left=now()
        await page.waitForTimeout(3500)
        const right=now(),end=await snapshot()
        const submissions=validate(state,start,end)
        if(state!=='p')await page.locator(button).click()
        const duration=ms(left,right)
        assert.ok(duration>=3400&&duration<4000)
        const energy=windowEnergy(process.argv.includes('--inject')?[]:reads,left,right)
        block[names[state]]={...energy,windowMs:round(duration),submissions,perSecond:round(submissions*1000/duration)}
        console.error(sequence,names[state],energy.watts,'W',submissions,'submissions')
      }
      return block
    }
    for(const sequence of order){
      try{blocks.push(await measureBlock(sequence))}
      catch(error){
        // Retry only acquisition gaps. Preserve the full order of the block.
        if(!error.message.startsWith('Meter gap ms'))throw error
        retries.push({sequence,reason:error.message})
        console.error('Repeating whole block',sequence,error.message)
        blocks.push(await measureBlock(sequence))
      }
    }
    console.log(JSON.stringify({...meta,...info,browser:browser.version(),virtualHz:144,settleMs:1500,retries,blocks,summary:summarize(blocks)},null,2))
  }finally{
    rows.close()
    if(meter.exitCode===null)meter.kill()
    await browser.close()
  }
}
if(require.main===module)run().catch(e=>{console.error(e);process.exitCode=1})
module.exports={windowEnergy,validate,summarize}
