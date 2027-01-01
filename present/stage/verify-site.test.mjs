import test from 'node:test'
import assert from 'node:assert/strict'
import {digest} from './device/trial.mjs'
import {comparePage,inspect,searchHash} from './verify-site.mjs'

test('only an explicitly reviewed insertion can explain a delivered HTML difference',async()=>{
  const text='<head><link rel="icon"></head><script src="play.js"></script>'
  const bytes=Buffer.from(text)
  const tag='<meta name="sample">'
  const hash=digest(Buffer.from(tag))
  const withMeta=Buffer.from(text.replace('<link',tag+'<link'))
  assert.equal(comparePage(bytes,bytes),null)
  assert.deepEqual(comparePage(bytes,withMeta,hash),{offset:6,bytes:tag.length,sha256:hash})
  assert.throws(()=>comparePage(bytes,withMeta),/differs/)
  assert.throws(()=>comparePage(bytes,withMeta,searchHash),/Unrecognized/)
  assert.throws(()=>comparePage(bytes,Buffer.from(text+tag),hash),/Unrecognized/)
  assert.throws(()=>comparePage(bytes,Buffer.from(withMeta.toString().replace('play.js','evil.js')),hash),/Additional/)
  await assert.rejects(inspect('unused','https://example.org/',true),/limited/)
})
