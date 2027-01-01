import test from 'node:test'
import assert from 'node:assert/strict'
import {render} from '../../../experiments/living/render.mjs'
import {decodeCoverage,maskCoverage} from '../../../experiments/living/masks.mjs'
import {edit} from '../composition.mjs'
import {lift,poseLayers} from './lift.mjs'

const encode=bytes=>Buffer.from(bytes).toString('base64')
const line={id:'lantern',clock:'wind',width:4,height:1,rect:[1,0,2,1],
  rgb:Buffer.from([0,0,0,81,91,99,81,91,99,0,0,0]),path:[[0,0],[1,0]]}

test('a moving two-ink cutout exposes the edges and its moving hole, never the permanent overlap',()=>{
  const width=10,height=9,rect=[2,2,6,5]
  const rows=['RBBRRR','RRRBRR','R.RBBR','RRRBRR','RBRRRR']
  const colors={R:'#e67121',B:'#317ab4'}
  const path=[[0,0],[1,0],[1,1],[0,1],[0,1],[0,0],[-1,0]]
  const bits=predicate=>encode(Array.from(rows.join(''),key=>predicate(key)?255:0))
  const scene={version:2,id:'quay',width,height,clocks:[{id:'wind'}],events:[],layers:[
    {kind:'plate',id:'sky',color:'#102438',rect:[0,0,width,height]},
    ...Object.entries(colors).map(([key,color])=>({kind:'mask',id:'mark-'+key.toLowerCase(),color,
      rect,coverage:bits(c=>c===key)}))
  ]}
  const original=Buffer.from(render(scene,{wind:[0,1]}))
  const rgb=original.filter((_,i)=>i%4!==3)
  const options={id:'sail',clock:'wind',width,height,rect,path,rgb,
    coverage:bits(c=>c!=='.'),baseLayers:scene.layers.length}

  // Independent oracle. Place the original letter tiles at every hold and
  // inspect what's missing from each position of the initial footprint.
  const frames=path.map(([dx,dy])=>{
    const tiles=new Map()
    rows.forEach((row,y)=>Array.from(row).forEach((letter,x)=>{
      if(letter!=='.') tiles.set((y+2+dy)*width+x+2+dx,Buffer.from(colors[letter].slice(1),'hex'))
    }))
    return tiles
  })
  const exposed=[...frames[0].keys()].filter(p=>frames.some(frame=>!frame.has(p)))
  const expected=Buffer.alloc(width*height)
  for(const p of exposed) expected[p]=255
  const request=lift(options)
  assert.deepEqual(request.coverage,expected)
  assert.equal(request.coverage[4*width+3],0) // original hole
  assert.equal(request.coverage[4*width+4],255) // exposed by that hole moving right
  assert.equal(request.coverage[3*width+5],0) // always hidden
  assert.deepEqual(request.report,{selectedPixels:29,exposedPixels:exposed.length,poses:7,work:29*4,
    foregroundLayers:['sail','sail-fg-317ab4'],backingLayers:null,operationCount:null,
    operationBytes:null,maskBytes:null,renderBytes:null})
  assert.ok(!Object.hasOwn(request,'operations'))
  const replacement=Buffer.alloc(rgb.length)
  for(let p=0;p<width*height;p++)
    replacement.writeUIntBE(expected[p]?(p%2?0x052122:0x203344):0x800000+p,p*3,3)
  const unchanged=exposed[0]
  rgb.copy(replacement,unchanged*3,unchanged*3,unchanged*3+3)
  const result=lift({...options,replacement})
  const malicious=Buffer.from(replacement)
  for(let p=0;p<width*height;p++) if(!expected[p]) malicious.fill(255,p*3,p*3+3)
  assert.deepEqual(lift({...options,replacement:malicious}),result)
  const {coverage,operations,report}=result
  assert.deepEqual(coverage,expected)
  assert.ok(operations.every(o=>o.op==='addLayer'))
  const layers=operations.map(o=>o.layer)
  assert.deepEqual(layers.map(l=>l.kind),['mask','mask','pose','pose'])
  assert.deepEqual(layers.slice(2),poseLayers(options))
  assert.deepEqual(report.foregroundLayers,request.report.foregroundLayers)
  assert.deepEqual(report.backingLayers,layers.slice(0,2).map(l=>l.id))
  assert.equal(report.operationCount,4)
  assert.equal(report.operationBytes,Buffer.byteLength(JSON.stringify(operations)))
  assert.equal(report.maskBytes,layers.reduce((n,l)=>n+decodeCoverage(l.coverage,l.rect[2],l.rect[3]).length,0))
  assert.equal(report.renderBytes,7*width*height)
  const written=Buffer.alloc(width*height)
  for(const layer of layers.slice(0,2)) {
    const mask=maskCoverage(scene,layer)
    for(let i=0;i<mask.length;i++) if(mask[i]) {
      assert.equal(written[i],0)
      written[i]=255
    }
  }
  const changed=Buffer.from(expected)
  changed[unchanged]=0
  assert.deepEqual(written,changed)
  const moved=edit(scene,operations,[],{mode:'structure'})
  frames.forEach((tiles,i)=>{
    const actual=Buffer.from(render(moved,{wind:[i,frames.length]}))
    if(!i) assert.deepEqual(actual,original)
    for(let p=0;p<width*height;p++) {
      const color=tiles.get(p)??(expected[p]?replacement:rgb).subarray(p*3,p*3+3)
      assert.deepEqual([...actual.subarray(p*4,p*4+4)],[...color,255],'hold '+i+' pixel '+p)
    }
  })
})

