import test from 'node:test'
import assert from 'node:assert/strict'
import {crc,manifest} from './edition.mjs'
import {baseLimit,splitBase} from './base.mjs'

const plates=Array.from({length:9},(_,i)=>new Uint8Array(32).fill(i))
const parent=manifest(plates,plates,null,null)
function fixture(change=()=>{}){
  const out=new Uint8Array(308+9*32)
  const view=new DataView(out.buffer)
  out.set(new TextEncoder().encode('PB01'))
  view.setUint32(4,8,true)
  out.set(parent,48)
  out.set(parent,176)
  for(const [i,p] of plates.entries()){
    view.setUint32(12+4*i,p.length,true)
    out.set(p,304+32*i)
  }
  change(out,view)
  view.setUint32(out.length-4,crc(out.subarray(0,-4)),true)
  return out
}

test('embedded directory and member views work on unaligned input',()=>{
  const carrier=new Uint8Array(fixture().length+1)
  carrier.set(fixture(),1)
  const {scale,files,wire}=splitBase(carrier.subarray(1),parent)
  assert.equal(scale,8)
  assert.deepEqual(wire,parent)
  for(const [i,p] of plates.entries())assert.deepEqual(files.get(i+'.pp'),p)
})

test('reject stale parent, mismatched ground, overlap, trailing and bad extents even with valid outer CRC',()=>{
  for(const [offset,value,error] of [
    [0,1,/Invalid moving/],[4,2,/Invalid moving/],[8,1,/ground/],[12,0,/extent/],
    [12,0xffffffff,/extent/],[44,31,/Trailing/],[48,0,/parent/],[176,0,/header/]
  ])assert.throws(()=>splitBase(fixture((_,v)=>v.setUint32(offset,value,true)),parent),error)
  const mixed=manifest(plates,plates.toReversed(),null,null)
  assert.throws(()=>splitBase(fixture(),mixed),/parent/)
  const damaged=fixture()
  damaged[333]^=1
  assert.throws(()=>splitBase(damaged,parent),/moving base/)
  for(const data of [damaged.slice(0,307),new Uint8Array(baseLimit+1),{}])
    assert.throws(()=>splitBase(data,parent),/size/)
})
