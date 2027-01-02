import test from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {collect,readCollection,windowTicks} from './collection.mjs'
import {beacon} from './beacon.mjs'
import {pack} from './bundle.mjs'
import {sample} from './drivers.mjs'
import {render} from './render.mjs'
const demo=JSON.parse(await readFile(new URL('scene.json',import.meta.url)))
test('switch two paintings, preserve bytes, clocks and seek across the loop',async()=>{
  const scenes=[demo,beacon()]
  const bytes=await collect(scenes),opened=await readCollection(bytes)
  assert.deepEqual(opened,scenes)
  assert.deepEqual(await collect(opened),bytes)
  assert.deepEqual(await readCollection(await pack(demo)),[demo])
  assert.deepEqual(opened.map(windowTicks),[15811,240])
  assert.deepEqual(render(opened[1],sample(opened[1],240)),render(scenes[1],sample(scenes[1],0)))
  assert.notDeepEqual(render(opened[1],sample(opened[1],24)),render(scenes[1],sample(scenes[1],0)))
})
test('reject corruption before switching scenes',async()=>{
  const obj=JSON.parse(new TextDecoder().decode(await collect([demo,beacon()])))
  const read=()=>readCollection(new TextEncoder().encode(JSON.stringify(obj)))
  obj.entries[1].scene.hz=2
  await assert.rejects(read,/integrity/)
  obj.collection=2
  await assert.rejects(read,/Unsupported/)
  await assert.rejects(collect([demo,demo]),/Duplicate/)
  await assert.rejects(collect([]),/1–8/)
  await assert.rejects(readCollection(new Uint8Array(33554433)),/size/)
})

test('download matches editable examples byte for byte',async()=>{
  const artifact=await readFile(new URL('collection.living',import.meta.url))
  assert.ok(artifact.equals(await collect([demo,beacon()])))
})
