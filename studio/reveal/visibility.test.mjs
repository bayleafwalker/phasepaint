import {test} from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs'
import {createHash} from 'node:crypto'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {execFileSync} from 'node:child_process'
import {pathToFileURL} from 'node:url'
import {scanCell,inspectCell} from './visibility.mjs'
import {changedCells} from './transfer.mjs'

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
      const result=page.waitForEvent('download')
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
    await page.fill('#start',String(end+1n))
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
