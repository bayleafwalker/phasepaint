import test from 'node:test'
import assert from 'node:assert/strict'
import {galleryBackup,readGalleryBackup} from './gallery-backup.mjs'
import {captureGallery} from './recording-gallery.mjs'

const entry=key=>({key,source:Uint8Array.of(0,1,2).subarray(1),take:new Uint8Array(80)})
test('reject noncanonical ZIP and corrupted data before playback',async()=>{
  const archive=await galleryBackup([entry('A')])
  const data=new Uint8Array(await archive.arrayBuffer())
  for(const i of [0,6,8,14,18,26,30,41,41+156+30+4,data.length-23,data.length-1]){
    const b=data.slice()
    b[i]^=1
    await assert.rejects(readGalleryBackup(new Blob([b])),/Invalid gallery backup/)
  }
  for(const blob of [archive.slice(0,-1),new Blob([archive,'x']),new Blob([new Uint8Array(82003)])])
    await assert.rejects(readGalleryBackup(blob,{maxBytes:82}),/Invalid gallery backup/)
  await assert.rejects(readGalleryBackup(archive,{maxBytes:81}))
  await assert.rejects(readGalleryBackup(archive,{signal:AbortSignal.abort()}),{name:'AbortError'})
  const {entries,position}=await readGalleryBackup(archive,{maxBytes:82})
  entries[0].source[0]++
  await assert.rejects(galleryBackup(entries,position),/member changed/)
  position[20]++
  await assert.rejects(galleryBackup(entries,position),/Invalid recording gallery/)
})
test('preserve display order, exact positions and case at the member limit',async()=>{
  const entries=['z','Z',...Array.from({length:126},(_,i)=>String(i).padStart(64,'0'))].map(entry)
  entries[0].timeUs=2n**64n-1n
  const expected=await captureGallery(entries)
  const archive=await galleryBackup(entries)
  await assert.rejects(readGalleryBackup(archive,{maxMembers:127}))
  assert.deepEqual(await readGalleryBackup(archive),expected)
  const again=await galleryBackup(expected.entries,expected.position)
  assert.deepEqual(await again.arrayBuffer(),await archive.arrayBuffer())
})
test('shared paintings preserve exact keys and times and charge expanded bytes',async()=>{
  const entries=['z','A','a','Z'].map(entry)
  entries[0].source=entries[3].source=new Uint8Array(8192).fill(73)
  entries[3].timeUs=213n
  entries[3].take[79]=8
  const full=await galleryBackup(entries)
  const shared=await galleryBackup(entries,undefined,{shared:true})
  const bytes=Buffer.from(await shared.arrayBuffer())
  assert.ok(bytes.includes('003-Z.rf'))
  assert.ok(bytes.includes('002-a.rf'))
  assert.equal(full.size-shared.size,8192)
  const maxBytes=2*8192+4+4*80
  await assert.rejects(readGalleryBackup(shared,{maxBytes:maxBytes-1}),/Invalid gallery backup/)
  const restored=await readGalleryBackup(shared,{maxBytes})
  assert.deepEqual(restored,await captureGallery(entries))
  assert.deepEqual(await full.arrayBuffer(),await (await galleryBackup(restored.entries,restored.position)).arrayBuffer())
  restored.entries[0].source[0]=0
  assert.equal(restored.entries[3].source[0],73)
})
test('immutable admission groups identical bytes and preserves private takes and default arrays',async()=>{
  const a=entry('a'),b=entry('b'),c=entry('c')
  c.source[0]++
  const pending=captureGallery([a,b,c],{blobs:true})
  b.source[1]++
  const snapshot=await pending
  const [x,y,z]=snapshot.entries
  assert.ok(x.source instanceof Blob)
  assert.equal(x.source,y.source)
  assert.notEqual(x.source,z.source)
  assert.notEqual(x.take,y.take)
  const archive=await galleryBackup(snapshot.entries,snapshot.position,{shared:true})
  const restored=await readGalleryBackup(archive,{blobs:true})
  assert.equal(restored.entries[0].source,restored.entries[1].source)
  assert.deepEqual(restored.position,snapshot.position)
  const regular=await captureGallery(restored.entries,{position:restored.position})
  assert.ok(regular.entries[0].source instanceof Uint8Array)
  regular.entries[0].source.fill(0)
  assert.deepEqual(regular.entries[1].source,a.source)
  await assert.rejects(captureGallery(restored.entries,{blobs:true,maxBytes:245}),/budget/)
  await assert.rejects(captureGallery([a,b,c],{blobs:true,position:snapshot.position}),/changed b/)
})
