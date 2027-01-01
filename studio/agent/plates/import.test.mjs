import test from 'node:test'
import assert from 'node:assert/strict'
import {crc32,deflateSync} from 'node:zlib'
import sharp from 'sharp'
import {render,MAX_MASK_BYTES} from '../../../experiments/living/render.mjs'
import {validate} from '../../../experiments/living/validate.mjs'
import {importPlate,readPlate} from './import.mjs'

const options={id:'breakwater',clocks:['signal','tide']}
const phases={signal:[0,1],tide:[7,8]}
const base64=bytes=>bytes.toString('base64')
const noError={changedPixels:0,meanAbsolute:0,maxAbsolute:0}

// Generate even the malformed files locally. Correct chunk checksums let
// each fixture reach the check for the specific failure being exercised.
function chunk(name,data=Buffer.alloc(0)) {
  const bytes=Buffer.alloc(12+data.length)
  bytes.writeUInt32BE(data.length)
  bytes.write(name,4)
  data.copy(bytes,8)
  bytes.writeUInt32BE(crc32(bytes.subarray(4,-4)),bytes.length-4)
  return bytes
}

function png(width,height,{type=2,depth=8,extra=[],data=deflateSync(Buffer.alloc(4))}={}) {
  const header=Buffer.alloc(13)
  header.writeUInt32BE(width)
  header.writeUInt32BE(height,4)
  header[8]=depth
  header[9]=type
  return Buffer.concat([Buffer.from('89504e470d0a1a0a','hex'),chunk('IHDR',header),...extra,
    chunk('IDAT',data),chunk('IEND')])
}

function encode(bytes,width,height,channels=3,progressive=false) {
  return sharp(bytes,{raw:{width,height,channels}}).png({progressive,adaptiveFiltering:true}).toBuffer()
}

test('one editable layer per ink, full opaque undercoat, cropped binary coverage and exact reference pixels',async()=>{
  const ink={'-':[13,14,15],x:[234,171,2],o:[101,1,1]}
  const rows=['x------','-xx-oo-','-x--oo-','-------']
  const pixels=Array.from(rows.join(''),key=>ink[key])
  const rgb=Buffer.from(pixels.flat())
  const rgba=Buffer.from(pixels.flatMap(color=>[...color,255]))
  const bytes=await encode(rgb,7,4)
  const {source,report}=await importPlate({...options,png:base64(bytes)})
  assert.equal(validate(source).version,2)
  assert.deepEqual(source.clocks,[{id:'signal'},{id:'tide'}])
  assert.deepEqual(source.layers,[
    {kind:'plate',id:'plate-0d0e0f',color:'#0d0e0f',rect:[0,0,7,4]},
    {kind:'plate',id:'plate-650101',color:'#650101',rect:[4,1,2,2]},
    {kind:'mask',id:'plate-eaab02',color:'#eaab02',rect:[0,0,3,3],
      coverage:base64(Buffer.from([255,0,0,0,255,255,0,255,0]))}
  ])
  assert.deepEqual(report,{
    originalSize:[7,4],size:[7,4],originalColors:3,resizedColors:3,colors:3,
    resized:false,quantized:false,processed:false,error:noError,
    inputBytes:bytes.length,pixels:28,maskBytes:9,renderBytes:84,
    layers:['plate-0d0e0f','plate-650101','plate-eaab02']
  })
  assert.deepEqual(Buffer.from(render(source,phases)),rgba)
  const opaque=await encode(rgba,7,4,4,true)
  assert.deepEqual((await importPlate({...options,png:base64(opaque),size:[99,99],colors:3})).source,source)
  Object.assign(source.layers[2],{kind:'pose',path:[[0,0],[1,0]],clock:'signal'})
  assert.deepEqual(Buffer.from(render(source,phases)),rgba)
  const moved=render(source,{...phases,signal:[1,2]})
  assert.deepEqual([...moved.slice(0,8)],[...ink['-'],255,...ink.x,255])
})

