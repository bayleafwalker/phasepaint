import {test} from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs'
import {createHash} from 'node:crypto'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {execFileSync} from 'node:child_process'
import {pathToFileURL} from 'node:url'
import {scanCell,inspectCell,indexVisibility} from './visibility.mjs'
import {changedCells} from './transfer.mjs'
import {openProgram} from '../../experiments/living/lifeblood/program.mjs'
import {compileEdition} from './editions.mjs'
import {displayGrid} from '../../sdk/media/record.mjs'
import {openMedia} from '../../sdk/media/index.mjs'
import {stroke} from './mark.mjs'

const end=(1n<<64n)-1n
test('an accepted pixel can be covered while another edit changes its colour',()=>{
  const base={schedule:[],layers:[{clock:null,poses:1}],palette:[0,1,2],stackAtPhases:()=>0n}
  const final={...base,stackAtPhases:()=>3n}
  const mark={layer:0,point:[0,0],path:[[0,0]]}
  assert.deepEqual(scanCell(base,final,mark,end-4n,20).totals,{visible:0,covered:5,same:0,combined:5})
  assert.throws(()=>scanCell(base,final,mark,0n,4097),/4096/)
  assert.throws(()=>inspectCell(base,base,mark,0n),/disagrees/)
  assert.throws(()=>inspectCell(base,final,mark,-1n),/sample/)
})
test('expansion ignores unchanged ink and transparent padding',()=>{
  const input=(x,pixels)=>({scene:{layers:[{rect:[x,3,pixels.length,1],coverage:Buffer.from(pixels).toString('base64')}]}})
  const [m]=changedCells(input(2,[255,255,255]),input(0,[255,0,255,0,255]))
  assert.deepEqual(m.points,[[0,3,true],[3,3,false]])
})
const source={
  scene:{version:2,id:'passage',width:32,height:20,clocks:[{id:'step'}],events:[],layers:[
    {kind:'plate',id:'wall',rect:[0,0,32,20],color:'#16324a'},
    {kind:'plate',id:'tile',rect:[17,8,1,1],color:'#feb332'},
    {kind:'pose',id:'light',rect:[15,8,2,1],coverage:'AP8=',color:'#feb332',clock:'step',path:[[0,0],[1,0],[2,0],[3,0]]},
    {kind:'plate',id:'door',rect:[15,8,1,1],color:'#479089'}
  ]},
  drivers:[{id:'step',seconds:[1,1],offset:[0,1]}]
}
test('offline visibility boundaries agree with native draws and exported crops',
  {skip:!process.env.CHROME||!process.env.PLAYER},async()=>{
  const {chromium}=await import('playwright')
  const browser=await chromium.launch({executablePath:process.env.CHROME})
  const dir=mkdtempSync(join(tmpdir(),'visibility-'))
  const path=file=>join(dir,file)
  const payload={version:'brush/1',source,gestures:[['light',[0,0]]]}
  const reader=process.env.PP_READER??'sdk/native/out/mole'
  try{
    writeFileSync(path('journal'),JSON.stringify({payload,sha256:createHash('sha256').update(JSON.stringify(payload)).digest('hex')}))
    writeFileSync(path('revision'),JSON.stringify(source))
    execFileSync(process.execPath,['studio/reveal/transfer.mjs',path('out'),path('journal'),path('revision')])
    const page=await browser.newPage({offline:true,viewport:{width:390,height:844},hasTouch:true})
    const errors=[]
    page.on('pageerror',e=>errors.push(String(e)))
    await page.goto(pathToFileURL(path('out/visibility.html')).href)
    await page.waitForFunction(()=>!document.querySelector('#error').textContent.startsWith('Opening'),null,{timeout:4000})
    assert.equal(await page.textContent('#error'),'')
    assert.equal(await page.isVisible('#hold'),false)
    assert.match(await page.textContent('#totals'),/360 visible · 180 covered · 180 same colour · 360 changed/)
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true)
    const download=async(id,file)=>{
      const result=page.waitForEvent('download',{timeout:3000}).catch(e=>{throw Error(errors.join(' ')||id+' '+e)})
      await page.tap('#'+id)
      await (await result).saveAs(path(file))
    }
    await download('beforePack','revision.pp')
    for(const [sample,status] of [[0,'covered by door'],[36,'visible'],[72,'same colour'],[108,'visible']]){
      if(sample)await page.tap(sample===36?'#visible':'#next')
      assert.match(await page.textContent('#status'),new RegExp('Sample '+sample+' .*'+status))
      const crops=[]
      for(const [key,pack] of [['before','revision.pp'],['after','out/corrected.pp']]){
        await download(key,key+'.pr')
        const record=readFileSync(path(key+'.pr'))
        assert.equal(record.readBigUInt64LE(12),BigInt(sample))
        const pixels=execFileSync(reader,[path(pack),'--request',path(key+'.pr')])
        const index=key==='before'?0:1
        const centres=await page.locator('canvas').nth(index).evaluate(c=>{
          const ctx=c.getContext('2d')
          const values=[]
          for(let y=4;y<c.height;y+=9)for(let x=4;x<c.width;x+=9)
            values.push(...ctx.getImageData(x,y,1,1).data)
          return values
        })
        assert.deepEqual(Buffer.from(centres),pixels)
        crops.push(pixels)
      }
      assert.equal(crops[0].equals(crops[1]),status!=='visible')
      if(sample===0){
        const frames=(pack,key)=>execFileSync(reader,[path(pack),'--play',path(key+'.pr'),'720','1'],{maxBuffer:2**21})
        const a=frames('revision.pp','before'),b=frames('out/corrected.pp','after')
        const size=crops[0].length
        assert.equal(a.length,size*720)
        assert.equal(b.length,a.length)
        for(let i=0;i<720;i++){
          const lo=i*size,hi=lo+size
          assert.equal(a.subarray(lo,hi).equals(b.subarray(lo,hi)),Math.floor(i/36)%2===0,'native pose '+i)
        }
      }
    }
    await page.click('details summary')
    await page.click('#find')
    await page.waitForSelector('#results:visible',{timeout:4000})
    assert.match(await page.textContent('#pattern'),/360 visible samples in 10 intervals.*36 samples from 36/)
    assert.equal(await page.inputValue('#seek'),'36')
    await download('after','fleeting.pr')
    assert.equal(readFileSync(path('fleeting.pr')).readBigUInt64LE(12),36n)
    // Start a fresh document before the next batch of browser downloads.
    await page.reload()
    await page.click('details summary')
    await page.check('#fixed')
    await page.fill('#outputWidth','9')
    await page.click('#scan')
    assert.match(await page.textContent('#totals'),/360 visible at source · 180 visible on display · 180 missed/)
    await page.check('#lost')
    await page.click('#find')
    await page.waitForSelector('#results:visible',{timeout:4000})
    assert.match(await page.textContent('#pattern'),/180 lost samples in 5 intervals.*36 samples from 108/)
    assert.match(await page.textContent('#footprint'),/Between output pixel centres/)
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth))
    for(const [key,pack] of [['before','revision.pp'],['after','out/corrected.pp']]){
      await download(key,key+'.pr')
      const pixels=execFileSync(reader,[path(pack),'--request',path(key+'.pr')])
      const canvas=await page.locator('#display canvas').nth(key==='before'?0:1).evaluate(c=>
        [...c.getContext('2d').getImageData(0,0,c.width,c.height).data])
      assert.equal(pixels.length,9*20*4)
      assert.deepEqual(Buffer.from(canvas),pixels)
    }
    await page.fill('#width','17')
    await page.fill('#outputWidth','34')
    await page.click('#scan')
    assert.match(await page.textContent('#totals'),/180 visible on display · 0 missed by sampling · 180 outside/)
    await page.click('#visible')
    assert.match(await page.textContent('#footprint'),/2 output pixels · mark visible/)
    await page.fill('#width','33')
    await page.click('#scan')
    assert.equal(await page.isDisabled('#after'),true)
    await page.click('#full')
    assert.equal(await page.isDisabled('#after'),false)
    await page.uncheck('#fixed')
    await page.fill('#start',String(end+1n))
    assert.equal(await page.isVisible('#results'),false)
    await page.click('#scan')
    assert.match(await page.textContent('#error'),/64-bit/)
    assert.equal(await page.isDisabled('#after'),true)
    await page.fill('#start',String(end))
    await page.click('#scan')
    assert.equal(await page.getAttribute('#seek','max'),'0')
    assert.equal(await page.isDisabled('#after'),false)
    assert.deepEqual(errors,[])
  }finally{await browser.close();rmSync(dir,{recursive:true,force:true})}
})