test('rectangles omit redundant pose coverage, unchanged backing costs no layer, returned paths own their values',()=>{
  const {coverage,operations,report}=lift({...line,replacement:line.rgb})
  assert.deepEqual([...coverage],[0,255,0,0])
  assert.deepEqual(operations,[{op:'addLayer',layer:{id:'lantern',kind:'pose',rect:line.rect,
    color:'#515b63',path:line.path,clock:'wind'}}])
  assert.deepEqual(report.backingLayers,[])
  assert.equal(report.maskBytes,0)
  operations[0].layer.path[1][0]=42
  assert.equal(line.path[1][0],1)
  assert.equal(lift({...line,replacement:Buffer.alloc(12)}).report.operationCount,2)
})

test('the shared pose cutter accepts another anchor and resolves long author names colliding with an ink suffix',()=>{
  const id='a'.repeat(37)+'-fg-ffffff'
  const rgb=Buffer.from([1,1,1,0,0,0,255,255,255,1,1,1])
  const options={...line,id,rgb,path:[[1,0],[-1,0],[0,0]]}
  const layers=poseLayers(options)
  assert.deepEqual(layers.map(l=>l.id),[id,id+'x'])
  assert.deepEqual(layers.map(l=>l.rect),[[1,0,1,1],[2,0,1,1]])
  assert.deepEqual(layers.map(l=>l.path),[options.path,options.path])
  layers[0].path[0][0]=100
  assert.equal(layers[1].path[0][0],1)
  assert.throws(()=>lift(options),/start at/)
  assert.throws(()=>poseLayers({...line,replacement:rgb}),/options/)
})

test('all 384 holds can overlap a selected pixel without wrapping the visit count',()=>{
  const request=lift({...line,width:800,rect:[0,0,400,1],rgb:Buffer.alloc(2400),
    path:Array.from({length:384},(_,i)=>[i,0])})
  assert.equal(request.report.exposedPixels,383)
  assert.deepEqual(request.coverage,Buffer.concat([Buffer.alloc(383,255),Buffer.alloc(417)]))
})

test('reject still paths and invisible edits, while a visible change from the backing is sufficient',()=>{
  const rgb=Buffer.alloc(12)
  assert.throws(()=>lift({...line,path:[[0,0],[0,0]]}),/moving/)
  assert.throws(()=>lift({...line,rgb,replacement:rgb}),/no visible/)
  const offTarget=Buffer.from(rgb)
  offTarget[0]=255
  assert.throws(()=>lift({...line,rgb,replacement:offTarget}),/no visible/)
  offTarget[3]=255
  assert.equal(lift({...line,rgb,replacement:offTarget}).report.operationCount,2)
})

test('validate slugs, exact RGB, sparse paths, full translated bounds, canonical nonempty masks and option keys',()=>{
  for(const invalid of [{id:'Bad'},{clock:'bad/slug'},{rgb:[1,2,3]},{replacement:null},{replacement:Buffer.alloc(11)},
    {rect:[0,0,0,1]},{rect:[3,0,2,1]},{rect:[1,0,2]},{width:0},{height:-1},{width:4097,height:1},
    {path:null},{path:[]},{path:[[0,0]]},{path:new Array(2)},{path:[[0,0],[1.5,0]]},
    {path:[[0,0],[-2,0]]},{path:[[0,0],[1,0],[0,1]]},{path:Array(385).fill([0,0])},
    {path:[[0,0],[2,0]],coverage:encode([255,0])},{coverage:''},{coverage:'AAA'},{coverage:encode([255])},
    {coverage:encode([0,0])},{coverage:encode([1,0])},{coverage:encode([255,0])+'\n'},
    {baseLayers:0},{baseLayers:64},{baseLayers:2.5},{paint:'outside'}])
    assert.throws(()=>lift({...line,...invalid}))
})

test('bounded canvas, selected work, reference-render area, foreground and backing ink counts',()=>{
  assert.throws(()=>lift({...line,width:513,height:512}),/262144/)
  const large={...line,width:512,height:512,rgb:Buffer.alloc(512*512*3)}
  assert.throws(()=>lift({...large,rect:[0,0,410,512],path:Array.from({length:80},(_,i)=>[i,0])}),/visits/)
  assert.throws(()=>lift({...large,baseLayers:61}),/budget/)
  const many={...line,width:128,rect:[0,0,64,1],rgb:Buffer.alloc(128*3),path:[[0,0],[64,0]]}
  const varying=Buffer.from(Array.from({length:128*3},(_,i)=>1+i%254))
  assert.throws(()=>lift({...many,rgb:varying}),/budget/)
  assert.throws(()=>lift({...many,replacement:varying}),/budget/)
  assert.throws(()=>lift({...line,baseLayers:63,replacement:Buffer.alloc(12)}),/budget/)
})
