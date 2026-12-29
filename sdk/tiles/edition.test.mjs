import test from 'node:test'
import assert from 'node:assert/strict'
import {crc,edition,manifest} from './edition.mjs'

const plates=Array.from({length:9},(_,i)=>new Uint8Array(32).fill(i))
const valid=manifest(plates,plates,null,null)

test('PT01 charges the complete edition before opening a single plate',()=>{
  assert.equal(edition(valid,288).decoded,288)
  for(const cap of [287,-1,NaN,Infinity])assert.throws(()=>edition(valid,cap),/budget/)
  assert.throws(()=>manifest(plates.slice(1),plates),/Incomplete/)
  assert.throws(()=>manifest(plates,plates,new Uint8Array(8),valid),/Incomplete/)
  assert.throws(()=>edition(valid.slice(1)),/size/)
  const broken=valid.slice()
  broken[33]^=1
  assert.throws(()=>edition(broken),/header/)
})

test('even correctly checksummed declarations must satisfy the profile',()=>{
  function change(index,value){
    const out=valid.slice(),view=new DataView(out.buffer)
    for(const i of index)view.setUint32(i*4,value,true)
    view.setUint32(124,crc(out.subarray(0,124)),true)
    return out
  }
  for(const i of [0,1,2,3])assert.throws(()=>edition(change([i],2)),/header/)
  for(const n of [0,31,33,33554436])assert.throws(()=>edition(change([28],n)),/plate size/)
  assert.throws(()=>edition(change([4,7,10,13,16,19],33554432)),/budget/)
  assert.throws(()=>edition(change([1],1),3840*2160*4+287),/budget/)
})