test('batch index matches pointwise stack checks across holds, moving overlaps and the u64 tail',
  {skip:!process.env.PLAYER},async()=>{
  const wasm=readFileSync('experiments/living/lifeblood/life.wasm')
  const compile=async input=>openProgram(wasm,(await openMedia(await compileEdition(input))).bytes)
  const base=structuredClone(source)
  base.scene.layers.push({kind:'mask',id:'second',rect:[15,8,6,1],color:'#16324a',coverage:'AAAAAAD/'})
  const final=stroke(stroke(base,'light',[0,0]),'second',[1,0,2,0,3,0])
  const a=await compile(base),b=await compile(final),groups=changedCells(base,final)
  for(const [start,count,holds] of [[0n,720,{}],[31n,129,{}],[end-68n,4096,{}],[0n,512,{0:[1,3]}]]){
    const indexed=await indexVisibility(b,groups,start,count,holds)
    if(holds[0])assert.equal(indexed.poses,1)
    assert.equal(indexed.size,4)
    const seen=new Set()
    for(const pattern of indexed.patterns){
      let prior
      for(const {group,point} of pattern.cells){
        const g=groups[group]
        const ref=scanCell(a,b,{...g,point:g.points[point]},start,count,holds)
        assert.equal(pattern.visible,ref.totals.visible)
        const signature=ref.runs.map(r=>(r.status==='visible'?'1':'0').repeat(Number(r.end-r.start+1n))).join('')
        if(prior!==undefined)assert.equal(signature,prior)
        prior=signature
        const hits=[...signature.matchAll(/1+/g)].map(m=>({from:m.index,length:m[0].length,
          edge:m.index===0||m.index+m[0].length===signature.length})).sort((a,b)=>a.edge-b.edge||a.length-b.length)
        assert.deepEqual(pattern.shortest,hits[0]??null)
        assert.equal(pattern.windows,hits.length)
      }
      assert.ok(!seen.has(prior))
      seen.add(prior)
    }
  }
})

