// Fresh Linux processes. Measure through open separately from first draw.
import {spawnSync} from 'node:child_process'
import {readFileSync,writeFileSync,mkdtempSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join,resolve} from 'node:path'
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
  if(process.argv[4]){
    writeFileSync(process.argv[4],record)
    writeFileSync(process.argv[4]+'.rgba',pixels)
  }
  r.close()
  scene.close()
  return result
}
// node sdk/bench-open.mjs --native after sdk/native/build.sh.
// PP_NATIVE_DIR can select a different build containing libphasepaint.so.
function buildNative(dir){
  const lib=resolve(process.env.PP_NATIVE_DIR??fileURLToPath(new URL('./native/out',import.meta.url)))
  const exe=join(dir,'bench-open')
  const cc=spawnSync(process.env.CC??'clang',['-std=c11','-O2','-Wall','-Wextra','-Werror',
    fileURLToPath(new URL('./native/bench-open.c',import.meta.url)),
    '-L'+lib,'-Wl,-rpath,'+lib,'-l:libphasepaint.so','-o',exe],{encoding:'utf8'})
  assert.equal(cc.status,0,cc.stderr||cc.error?.message)
  return exe
}
async function compare(dir){
  const native=process.argv[2]==='--native'?buildNative(dir):null
  const record=join(dir,'request')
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
      const results=[],nativeResults=[]
      for(let i=0;i<repeats;i++){
        const result=join(dir,name+'-'+kind+'-'+i+'.json')
        const child=spawnSync(process.execPath,['--expose-gc',fileURLToPath(import.meta.url),path,result,...(native?[record]:[])],
          {encoding:'utf8',timeout:60000,stdio:['ignore','pipe','pipe']})
        assert.equal(child.status,0,child.stderr||child.error?.message)
        const row=JSON.parse(readFileSync(result,'utf8'))
        if(native){
          const c=spawnSync(native,[path,record],{timeout:60000})
          assert.equal(c.status,0,c.stderr?.toString()||c.error?.message)
          assert.ok(c.stdout.equals(readFileSync(record+'.rgba')),name+' '+kind+' native and Wasm pixels differ')
          nativeResults.push({...JSON.parse(c.stderr),wire:row.wire,crc:crc32(c.stdout)})
        }
        expected??=row.crc
        assert.equal(row.crc,expected,'raw and gzip pixels differ')
        results.push(row)
      }
      const median=rows=>Object.fromEntries(Object.keys(rows[0]).map(k=>{
        const values=rows.map(r=>r[k]).sort((a,b)=>a-b)
        return [k,values[Math.floor(values.length/2)]]
      }))
      console.log(JSON.stringify({name,kind,repeats,...median(results),...(native?{native:median(nativeResults)}:{})}))
    }
  }
}
if(process.argv[2]&&process.argv[2]!=='--native')writeFileSync(process.argv[3],JSON.stringify(await measure(process.argv[2])),{flag:'wx'})
else{
  const dir=mkdtempSync(join(tmpdir(),'pp-open-'))
  try{await compare(dir)}finally{rmSync(dir,{recursive:true,force:true})}
}
