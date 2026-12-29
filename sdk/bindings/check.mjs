import {strict as assert} from 'node:assert'
import {readFileSync as file} from 'node:fs'
import {resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
import {openMedia} from '../media/index.mjs'
import {crc} from '../tiles/edition.mjs'
import {waymarks,billets,readCoal,writeCoal,hearthRequest} from './editions.mjs'

const [trail,fire]=process.argv.slice(2)
if(!trail||!fire)throw Error('Expected trusted Waymarks and Last Coal build directories')
const asset=(dir,key)=>new Uint8Array(file(resolve(dir,key)))
assert.equal(crc(asset(trail,'lamps.json')).toString(16).padStart(8,'0'),waymarks.edition)
for(const [dir,spec] of [[trail,waymarks],[fire,billets]]){
  for(let i=0;i<9;i++){
    const media=await openMedia(asset(dir,i+'.pp'))
    assert.deepEqual(media.clocks,spec.clocks)
    assert.equal(media.hz,spec.hz)
  }
}
const {hearth}=await import(pathToFileURL(resolve(fire,'player.mjs')))
const load=key=>asset(fire,key)
const player=await hearth(load('coal.wasm'),load('edition.pt'),load('fuel.fc.gz'),i=>load(i+'.pp'),load('owners.gz'))
for(const fragment of ['#v1.fb8e974a.345678,4350,25,90,54,0',
  '#v2.61e539eb.327000,5500,100,100,100,100,100,100,100,50,80,85,70,100,100',
  '#v1.fb8e974a.648000,-,0,0,0,0']){
  const saved=JSON.parse(JSON.stringify(readCoal(player,fragment)))
  assert.deepEqual(hearthRequest(saved),player.restore(fragment))
  assert.equal(writeCoal(player,saved),fragment)
  assert.throws(()=>readCoal(player,fragment.replace(/\.[a-f0-9]+\./,'.00000000.')))
}
console.log('18 clock directories, lamp checksum and three Blood bookmark round trips matched')