test('16,384 cells share one pose over 4,096 samples, with an interruptible scan',async()=>{
  const mask={layer:0,points:Array.from({length:16384},(_,i)=>[i%128,i>>>7]),path:[[0,0]]}
  let batches=0
  const p={layers:[{clock:null,poses:1}],schedule:[],exposureAtPhases(_,triples,out){
    batches++
    assert.equal(triples.length,4096*3)
    out.fill(2)
  }}
  const result=await indexVisibility(p,[mask],0n,4096)
  assert.equal(result.patterns.length,1)
  assert.equal(result.patterns[0].visible,4096)
  assert.equal(result.patterns[0].cells.length,16384)
  assert.equal(batches,4)
  await assert.rejects(indexVisibility(p,[mask,mask],0n,4096),/16384/)
  await assert.rejects(indexVisibility(p,[mask],0n,4096,{},()=>{throw Error('stop')}),/stop/)
  assert.equal(batches,5)
})

test('one-sample reveals across a full brush budget use Blood stack batches',{skip:!process.env.PLAYER},async()=>{
  const length=16384
  const scene={version:2,id:'curtain',width:128,height:129,clocks:[{id:'motion'}],events:[],layers:[
    {kind:'plate',id:'wall',rect:[0,0,128,129],color:'#16324a'},
    {kind:'mask',id:'ink',rect:[0,0,128,129],coverage:Buffer.alloc(128*129,255).toString('base64'),color:'#feb332'},
    {kind:'pose',id:'curtain',rect:[0,0,64,128],color:'#479089',clock:'motion',path:[[0,0],[64,0]]}
  ]}
  const wire=await compileEdition({scene,drivers:[{id:'motion',seconds:[1,72],offset:[0,1]}]})
  const program=await openProgram(readFileSync('experiments/living/lifeblood/life.wasm'),(await openMedia(wire)).bytes)
  const points=Array.from({length},(_,i)=>[i%128,i>>>7,true])
  const result=await indexVisibility(program,[{layer:1,path:[[0,0]],points}],0n,4096)
  assert.equal(result.patterns.length,2)
  assert.equal(result.unique,2)
  assert.equal(result.poses,4096)
  for(const entry of result.patterns){
    assert.equal(entry.cells.length,8192)
    assert.equal(entry.shortest.length,1)
    assert.equal(entry.shortest.edge,false)
    assert.equal(entry.visible,2048)
    for(const {point} of entry.cells)assert.equal(entry.shortest.from,point%128<64?1:2)
  }
})

test('display footprints count exactly the samples picked by a direct projection',()=>{
  const world={width:27,height:21}
  const source=Uint32Array.from({length:27*21},(_,i)=>i)
  for(const w of [1,2,7,9,13,35,3440])for(const h of [1,4,17,20,1440]){
    const viewport={x:2,y:3,width:23,height:16}
    const grid=displayGrid(world,{viewport,outputWidth:w,outputHeight:h})
    const target=new Uint32Array(w*h),counts=new Uint32Array(source.length)
    grid.project(source,target)
    for(const value of target)counts[value]++
    for(let i=0;i<source.length;i++){
      const x=i%27,y=Math.floor(i/27)
      const outside=x<2||x>=25||y<3||y>=19
      assert.equal(grid.pixels(x,y),outside?-1:counts[i])
    }
    assert.throws(()=>grid.project(source,target.subarray(1)),/Invalid/)
  }
})
