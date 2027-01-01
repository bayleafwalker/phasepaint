import test from 'node:test'
import assert from 'node:assert/strict'
import {advanceGalleryMark,recordingGallery,saveGalleryMark} from './recording-gallery.mjs'

// A controllable host isolates the exact time policy from real browser
// delays. The browser suite supplies real media, workers and failure.
function host(t){
  let now=0
  t.mock.method(performance,'now',()=>now)
  const ports=[],errors=[]
  const pool={open:async(canvas,source,options)=>{
    const port={...options,playAt:async()=>{},close:()=>{port.closed=true}}
    ports.push(port)
    return port
  }}
  const entries=['window','water'].map((key,i)=>({key,source:Uint8Array.of(i),take:new Uint8Array(80),canvas:{}}))
  return {ports,errors,entries,at:value=>{now=value},settings:{pool,onError:(e,p)=>errors.push([e,p])}}
}

test('recovery freezes the requested pause before a delayed failure, including missing members',async t=>{
  const {ports,errors,entries,settings,at}=host(t)
  const position=await saveGalleryMark(entries.map((e,i)=>({...e,timeUs:BigInt(i+1)})))
  const gallery=await recordingGallery(entries.slice(1),{...settings,position,allowMissing:true})
  const pending=Promise.withResolvers()
  ports[0].pauseAt=()=>pending.promise
  at(0.0007)
  await gallery.play()
  at(10.0002)
  const expected=advanceGalleryMark(position,9999n)
  assert.deepEqual(gallery.checkpoint(),expected)
  const save=gallery.save()
  at(99999)
  assert.deepEqual(gallery.checkpoint(),expected)
  pending.reject(Error('lost reply'))
  await assert.rejects(save,/lost reply/)
  assert.equal(ports[0].closed,true)
  assert.equal(errors.length,1)
  assert.deepEqual(errors[0][1],expected)
  errors[0][1].fill(0)
  assert.deepEqual(gallery.checkpoint(),expected)
  await assert.rejects(gallery.reopen(entries,{maxBytes:1}),/budget/)
  const recovered=await gallery.reopen(entries)
  assert.deepEqual(await recovered.save(),expected)
  await recovered.close()
})

test('a live checkpoint follows time without a worker round trip and a fault freezes once',async t=>{
  const {ports,errors,entries,settings,at}=host(t)
  const gallery=await recordingGallery(entries,settings)
  await assert.rejects(gallery.reopen(entries),/Close/)
  const start=gallery.checkpoint()
  await gallery.play()
  at(1200)
  assert.deepEqual(gallery.checkpoint(),advanceGalleryMark(start,1200000))
  at(3400)
  ports[0].onError(Error('lost lane'))
  at(9000)
  ports[1].onError(Error('second notification'))
  await gallery.close()
  assert.equal(errors.length,1)
  assert.deepEqual(gallery.checkpoint(),advanceGalleryMark(start,3400000))
  assert.ok(ports.every(port=>port.closed))
})

test('intentional cancellation preserves a paused position without a fault notification',async t=>{
  const {entries,settings,errors,at}=host(t)
  const controller=new AbortController()
  const gallery=await recordingGallery(entries,{...settings,signal:controller.signal})
  const start=gallery.checkpoint()
  at(900)
  controller.abort()
  await gallery.close()
  assert.deepEqual(gallery.checkpoint(),start)
  assert.deepEqual(errors,[])
})

test('stored gallery snapshots exclude host objects and identify all recording and painting bytes',async t=>{
  const {captureGallery,sameGallery}=await import('./recording-gallery.mjs')
  const {entries}=host(t)
  entries[0].options={onError:()=>{}}
  const expected=await saveGalleryMark(entries)
  const pending=captureGallery(entries)
  entries[1].source.fill(20)
  const captured=await pending
  assert.deepEqual(captured.position,expected)
  assert.deepEqual(Object.keys(captured.entries[0]).sort(),['key','source','take'])
  assert.equal(captured.entries[1].source[0],1)
  assert.equal(sameGallery(expected,await saveGalleryMark(entries)),false)
  assert.equal(sameGallery(expected,advanceGalleryMark(expected,1234567n)),true)
  captured.entries[1].take[13]^=1
  assert.equal(sameGallery(expected,await saveGalleryMark(captured.entries)),false)
  assert.equal(sameGallery(expected,await saveGalleryMark(entries.slice(0,1))),false)
  await assert.rejects(captureGallery(entries.slice(0,1),{position:expected}),/Missing/)
  assert.throws(()=>sameGallery(expected,expected.slice(1)))
})