test('shared decoder preserves packed RGB8, including interlaced images and all alpha checks before resizing',async()=>{
  for(const [width,height] of [[1,1],[1,13],[15,1],[31,19]]) {
    const rgb=Buffer.from(Array.from({length:width*height*3},(_,i)=>(i*31+i*i)%256))
    for(const progressive of [false,true]) {
      const bytes=await encode(rgb,width,height,3,progressive)
      assert.deepEqual(await readPlate(base64(bytes)),{width,height,rgb})
    }
  }
  const hidden=await encode(Buffer.from([4,3,2,254,5,6,7,255]),2,1,4)
  await assert.rejects(importPlate({...options,png:base64(hidden),size:[1,1]}),/opaque/)
})

test('resize fits the box without enlargement, samples original colours and reports palette error separately',async()=>{
  const rgb=Buffer.from(Array.from({length:24},(_,i)=>[i,100+i,200+i]).flat())
  const bytes=await encode(rgb,6,4)
  const args={...options,png:base64(bytes),size:[3,3]}
  const {source,report}=await importPlate(args)
  const expected=[7,9,11,19,21,23].flatMap(i=>[i,100+i,200+i,255])
  assert.deepEqual([...render(source,phases)],expected)
  assert.deepEqual(report.size,[3,2])
  assert.deepEqual(report.originalSize,[6,4])
  assert.deepEqual([report.originalColors,report.resizedColors,report.colors],[24,6,6])
  assert.ok(report.resized && report.processed && !report.quantized)
  assert.deepEqual(report.error,noError)
  const reduced=await importPlate({...args,colors:2})
  const actual=render(reduced.source,phases)
  const errors=expected.map((v,i)=>Math.abs(v-actual[i]))
  const affected=new Set(errors.flatMap((e,i)=>e?[Math.floor(i/4)]:[]))
  assert.ok(reduced.report.resized && reduced.report.quantized && reduced.report.processed)
  assert.equal(reduced.report.colors,2)
  assert.deepEqual(reduced.report.error,{changedPixels:affected.size,
    meanAbsolute:errors.reduce((n,e)=>n+e,0)/18,maxAbsolute:Math.max(...errors)})
  assert.ok(reduced.report.error.maxAbsolute>0 && reduced.report.error.maxAbsolute<=2)
  assert.deepEqual((await importPlate({...args,size:[5,1]})).report.size,[2,1])
})

test('exact by default, deterministic reduction to a non-power-of-two budget only on request',async()=>{
  const ramp=Buffer.from(Array.from({length:256},(_,i)=>[i,255-i,32]).flat())
  const input={...options,png:base64(await encode(ramp,256,1))}
  await assert.rejects(importPlate(input),/256 colors.*64.*palette reduction/)
  const reduced=await importPlate({...input,colors:7})
  assert.deepEqual(await importPlate({...input,colors:7}),reduced)
  assert.equal(reduced.report.colors,7)
  assert.ok(reduced.report.error.changedPixels>0 && reduced.report.error.maxAbsolute<=32)
  const exact=await importPlate({...input,size:[64,2]})
  assert.equal(exact.source.layers.length,64)
  assert.equal(exact.report.quantized,false)
  assert.deepEqual(exact.report.error,noError)
})

test('the reference mask budget also applies to solid rectangles at the maximum output area',async()=>{
  const rgb=Buffer.alloc(512*512*3)
  for(let i=0;i<512*512;i++) rgb[i*3]=(i%512)>>3
  const input={...options,png:base64(await encode(rgb,512,512))}
  await assert.rejects(importPlate(input),/64 colors.*61/)
  const {source,report}=await importPlate({...input,colors:64})
  assert.equal(report.pixels,262144)
  assert.ok(report.renderBytes<=MAX_MASK_BYTES)
  assert.equal(report.maskBytes,0)
  assert.equal(report.colors,61)
  assert.equal(render(source,phases).length,report.pixels*4)
  const large={...options,png:base64(await encode(Buffer.alloc(513*512*3),513,512))}
  await assert.rejects(importPlate(large),/262144 pixels/)
  assert.deepEqual((await importPlate({...large,size:[64,32]})).report.size,[32,32])
})

