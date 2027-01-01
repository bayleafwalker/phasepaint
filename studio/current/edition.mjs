// Bundle a trusted ambient painting and the two Blood modules for local playback.
import {createHash} from 'node:crypto'
import {readFileSync,writeFileSync} from 'node:fs'
import {gunzipSync} from 'node:zlib'
import {openProgram} from '../../experiments/living/lifeblood/program.mjs'

const file=name=>readFileSync(new URL(name,import.meta.url))
const [input,output]=process.argv.slice(2)
if(!input||!output)throw Error('node studio/current/edition.mjs demo.qfp.gz current.html')
const compressed=readFileSync(input)
const raw=gunzipSync(compressed,{maxOutputLength:33554432})
const life=file('../../experiments/living/lifeblood/life.wasm')
const flow=file('current.wasm')
const program=await openProgram(life,raw)
if(!program.clockCount||raw.readUInt32LE(24))throw Error('Use an ambient LFB painting with clocks and no events')
// The page uses a module script, so the reader's named exports are valid here.
const read=file('../../experiments/living/lifeblood/program.mjs').toString()
const data=[compressed,life,flow].map(b=>b.toString('base64'))
const html=file('index.html').toString().replace('__IDENTITY__',createHash('sha256').update(program.copyProgram()).digest('hex')).replace('/*READER*/',()=>read).replace('/*BUNDLE*/',()=>JSON.stringify(data))
writeFileSync(output,html,{flag:'wx'})
console.log(program.width,program.height,program.clockCount,'clocks',compressed.length,'pack bytes',Buffer.byteLength(html),'complete bytes')
