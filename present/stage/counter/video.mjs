import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {join} from 'node:path'
import {compareClips} from '../video.mjs'
import {hash} from '../build.mjs'
import {works} from './score.mjs'
import {poses,hz,dock} from './scene.mjs'

const read=path=>readFile(new URL(path,import.meta.url))
const index=await readFile(join(process.argv[2],'index.html'))
const {engine,works:[work]}=JSON.parse(index.toString().match(/id="book">(.+?)<\/script>/)[1])
const wasm=await read('../../../experiments/living/lifeblood/life.wasm')
const pack=await read('which-letter.qfp.gz')
assert.equal(engine.sha,hash(wasm))
assert.equal(work.program.sha,hash(pack))
assert.deepEqual(work.tracks,works[0].tracks)
const clips=[
  ['Both belts',[[0,true],[0,true]]],
  ['Upper held at B1',[[dock,false],[0,true]]],
  ['Lower held at B8',[[0,true],[dock,false]]]
].map(([name,vector])=>({name,work,pack,vector,seconds:poses/hz,loop:false}))
console.log(JSON.stringify(await compareClips(hash(index),wasm,clips),null,2))
