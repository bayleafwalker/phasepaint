// Fresh Linux processes. Measure through open separately from first draw.
import {spawnSync} from 'node:child_process'
import {readFileSync,writeFileSync,mkdtempSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {fileURLToPath} from 'node:url'
import {gzipSync,gunzipSync,crc32} from 'node:zlib'
import assert from 'node:assert/strict'
import {openEdition} from './request.mjs'
import {packMedia} from './media/index.mjs'

const read=name=>readFileSync(new URL(name,import.meta.url))
// getrusage can include the pre-exec parent high-water mark.
const high=()=>Number(readFileSync('/proc/self/status','utf8').match(/^VmHWM:\s+(\d+) kB/m)[1])
async function collect(){
  for(let i=0;i<3;i++){
    await new Promise(resolve=>setImmediate(resolve))
    global.gc()
  }
  return process.memoryUsage().arrayBuffers
}
async function measure(path){
  const indexed=read('../web/runtime.wasm'),life=read('../experiments/living/lifeblood/life.wasm')
  const input=readFileSync(path)
  const before=await collect(),baselineKiB=high(),start=performance.now()
  const scene=await openEdition(input,{indexed,life,limits:{maxPixels:137*55}})
  const ms=performance.now()-start,peakKiB=high()
  const retained=await collect()-before
  const r=await scene.createRenderer()
  const request={sample:617n,outputWidth:137,outputHeight:55}
  const record=scene.save(request)
  assert.equal(new DataView(record.buffer).getUint32(4,true),crc32(input))
  const pixels=r.draw(scene.restore(record))
  if(process.env.INJECT_OPEN_PIXEL==='1'&&process.argv[3].endsWith('-raw-0.json'))pixels[0]^=1
  const drawKiB=Math.max(peakKiB,high())
  assert.equal(pixels.byteLength,137*55*4)
  const result={wire:input.length,baselineKiB,peakKiB,growthKiB:peakKiB-baselineKiB,drawKiB,
    indexedLinear:scene.info.memory?.linearBytes??null,retained,ms,crc:crc32(pixels)}
  r.close()
  scene.close()
  return result
}
async function compare(dir){
  const repeats=Number(process.env.PP_REPEATS??3)
  assert.ok(Number.isInteger(repeats)&&repeats>0&&repeats<=49&&repeats%2===1)
  const {painting}=await import('./panorama/painting.mjs')
  const path=join(dir,'edition.pp')
  for(const [name,bytes] of [
    ['mole',read('../experiments/living/lifeblood/programs/north-mole.qfp.gz')],
    ['demo',read('../blood-native/packs/demo.qfp.gz')],
    ['light',read('../experiments/longform/demo.qfp.gz')],
    ['fjord',gzipSync(painting())]
  ]){
    let expected
    const raw=gunzipSync(bytes)
    const cases=[['gzip',bytes],['raw',raw]]
    if(raw.toString('ascii',0,4)==='QFP2')cases.push(['hint',bytes])
    for(const [kind,body] of cases){
      writeFileSync(path,await packMedia(body,{},{indexedHint:kind==='hint'}))
      const results=[]
      for(let i=0;i<repeats;i++){
        const result=join(dir,name+'-'+kind+'-'+i+'.json')
        const child=spawnSync(process.execPath,['--expose-gc',fileURLToPath(import.meta.url),path,result],
          {encoding:'utf8',timeout:60000,stdio:['ignore','pipe','pipe']})
        assert.equal(child.status,0,child.stderr||child.error?.message)
        const row=JSON.parse(readFileSync(result,'utf8'))
        expected??=row.crc
        assert.equal(row.crc,expected,'raw and gzip pixels differ')
        results.push(row)
      }
      const median=Object.fromEntries(Object.keys(results[0]).map(k=>{
        const values=results.map(r=>r[k]).sort((a,b)=>a-b)
        return [k,values[Math.floor(values.length/2)]]
      }))
      console.log(JSON.stringify({name,kind,repeats,...median}))
    }
  }
}
if(process.argv[2])writeFileSync(process.argv[3],JSON.stringify(await measure(process.argv[2])),{flag:'wx'})
else{
  const dir=mkdtempSync(join(tmpdir(),'pp-open-'))
  try{await compare(dir)}finally{rmSync(dir,{recursive:true,force:true})}
}
