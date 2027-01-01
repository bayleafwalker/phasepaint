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
