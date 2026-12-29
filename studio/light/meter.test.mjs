import {test} from 'node:test'
import assert from 'node:assert/strict'
import {mkdtemp,readFile,writeFile,rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {crc32} from 'node:zlib'
import {reference} from './reference.mjs'
import {analyse,build,checkRaster,verify} from './meter.mjs'

test('independent D65 colour reference covers the PQ toe, gamut limits and sRGB step',()=>{
  assert.deepEqual(reference('hdr',[1,.07,0],100).codes,[36257,24111,926])
  assert.deepEqual(reference('p3',[1,0,0],100).codes,[65535,0,0])
  assert.deepEqual(reference('srgb',[.18,.18,.18],100).codes,[118,118,118])
  assert.deepEqual(reference('hdr',[50,50,50],100).codes,[65535,65535,65535])
  const [X,Y,Z]=reference('srgb',[1,1,1],100).XYZ
  assert.ok(Math.abs(Y-100)<1e-9)
  assert.ok(Math.abs(X/(X+Y+Z)-.3127)<1e-9)
  assert.ok(Math.abs(Y/(X+Y+Z)-.329)<1e-9)
})

test('absolute XYZ input reports missing readings and rejects ambiguous or broken rows',()=>{
  // Arithmetic unit fixtures only. No observation of a display.
  const table=[{file:'meter',XYZ:[10,20,30]},{file:'off',XYZ:[0,0,0]}]
  const read=s=>analyse(table,'file,X,Y,Z\r\n'+s)
  const report=read('meter,11,22,33\r\noff,,,')
  assert.deepEqual(report.missing,['off'])
  assert.deepEqual(report.results[0].deltaXY,[0,0])
  assert.equal(report.results[0].deltaY,2)
  assert.equal(read('off,0,.001,0').results[0].deltaXY,null)
  for(const s of ['meter,,,','meter,1,,2','meter,-1,2,3','meter,0x1,2,3','meter,1e500,0,0',
    'meter,1,2,3\nmeter,1,2,3','unknown,1,2,3','meter,1,2,3,4'])assert.throws(()=>read(s))
})

test('all output pixels match reference, damaged transfer metadata and manifests fail',async t=>{
  const dir=await mkdtemp(join(tmpdir(),'phasepaint-meter-'))
  t.after(()=>rm(dir,{recursive:true,force:true}))
  const folder=join(dir,'kit')
  await assert.rejects(build(folder,0),/white/)
  const rows=await build(folder,100)
  assert.equal(rows.length,44)
  assert.deepEqual(await verify(folder),rows)
  await assert.rejects(build(folder,100),/EEXIST/)
  assert.throws(()=>analyse(rows,'file,X,Y,Z\nsrgb-grey.png,,,'),/No readings/)
  const ember=rows.find(r=>r.file==='hdr-ember.png')
  const bytes=await readFile(join(folder,ember.file))
  assert.throws(()=>checkRaster(bytes,{...ember,codes:[36257,24111,934]}),/Code/)
  const i=bytes.indexOf('cICP')
  bytes[i+5]=13
  assert.throws(()=>checkRaster(bytes,ember),/CRC/)
  bytes.writeUInt32BE(crc32(bytes.subarray(i,i+8)),i+8)
  assert.throws(()=>checkRaster(bytes,ember),/transfer/)
  const path=join(folder,'targets.json')
  const data=JSON.parse(await readFile(path))
  data.rows[0].XYZ[1]=5
  await writeFile(path,JSON.stringify(data))
  await assert.rejects(verify(folder),/Stale reference/)
})
