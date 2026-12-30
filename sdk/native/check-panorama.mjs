import {mkdtempSync,openSync,closeSync,writeFileSync,rmSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {spawnSync} from 'node:child_process'
import assert from 'node:assert/strict'
import {painting} from '../panorama/painting.mjs'
import {openPanorama} from '../panorama/index.mjs'

const dir=mkdtempSync(join(tmpdir(),'pn-check-'))
const encoded=a=>Buffer.from('PN01'+JSON.stringify(a))
const last=(1n<<64n)-1n
const clock=[['path',96],['tint',1023],['waves',13]]
const base=['Rain \u2602',24,16,30,clock,[[0xff0000,255,0,0,197,1,0]],
  [[0,0,[0,0,4,0],[[0,0,2,2,4,4]]]],[8,2,4,1],[]]
let total=0,pixels=0,invalid=0
function run(bytes,requests='',status=0){
  const media=join(dir,'fixture.pn'),queries=join(dir,'requests')
  writeFileSync(media,bytes)
  writeFileSync(queries,requests)
  const fd=openSync(queries,'r')
  try{
    const child=spawnSync('./out/check-panorama',[media],{stdio:[fd,'pipe','pipe'],maxBuffer:64<<20,timeout:30000})
    if(child.error)throw child.error
    assert.equal(child.status,status,child.stderr.toString()||String(child.signal))
    return child.stdout
  }finally{closeSync(fd)}
}
async function check(bytes,requests){
  const scene=openPanorama(bytes),r=await scene.createRenderer()
  const [,w,h,hz,clocks]=JSON.parse(new TextDecoder().decode(bytes.subarray(4)))
  const data=run(bytes,requests.map(([sample,x,y,width,height,ow,oh,phases=[]])=>
    [sample,x,y,width,height,ow,oh,phases.length,...phases.flat()].join(' ')).join('\n'))
  let at=0
  function line(){
    const end=data.indexOf(10,at)
    assert(end>=at)
    const value=data.toString('utf8',at,end)
    at=end+1
    return value
  }
  assert.equal(line(),[w,h,hz,clocks.length].join(' '))
  for(const entry of clocks)assert.equal(line(),entry.join(' '))
  for(const [sample,x,y,width,height,outputWidth,outputHeight,pairs=[]] of requests){
    const phases=Object.fromEntries(pairs.flatMap(([n,d],i)=>n||d?[[clocks[i][0],[n,d]]]:[]))
    const req={sample,viewport:{x,y,width,height},outputWidth,outputHeight,phases}
    let estimate
    try{estimate=r.estimate(req)}catch(e){
      assert.equal(line(),e.message.includes('budget')?'error 3':'error 1')
      invalid++
      continue
    }
    const {writes,edges}=estimate
    const wake=r.nextChange(req)
    assert.equal(line(),[writes,edges,wake===null?0:wake-BigInt(sample)].join(' '),'work or wake at '+sample)
    const expected=Buffer.from(r.draw(req)),actual=data.subarray(at,at+expected.length)
    if(process.argv.includes('--inject')&&!total)actual[0]^=1
    if(!expected.equals(actual)){
      const i=expected.findIndex((v,i)=>actual[i]!==v)
      throw Error('Pixel mismatch at sample '+sample+' byte '+i+' expected '+expected[i]+' got '+actual[i])
    }
    at+=expected.length
    total++
    pixels+=expected.length/4
  }
  assert.equal(at,data.length)
  r.close();scene.close()
}
try{
  const req=Array.from({length:192},(_,i)=>[i,0,12,10,2,13,3,i%2?[[0,0],[1,3],[0,1]]:[]])
  req.push([last,0,0,24,16,24,16], [1,0,0,24,16,1,1], [1,25,0,1,1,1,1],
    [1,0,0,1,1,3441,1],[1,0,0,1,1,1,1,[[1,0]]])
  await check(encoded(base),req)
  const rich=structuredClone(base)
  rich[6]=[[0,23,[-9,2,2,-3,17,0],[[0,2,0,0,9,7,9,0,0,7],[0,1,-1,0,6,9]]]]
  rich[8]=[[1,300,[0,0,3,-2],[[0,0,0,0,2,9]]]]
  await check(encoded(rich),req)
  await check(painting(),[[0,0,0,68800,28800,860,360],[919,20000,6400,13600,9120,170,114],
    [1921,42240,18360,2064,5760,86,240],[last,0,0,68800,28800,3440,1440],
    [331,23920,18360,10240,5600,256,140,[[0,1],[0,0],[1,2]]]])
  const wide=structuredClone(rich)
  wide[1]=wide[2]=4000000
  wide[7]=[2000000,2,4000000,1]
  wide[6][0][3]=[[0,0,-4000000,0,4000000,4000000],[0,2,-4000000,-4000000,4000000,4000000,4000000,0]]
  await check(encoded(wide),[[last-1n,0,0,4000000,4000000,259,129],
    [9999999999999999n,0,2000000,4000000,2000000,153,415,[[4294967294,4294967295]]]])
  // Cross all 64 edges on a single row, including a self-intersection.
  const dense=structuredClone(base)
  dense[6][0][3]=[[0,2,...Array.from({length:64},(_,i)=>[(i*17)%24,i%2?7:0]).flat()]]
  await check(encoded(dense),[[0,0,0,24,16,24,16],[47,0,0,24,16,17,29]])
  const heavy=structuredClone(base)
  heavy[6][0][3]=Array.from({length:100},()=>[0,0,0,0,24,16])
  await check(encoded(heavy),[[0,0,0,24,16,3440,1440]])
  for(const bytes of [Buffer.from('PN01[]'),Buffer.from('PN01[null]'),encoded(base).subarray(0,-1),
    Buffer.concat([encoded(base),Buffer.from('0')]),Buffer.concat([Buffer.from("PN01"),Buffer.alloc(3145725)])]){
    run(bytes,'',2);invalid++
  }
  for(const [i,value] of [[1,-1],[2,4000001],[3,241],[4,[['a',1],['a',2]]],[5,[]],
    [6,[[3,0,[0,0],[[0,0,1,1,2,2]]]]],[7,[0,1,1,1]],[8,[null]]]){
    const bad=structuredClone(base);bad[i]=value
    assert.throws(()=>openPanorama(encoded(bad)))
    run(encoded(bad),'',2);invalid++
  }
  const canonical=encoded(base)
  for(const bad of [Buffer.concat([canonical,Buffer.of(0)]),
    Buffer.concat([canonical.slice(0,6),Buffer.from([0xc0,0x80]),canonical.slice(6)]),
    Buffer.from(canonical.toString().replace(',24,',',024,')),
    Buffer.from(canonical.toString().replace(',24,',',240000000000000000000,'))]){
    run(bad,'',2);invalid++
  }
  console.log({total,pixels,invalid})
}finally{rmSync(dir,{recursive:true,force:true})}
