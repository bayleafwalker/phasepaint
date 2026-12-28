import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {gunzipSync,gzipSync} from 'node:zlib'
import {compile} from './export.mjs'

const demo=readFileSync(new URL('../../living/lifeblood/packs/north-mole.qfp.gz',import.meta.url))
const crop={width:96,height:48}
const raw=gunzipSync(demo)
const offset=raw.lastIndexOf(Buffer.from('LF01'))
const firstTrack=24+1720*720*4
const len=raw.readUInt32LE(firstTrack)
const positions=firstTrack+12
const colours=positions+len*8

function alter(at,value){
  const copy=Buffer.from(raw)
  copy.writeUInt32LE(value,at)
  return gzipSync(copy,{level:1})
}

test('rebuild North Mole from independent 144 Hz LF01 clocks',()=>{
  const {svg,hz,paths,animations}=compile(demo,crop)
  assert.equal(svg,readFileSync(new URL('north-mole.svg',import.meta.url),'utf8'))
  assert.equal(hz,144)
  assert.equal(paths,94)
  assert.equal(animations,80)
  assert.deepEqual(new Set([...svg.matchAll(/dur="([^"]+)"/g)].map(m=>m[1])),new Set(['5s','1.3333333333333333s']))
  assert.doesNotMatch(svg,/<script|href=|\bon\w+=|url\(/i)
})

test('reject inconsistent crops, malformed transport and unsupported composition',()=>{
  assert.throws(()=>compile(demo,{...crop,cell:2}),/Unequal/)
  for(const width of [-1,0,1721,1.5,NaN])assert.throws(()=>compile(demo,{width}),/crop/)
  for(const bad of [
    demo.subarray(0,200),gzipSync(raw.subarray(0,-4)),alter(0,0),alter(20,1),
    alter(firstTrack,0),alter(positions,1720*720),alter(positions+4,raw.readUInt32LE(positions)),
    alter(positions+len*4,65535),alter(offset,4),alter(offset+4,0),alter(offset+8,0),
    alter(offset+12,0xffffffff),alter(offset+16,0xffffffff),alter(offset+20,385),
  ])assert.throws(()=>compile(bad,crop))
  const damaged=Buffer.from(raw)
  damaged.fill(0,colours,colours+raw.readUInt32LE(firstTrack+4)*24*4)
  assert.throws(()=>compile(gzipSync(damaged,{level:1}),crop),/alpha/)
})

test('refuse timing that would require enumerating an excessive loop',()=>{
  assert.throws(()=>compile(alter(offset+8,99991),crop),/4096/)
  assert.throws(()=>compile(gzipSync(Buffer.concat([raw,Buffer.alloc(4)])),crop))
})

test('QFP2 Orchard retains all image cells at a smaller logical grid',()=>{
  const pack=readFileSync(new URL('../../directions/orchard.qfp.gz',import.meta.url))
  const {svg,hz,animations}=compile(pack,{cell:2})
  assert.equal(animations,535)
  assert.equal(hz,12)
  assert.match(svg,/viewBox="0 0 860 360"/)
  assert(gzipSync(svg).length<2*1024*1024)
})
