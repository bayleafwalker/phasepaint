import {checkBlends} from './check-blends.mjs'
import {mkdtempSync,openSync,closeSync,writeFileSync,rmSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {spawnSync} from 'node:child_process'
import assert from 'node:assert/strict'
import {gzipSync,crc32} from 'node:zlib'
import {openEdition} from '../request.mjs'
import {packMedia} from '../media/index.mjs'
import {painting} from '../panorama/painting.mjs'
import {openPanorama} from '../panorama/index.mjs'

const bin=process.env.PP_CHECK_DIR??'out'
const dir=mkdtempSync(join(tmpdir(),'pn-check-'))
const encoded=a=>Buffer.from('PN01'+JSON.stringify(a))
const last=(1n<<64n)-1n
const clock=[['path',96],['tint',1023],['waves',13]]
const base=['Rain "1.2e3" \u2602',24,16,30,clock,[[0xff0000,255,0,0,197,1,0]],
  [[0,0,[0,0,4,0],[[0,0,2,2,4,4]]]],[8,2,4,1],[]]
let total=0,pixels=0,invalid=0,rejected=0
const corpus=[{version:1,profile:'panorama-pr01'}]
// The direct PN01 host permits larger worlds than the web package
// admission policy. Build their records directly from the PR01 fields.
function wideRequest(bytes,req){
  const {sample,viewport:{x,y,width,height},outputWidth,outputHeight,phases}=req
  const b=Buffer.alloc(48+56*Object.keys(phases).length)
  b.write('PR01')
  b.writeUInt32LE(crc32(bytes),4)
  b.writeUInt32LE(bytes.length,8)
  b.writeBigUInt64LE(BigInt(sample),12)
  ;[x,y,width,height,outputWidth,outputHeight].forEach((v,i)=>b.writeUInt32LE(v,20+4*i))
  Object.entries(phases).forEach(([name,[n,d]],i)=>{
    b.write(name,44+56*i)
    b.writeUInt32LE(n,92+56*i)
    b.writeUInt32LE(d,96+56*i)
  })
  b.writeUInt32LE(crc32(b.subarray(0,-4)),b.length-4)
  return b
}
function run(bytes,requests='',status=0,rows){
  const media=join(dir,'fixture.pn'),queries=join(dir,'requests')
  writeFileSync(media,bytes)
  writeFileSync(queries,requests)
  const fd=openSync(queries,'r')
  try{
    if(status===2){
      assert.throws(()=>openPanorama(bytes))
      const reject=spawnSync('python3',['-B','-c',`
import sys
sys.path.insert(0,'../independent')
import request
try:
    request.decode(request.read(sys.argv[1], request.WIRE))
except ValueError:
    sys.exit(0)
sys.exit(1)
`,media])
      assert.equal(reject.status,0,reject.stderr.toString())
    }
    const child=spawnSync(bin+'/check-panorama',rows===undefined?[media]:[media,String(rows)],{stdio:[fd,'pipe','pipe'],maxBuffer:64<<20,timeout:30000})
    if(child.error)throw child.error
    assert.equal(child.status,status,child.stderr.toString()||String(child.signal))
    return child.stdout
  }finally{closeSync(fd)}
}
async function check(bytes,requests){
  const scene=openPanorama(bytes),r=await scene.createRenderer()
  const [,w,h,hz,clocks]=JSON.parse(new TextDecoder().decode(bytes.subarray(4)))
  const wide=w>3440000||h>1440000
  const wire=wide?bytes:await packMedia(gzipSync(bytes))
  const edition=wide?null:await openEdition(wire)
  corpus.push({edition:Buffer.from(wire).toString('base64')})
  let first=true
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
    const playback=r.playback(req)
    assert.equal(line(),[playback.writes,playback.edges].join(' '),'playback bound at '+sample)
    if(process.env.INJECT_PLAYBACK_BOUND==='1'&&!total)playback.writes++
    const expected=Buffer.from(r.draw(req)),actual=data.subarray(at,at+expected.length)
    if(process.argv.includes('--inject')&&!total)actual[0]^=1
    if(!expected.equals(actual)){
      const i=expected.findIndex((v,i)=>actual[i]!==v)
      throw Error('Pixel mismatch at sample '+sample+' byte '+i+' expected '+expected[i]+' got '+actual[i])
    }
    const record=wideRequest(wire,req)
    if(edition)assert.ok(record.equals(edition.save(req)))
    if(first){
      const bad=Buffer.from(record)
      bad[12]^=1
      corpus.push({request:bad.toString('hex'),reject:true})
      first=false
      rejected++
    }
    if(process.env.INJECT_PANORAMA_REPLAY==='1'&&!total)expected[0]^=1
    corpus.push({request:record.toString('hex'),hidden:[],events:[],estimate,playback,rgba:expected.toString('base64')})
    at+=expected.length
    total++
    pixels+=expected.length/4
  }
  assert.equal(at,data.length)
  r.close();scene.close();edition?.close()
}
try{
  checkBlends((wire,w,h)=>run(wire,[0,0,0,w,h,w,h,0].join(' ')).subarray(-w*h*4))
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
  // Alternate camera-only moves, same-area resizes and held path
  // changes at the same sample. Pixel centres straddle the waterline.
  await check(encoded(rich),[1,2,7,8,9,15,16,17].flatMap(h=>[
    [1,0,0,24,16,23,h],[1,1,1,21,14,23,h],[3,1,1,21,14,23,h,[[1,2]]],
    [3,1,1,21,14,23,h,[[0,1]]],[last,0,8,24,8,h,23],[5,0,8,24,8,23,h],
    [5,0,7,24,2,23,h],[5,0,6,24,2,23,h],[5,0,8,24,2,23,h]
  ]))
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
  // Edge order at the first row is a poor predictor of the last.
  // Permute the endpoints of 64 long edges, then reverse winding.
  // Vary the destination so rows can repeat or skip several crossings.
  const braid=structuredClone(base)
  braid[1]=1024
  braid[2]=512
  braid[7]=[256,2,4,1]
  const points=Array.from({length:64},(_,i)=>[8+16*((i*17)%64),i%2?255:0])
  for(const path of [points,points.slice().reverse()]){
    braid[6]=[[0,0,[0,0,9,-3],[[0,2,...path.flat()]]]]
    await check(encoded(braid),[
      [0,0,0,1024,512,513,131],[last,0,0,1024,512,277,547],
      [3,211,256,413,255,201,97],[0,0,0,1024,512,513,131]])
  }
  // Crossing order changes between vertex heights. Left and right
  // edges also start and stop together at a horizontal shelf. Repeated
  // source rows, reflected offsets and occluded stripes share no paint.
  const bow=structuredClone(base)
  bow[5].push([0x63172f,0x529cfa,-4,12,177,-1,0],[0x2d594a,0,0,0,255,-1,0])
  bow[6]=[[0,0,[0,0,3,-2,-1,1],[
    [1,2,0,0,22,7,0,7,22,0],
    [0,2,0,-1,19,-1,19,3,7,3,7,6,0,6],
    [1,2,2,0,2,7,18,3,2,7,2,0]]],
    [-1,0,[0,0],[[2,0,-16,2,40,3]]]]
  bow[8]=[[-1,0,[0,0],[[2,0,0,12,24,13]]]]
  await check(encoded(bow),[3,16,257,1440].flatMap(h=>
    [0,1,25,48,last,0].map(t=>[t,0,0,24,16,37,h])))
  // One clock can drive multiple inks. A tiny colour difference can
  // round away on one while the other changes on the same step.
  const inks=structuredClone(base)
  inks[5].push([0x808080,0x818181,0,0,255,1,1],[0x101010,0xfefefe,0,0,241,1,200])
  inks[6]=[[-1,0,[0,0],[1,1,2,2,0,0,1,2].map((ink,i)=>
    [ink,2,i*3,0,i*3+3,0,i*3+2,8])]]
  await check(encoded(inks),[0,2,3,4,255,256,257,511,last,0].map(t=>
    [t,0,0,24,16,96,64,[[0,0],[0,0],[0,1]]]))
  // Nested tints on flat rows, interrupted by a moving opaque bar.
  // Lower rows also read through the displaced reflection pass.
  const nested=structuredClone(base)
  nested[5].push([0x8010ee,0,0,0,255,-1,0],[0xffff00,0,0,0,80,-1,0])
  nested[6]=[[-1,0,[0,0],[[0,0,0,0,24,16],[2,0,1,1,23,15],[0,0,2,2,22,14]]],
    [0,0,[0,0,10,0],[[1,0,5,0,7,16]]],
    [-1,0,[0,0],[[2,0,3,3,21,13],[0,0,4,4,20,12]]]]
  nested[8]=[[-1,0,[0,0],[[2,0,4,8,20,15],[0,0,5,9,19,14]]]]
  await check(encoded(nested),[[0,0,0,24,16,24,16],[37,0,0,24,16,3440,16],
    [last,3,8,14,7,129,13],[1,0,0,24,16,1,1440]])
  // Static opaque coverings must eliminate hidden changes. Check the
  // final image against JS because native full and patch share pruning.
  const covered=structuredClone(base)
  covered[5].push([0x008080,0x444444,0,8,255,-1,0])
  covered[6]=[[0,0,[0,0,4,0],[[0,0,0,0,24,8]]],
    [-1,0,[0,0],[[1,0,-8,0,32,3],[1,0,-8,3,32,8]]]]
  const glass=structuredClone(covered)
  glass[5][1][4]=254
  const gap=structuredClone(covered)
  gap[6][1][3][0][2]=1
  const edge=structuredClone(covered)
  edge[6][1][3][1][4]=24
  const front=structuredClone(glass)
  front[5].push([0x805522,0,0,0,255,-1,0])
  front[8]=[[-1,0,[0,0],[[2,0,0,0,24,16]]]]
  async function checkRows(fixture,rows,sample=48,w=24,h=16){
    const wire=encoded(fixture),scene=openPanorama(wire),view=await scene.createRenderer()
    const samples=Array.isArray(sample)?sample:[0,sample,0]
    const output=run(wire,samples.map(i=>[i,0,0,24,16,w,h,0].join(' ')).join('\n'),0,
      process.env.PP_BAD_COVER && fixture===covered?8:rows)
    let offset=0
    const skip=()=>{offset=output.indexOf(10,offset)+1;assert.ok(offset)}
    skip();for(const _ of clock)skip()
    for(const sample of samples){
      skip();skip()
      const expected=Buffer.from(view.draw({sample:BigInt(sample),outputWidth:w,outputHeight:h}))
      assert.deepEqual(output.subarray(offset,offset+expected.length),expected)
      offset+=expected.length
    }
    assert.equal(offset,output.length)
    view.close();scene.close()
  }
  for(const [fixture,rows] of [[covered,0],[glass,16],[gap,16],[edge,8],[front,0]])
    await checkRows(fixture,rows)
  // Distinct tide samples may map to the same displacement. A single
  // broad wave band makes both a held pixel pose and its change exact.
  const tide=structuredClone(base)
  tide[4][2][1]=10000
  tide[7]=[8,2,1,16]
  tide[5][0][5]=-1
  tide[6][0][0]=-1
  tide[6][0][2]=[0,0]
  await checkRows(tide,0,1)
  await checkRows(tide,8,5000)
  // Moving gates repeatedly uncover both the mirror and direct view.
  // Include a colour clock, a translucent overlay and an odd final band.
  const gate=structuredClone(front)
  gate[8][0]=[0,0,[0,0,12,4,0,0,-12,-4],[[2,0,-3,0,27,16]]]
  gate[8].push([-1,0,[0,0],[[0,0,5,5,14,10]]])
  const turns=Array.from({length:96},(_,i)=>i)
  await checkRows(gate,undefined,turns,47,31)
  await checkRows(gate,undefined,turns.reverse(),1,17)
  // Moving coincident pairs and a third wash cross clipped, reflected
  // rows. A one-unit change to any bound must break the pair. Identical
  // source coordinates in separate translation groups must stay separate.
  const blend=structuredClone(base)
  blend[5].push([0x33ccee,0xee6677,0,8,128,-1,0],[0x1166cc,0x228833,0,0,46,2,7])
  blend[6]=[[-1,0,[0,0],[[0,0,3,1,7,9]]],
    [0,0,[-3,0,4,2],[[1,0,-1,0,23,9],[2,0,-1,0,23,9],[0,0,-1,0,23,9]]]]
  blend[8]=[[-1,0,[0,0],[[1,0,1,4,18,16]]],[0,0,[0,0,4,2],[[2,0,1,4,18,16]]]]
  await checkRows(blend,undefined,[0,25,48,57,95,0],53,29)
  for(const field of [2,3,4,5]){
    const different=structuredClone(blend)
    different[6][1][3][1][field]++
    await checkRows(different,undefined,[0,37,48,0],53,29)
  }
  // Separated moving shapes under two coincident translucent washes.
  // Exercise old/new positions, signed jumps, mirror reach, and partial
  // final damage cells. Each native update checks every flag and pixel.
  const strips=structuredClone(base)
  strips[1]=513
  strips[2]=80
  strips[7]=[40,2,3,2]
  strips[5].push([0x473217,0xccde31,0,80,113,-1,0],[0x42ae32,0xc0e2ff,0,80,255,-1,0])
  strips[6]=[[-1,0,[0,0],[[2,0,0,0,513,80]]],
    [0,0,[-9,0,7,5,0,-8],[[0,0,0,0,20,29],[0,1,486,3,513,35],
      [0,2,34,10,53,24,49,1,32,13]]]]
  strips[8]=[[-1,0,[0,0],[[1,0,0,0,513,80],[1,0,0,0,513,80]]]]
  await check(encoded(strips),[63,64,65,257,513,3440].flatMap(w=>
    [0,1,32,64,last,0].map(t=>[t,0,0,513,80,w,31])))
  strips[6].shift()
  strips[8]=[]
  await check(encoded(strips),[0,16,85,0,7,12].map(t=>[t,5,4,500,73,321,103]))
  // Old coverage must be restored after exit, including through the
  // reflection pass. Hold tide and tint to isolate translation.
  const exit=structuredClone(base)
  exit[6][0][2]=[0,0,40,0,0,-40]
  const crossing=[0,32,0,64,96,32,1,95].map(i=>
    [i,0,0,24,16,513,521,3,0,0,1,3,0,1].join(' '))
  const result=run(encoded(exit),crossing.join('\n'))
  assert.ok(result.length>513*521*4*crossing.length)
  // Fill all 40,000 projected intervals. The native checker compares
  // patches with unconditional rendering, including clipped mirror strips.
  const ceiling=structuredClone(base)
  ceiling[1]=3440;ceiling[2]=1440;ceiling[7]=[720,2,4,1]
  const shapes=ceiling[6][0][3]=Array.from({length:20000},(_,i)=>{
    const x=(i*17)%3439,y=(i*7)%719
    return [0,0,x,y,x+1,y+1]
  })
  const frame=run(encoded(ceiling),'0 0 0 3440 1440 3440 1440 0')
  assert.ok(frame.length>3440*1440*4)
  shapes.push(shapes[0])
  run(encoded(ceiling),'',2)
  // Pair the only two matching translucent rectangles across shape
  // pages 0 and 1, with inks on opposite sides of the first ink page.
  const paged=structuredClone(base)
  paged[5]=Array.from({length:65},(_,i)=>[0x202020*i%0xffffff,0x851027,0,16,130,1,i])
  paged[6][0][3]=Array.from({length:255},(_,i)=>[0,0,i+100,0,i+101,1])
  paged[6][0][3].push([63,0,1,1,14,7],[64,0,1,1,14,7])
  // Make long paths share storage with six-coordinate polygons. Each
  // polygon must reach the crossing evaluator as one unbroken vector.
  for(let i=1;i<=33;i++)paged[6].push([0,i,Array.from({length:128},(_,j)=>j%5-2),
    [[i,2,2,1,6,6,0,6]]])
  await check(encoded(paged),[0,31,last].map(t=>[t,0,0,24,16,73,49]))
  // Move a complete indexed run out of view, then back. The lower
  // crop sees it only through the mirror. Holds alter its sweep.
  const leaving=structuredClone(base)
  leaving[6]=[[0,0,[0,0,50,0],Array.from({length:64},(_,i)=>
    [0,0,i%8,1+(i>>4),i%8+1,2+(i>>4)])]]
  await check(encoded(leaving),[0,8].flatMap(y=>
    [0,48,96,47,95,last].map(t=>[t,0,y,12,8,121,81]).concat([
      [0,0,y,12,8,121,81,[[1,2]]],[48,0,y,12,8,121,81,[[0,1]]]
    ])))
  // The only visible source alternates between halves. Check vertical
  // and horizontal splits, a shape reaching across the split, and
  // coincident centres. A single visible rectangle must keep tint awake.
  for(const other of [[-90,0,-80,1],[80,0,90,1],[0,-90,1,-80],[0,80,1,90],
                       [2,1,4,4],[-100,1,3,4]]){
    const paired=structuredClone(base)
    paired[6]=[[-1,0,[0,0],Array.from({length:64},(_,i)=>
      [0,0,...(i===63?[2,1,4,4]:other)])]]
    await check(encoded(paired),[0,8].flatMap(y=>
      [0,17,last].map(t=>[t,0,y,8,8,23,21])))
  }
  // Both point limits simultaneously, including the final coordinates
  // on the last page. One extra shape then exceeds the vertex budget.
  const max=structuredClone(base)
  max[5]=Array(2048).fill(max[5][0])
  const triangle=[2047,2,101,0,110,1,115,9]
  const poly=[2047,2,...Array.from({length:128},(_,j)=>j+100)]
  max[6]=Array.from({length:2048},()=>[0,0,Array(128).fill(0),[poly]])
  max[6][0][3].push(...Array(295).fill(poly),[2047,2,...Array(96).fill(100)])
  assert.ok(run(encoded(max),'0 0 0 24 16 24 16 0').length>24*16*4)
  max[6][0][3].push(triangle)
  run(encoded(max),'',2)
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
    Buffer.concat([canonical.slice(0,4),Buffer.from([0xef,0xbb,0xbf]),canonical.slice(4)]),
    ...['24.0','24E0','2.4e1','24.000000000000000000001'].map(n=>
      Buffer.from(canonical.toString().replace(',24,',','+n+','))),
    Buffer.from(canonical.toString().replace(',24,',',024,')),
    Buffer.from(canonical.toString().replace(',24,',',240000000000000000000,'))]){
    run(bad,'',2);invalid++
  }
  const output=process.env.PP_PANORAMA_CORPUS??join(dir,'panorama.jsonl')
  writeFileSync(output,corpus.map(row=>JSON.stringify(row)+'\n').join(''),{flag:'wx'})
  const replay=spawnSync('python3',['-B','../independent/replay.py',output],{encoding:'utf8'})
  assert.equal(replay.status,0,replay.stderr)
  assert.equal(replay.stdout.trim(),total+' accepted, '+rejected+' rejected')
  console.log({total,pixels,invalid,rejected})
}finally{rmSync(dir,{recursive:true,force:true})}
