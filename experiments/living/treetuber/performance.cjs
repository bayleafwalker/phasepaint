const assert=require('node:assert/strict')

// Called only inside check.cjs's isolated context with mediaDevices replaced.
module.exports=async function performanceChecks(p,visit,shot){
  const wait=(id,text)=>p.waitForFunction(([id,text])=>document.getElementById(id).textContent.includes(text),[id,text],{timeout:8000})
  const open=async()=>{
    await p.click('details:last-child summary')
    await p.click('#shelf')
    await wait('storage','This browser')
  }
  const pixels=()=>p.evaluate(()=>document.querySelector('canvas').toDataURL())
  const rows=()=>p.locator('#takes option').count()
  await visit('?demo=0')
  await p.click('#pause')
  await p.evaluate(()=>window.treeSignal({yaw:1}))
  assert.equal(await p.textContent('#pause'),'Resume','continuous adapters cannot break pause')
  await p.click('#live')
  await p.click('#jump')
  await p.click('#today')
  await wait('status','UTC')
  assert.deepEqual(await p.evaluate(()=>indexedDB.databases()),[])
  await p.click('#shelf')
  await wait('storage','This browser')
  await p.click('#pause')
  const remembered=await pixels()
  await p.click('#pose')
  await wait('storage','Saved #1')
  await p.check('#recover')
  await p.selectOption('#back','light')
  await p.click('#record')
  await wait('storage','Recovery #2')
  await p.uncheck('#water')
  await p.selectOption('#anchor','left')
  await p.fill('#scale','0.57')
  await p.evaluate(()=>window.treeSignal({voice:1,yaw:-1,visitor:'never-store-this'}))
  await p.waitForFunction(()=>Number(document.querySelector('#storage').textContent.match(/([0-9]+) frames/)?.[1])>=121,null,{timeout:15000})
  await visit('?demo=0')
  await open()
  assert.equal(await rows(),2)
  assert.match(await p.textContent('#takes'),/Recovery/)
  assert.equal(await p.isChecked('#recover'),false)
  await p.selectOption('#takes','1')
  await p.click('#restore')
  await wait('storage','Opened #1')
  assert.ok(remembered===await pixels(),'the saved visitor and pose survive reopening')
  await p.selectOption('#takes','2')
  await p.click('#restore')
  await wait('storage','Opened #2')
  await p.selectOption('#back','dark')
  const first=await pixels()
  assert.equal(await p.isChecked('#water'),true)
  await p.locator('#seek').press('End')
  assert.equal(await p.isChecked('#water'),false)
  assert.equal(await p.inputValue('#scale'),'0.57')
  assert.equal(await p.inputValue('#anchor'),'left')
  const last=await pixels()
  assert.ok(first!==last)
  await p.keyboard.press('h')
  assert.ok(last===await pixels())
  await shot('recovered-alpha')
  const alpha=await p.evaluate(async bytes=>{
    const bitmap=await createImageBitmap(new Blob([bytes],{type:'image/png'}))
    const ctx=new OffscreenCanvas(bitmap.width,bitmap.height).getContext('2d')
    ctx.drawImage(bitmap,0,0)
    const rgba=ctx.getImageData(0,0,bitmap.width,bitmap.height).data
    let visible=0
    for(let i=3;i<rgba.length;i+=4)if(rgba[i]){
      if(i/4%bitmap.width>bitmap.width*.57+1||Math.floor(i/4/bitmap.width)<bitmap.height*.43-1)
        throw Error('Unexpected pixels outside lower-left capture')
      visible++
    }
    return visible
  },new Uint8Array(await p.screenshot({omitBackground:true})))
  assert.ok(alpha>5000)
  console.log('Composited transparent replay pixels with nonzero alpha',alpha)
  await p.keyboard.press('h')
  await p.locator('#seek').press('Home')
  assert.ok(first===await pixels())
  await p.click('#replay')
  await p.evaluate(()=>window.treeSignal({voice:0,yaw:1}))
  await wait('status','Replay complete')
  assert.ok(last===await pixels())
  const [file]=await Promise.all([p.waitForEvent('download'),p.click('#save')])
  const text=require('node:fs').readFileSync(await file.path(),'utf8')
  assert.doesNotMatch(text,/never-store-this|audio|video/)
  const load=data=>p.setInputFiles('#load',{name:'take.json',mimeType:'application/json',buffer:Buffer.from(data)})
  await load(text.slice(0,-2))
  await wait('status','Invalid')
  assert.ok(last===await pixels())
  await load(text)
  await wait('status','Replay complete')
  assert.ok(last===await pixels())
  assert.equal(await rows(),2)
  await p.click('#keep')
  await wait('storage','Saved #3')
  await p.click('#restore')
  await wait('storage','Opened #3')
  await shot('shelf')
  await p.click('#live')
  await p.evaluate(()=>{
    const sound=new AudioContext(),tone=sound.createOscillator(),out=sound.createMediaStreamDestination()
    tone.connect(out)
    tone.start()
    window.testSound=sound
    window.track=out.stream.getAudioTracks()[0]
    navigator.mediaDevices.getUserMedia=constraints=>{
      window.constraints=constraints
      return Promise.resolve(out.stream)
    }
  })
  await p.click('#mic')
  await wait('device','Mic live')
  await p.waitForFunction(()=>document.querySelector('#voiceValue').value==='Mic 1.00')
  assert.deepEqual(await p.evaluate(()=>window.constraints),{audio:true,video:false})
  await p.evaluate(()=>window.track.dispatchEvent(new Event('ended')))
  await wait('status','Mic disconnected')
  assert.equal(await p.evaluate(()=>window.track.readyState),'ended')
  await p.evaluate(()=>{
    const out=window.testSound.createMediaStreamDestination()
    window.late=out.stream.getAudioTracks()[0]
    navigator.mediaDevices.getUserMedia=()=>new Promise(resolve=>window.grant=()=>resolve(out.stream))
  })
  await p.click('#mic')
  await p.keyboard.press('Escape')
  await p.evaluate(()=>window.grant())
  await p.waitForFunction(()=>window.late.readyState==='ended')
  await p.evaluate(()=>window.testSound.close())
  assert.equal(await p.textContent('#mic'),'Use mic')
  p.once('dialog',d=>d.accept())
  await p.click('#remove')
  await wait('storage','Deleted')
  assert.equal(await rows(),2)
  const evidence=await p.evaluate(async()=>{
    const {openHistory}=await import('./history.mjs')
    const {initial}=await import('./driver.mjs')
    const a=await openHistory(),b=await openHistory()
    const write=a.writer('Take'),frames=[initial()]
    const id=await write(frames)
    await write(frames) // repeated checkpoint
    const saved=await b.load(id)
    const add=IDBObjectStore.prototype.add
    IDBObjectStore.prototype.add=function(...args){
      const result=add.apply(this,args)
      if(this.name==='chunks')this.transaction.abort()
      return result
    }
    frames.push(initial())
    let aborted=false
    try{await write(frames)}catch{aborted=true}
    IDBObjectStore.prototype.add=add
    const retained=(await b.load(id)).length
    const other=a.writer('Take')
    const real=Date.now
    Date.now=()=>1
    const next=await other(frames)
    Date.now=real
    const newest=(await b.list())[0].id
    await b.remove(next)
    let refused=false
    try{await other(frames,true)}catch{refused=true}
    return {duplicate:saved.length,aborted,retained,ordered:newest===next,refused}
  })
  console.log('Local history interleavings',evidence)
  assert.deepEqual(evidence,{duplicate:1,aborted:true,retained:1,ordered:true,refused:true})
  p.once('dialog',d=>d.accept())
  await p.click('#reset')
  await p.waitForFunction(()=>!document.querySelector('#takes').length)
  assert.equal(await rows(),0)
  p.once('dialog',d=>d.accept())
  await p.click('#clear')
  await wait('position','No take yet')
  assert.equal(await p.isDisabled('#seek'),true)
  await visit()
  await p.evaluate(()=>Object.defineProperty(window,'indexedDB',{get(){throw Error('Storage disabled')}}))
  await p.click('details:last-child summary')
  await p.click('#shelf')
  await wait('storage','Storage disabled')
  await p.click('#record')
  await wait('position','Recording')
  await p.click('#record')
  await p.click('#replay')
  await wait('status','Replay complete')
  console.log('Recovered replay',JSON.parse(text).rows.length,'frames,',text.length,'bytes, identical wet and dry seeks')
}