test('strict option shape, Living slugs, clock uniqueness and limits',async()=>{
  const args={...options,png:base64(png(1,1))}
  for(const arg of [null,[],{...args,path:'x'},{...args,url:'x'},Object.create(args)])
    await assert.rejects(importPlate(arg),/Expected only/)
  for(const id of [null,'','1','A','a'.repeat(49),'..','has space'])
    await assert.rejects(importPlate({...args,id}),/slug/)
  for(const clocks of [[],null,Array(9).fill('a'),['x','x'],[{}],['bad/name'],new Array(1)])
    await assert.rejects(importPlate({...args,clocks}),/clock/)
  for(const colors of [null,0,1,65,2.1,NaN,'2'])
    await assert.rejects(importPlate({...args,colors}),/colors/)
  for(const size of [null,'2',[1],[1,1,1],[1,0],[-1,1],[1.5,2],[4097,1],new Array(2)])
    await assert.rejects(importPlate({...args,size}),/size/)
})

test('canonical bytes only, one complete PNG, exact byte cap and valid chunk checksums',async()=>{
  const file=png(1,1), value=base64(file)
  const padded=base64(png(1,1,{extra:[chunk('aaAa',Buffer.from([1]))]}))
  assert.ok(padded.endsWith('='))
  for(const invalid of ['',null,file,'file:///not-a-file','https://invalid/',value+'\n','data:image/png;base64,'+value,
    padded.replace(/=+$/,''),base64(Buffer.from('<svg></svg>')),base64(Buffer.concat([file,file])),base64(file.subarray(0,-1))])
    await assert.rejects(readPlate(invalid),/base64|PNG/)
  const damaged=Buffer.from(file)
  damaged[20]^=1
  await assert.rejects(readPlate(base64(damaged)),/checksum/)
  const padding=4*1024*1024-file.length-12
  for(const over of [0,1]) {
    const bytes=png(1,1,{extra:[chunk('aaAa',Buffer.alloc(padding+over))]})
    assert.equal(bytes.length,4*1024*1024+over)
    if(over) await assert.rejects(readPlate(base64(bytes)),/4 MiB/)
    else assert.deepEqual((await readPlate(base64(bytes))).rgb,Buffer.alloc(3))
  }
})

test('reject animation, transparency metadata, non-RGB modes and impossible canvas headers before decoding',async()=>{
  for(const name of ['acTL','fcTL','fdAT','tRNS','TEST','IHDR']) {
    const bytes=png(1,1,{extra:[chunk(name)]})
    await assert.rejects(readPlate(base64(bytes)),/Animated|opaque|critical/)
  }
  for(const fields of [{type:0},{type:3},{type:4},{depth:16}])
    await assert.rejects(readPlate(base64(png(1,1,fields))),/8-bit RGB/)
  for(const [w,h] of [[0,1],[1,4097],[2049,2048],[0xffffffff,0xffffffff]])
    await assert.rejects(readPlate(base64(png(w,h))),/4096/)
})

test('only contiguous IDAT chunks form one image stream, with optional truecolour palette and ancillary data',async()=>{
  const data=deflateSync(Buffer.from([0,24,18,3]))
  const first=chunk('IDAT',data.subarray(0,5))
  const metadata=chunk('tEXt',Buffer.from('Comment\0ignored'))
  const palette=chunk('PLTE',Buffer.from([0,1,2]))
  const split=extra=>readPlate(base64(png(1,1,{extra,data:data.subarray(5)})))
  assert.deepEqual((await split([metadata,palette,first])).rgb,Buffer.from([24,18,3]))
  await assert.rejects(split([first,metadata]),/Noncontiguous/)
  await assert.rejects(split([palette,palette,first]),/palette/)
  await assert.rejects(split([first,palette]),/palette/)
})

test('reject damaged, truncated and overlong compressed image streams even with valid chunk checksums',async()=>{
  const good=deflateSync(Buffer.alloc(4))
  for(const data of [Buffer.from('bogus'),good.subarray(0,-1),deflateSync(Buffer.alloc(3)),
    deflateSync(Buffer.alloc(1_000_000)),Buffer.concat([good,good]),deflateSync(Buffer.from([5,1,2,3]))])
    await assert.rejects(readPlate(base64(png(1,1,{data}))),/PNG|png/)
})
