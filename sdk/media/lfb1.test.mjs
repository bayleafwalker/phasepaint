import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {crc32,gunzipSync} from 'node:zlib'
import {open} from '../core.mjs'
import {packMedia} from './index.mjs'

const read=name=>readFileSync(new URL('../../experiments/living/lifeblood/'+name,import.meta.url))
const life=read('life.wasm')
const hex=data=>crc32(data).toString(16).padStart(8,'0')

test('North Mole reproduction vectors from LFB1.md',async()=>{
  const data=read('programs/north-mole.qfp.gz')
  assert.equal(hex(gunzipSync(data)),'fa5e4a44')
  const scene=await open(await packMedia(data,{clocks:['turn','swell']}),{life})
  const renderer=await scene.createRenderer()
  function check(request,crc,active){
    const rgba=renderer.draw(request)
    assert.equal(rgba.length,18432)
    assert.equal(hex(rgba),crc)
    assert.deepEqual(renderer.events(request),active?['passing-light']:[])
  }
  check({sample:0},'25303589',false)
  check({sample:288},'cea074d0',true)
  check({sample:299},'cea074d0',true)
  check({sample:300},'d8ec5b4f',false)
  check({sample:1000000000},'dc161c13',false)
  check({sample:18446744073709551615n},'316d0225',false)
  check({phases:{turn:[2,5],swell:[0,1]}},'5de9449d',true)
  check({phases:{turn:[5,12],swell:[0,1]}},'5de9449d',false)
  check({sample:288,viewport:{x:1,y:0,width:16,height:12},outputWidth:96,outputHeight:48},'3e76b300',true)
  renderer.close()
  scene.close()
})

// Width 3. Second row encoded at 1720. The blue foreground uncovers red
// at the half turn. Event "a" wraps from 3/4 to 1/4 on the same clock.
function small(){
  const words=[
    0x3142464c,3,2,1,1,2,1,0xff000000,
    4,1,0,
    0,3,4,1,4,1,97,...Array(47).fill(0),
    0xff0000ff,64,1,70,72,1720,1723,
    0xffff0000,0,2,78,80,80,1721,1722
  ]
  const bytes=Buffer.alloc(words.length*4)
  words.forEach((v,i)=>bytes.writeUInt32LE(v,4*i))
  return bytes
}

test('Two-layer pitch, back-to-front occlusion, empty pose and wrapped event',async()=>{
  const scene=await open(small(),{life})
  const renderer=await scene.createRenderer()
  const red=[255,0,0,255],blue=[0,0,255,255],black=[0,0,0,255]
  for(const sample of [0,1,2,3,4]){
    const top=sample%4<2?blue:red
    assert.deepEqual([...renderer.draw({sample})],[black,black,black,red,top,red].flat())
    assert.deepEqual(renderer.events({sample}),[0,3].includes(sample%4)?['a']:[])
  }
  renderer.close()
  scene.close()
})

test('Validate all records including spans in unselected poses',async()=>{
  for(const [index,value] of [[8,0],[12,1],[67,2],[70,1719],[71,1724],[75,79],[79,1721]]){
    const bytes=small()
    bytes.writeUInt32LE(2,4*10) // Starting phase selects slot one, leaving slot zero hidden.
    bytes.writeUInt32LE(value,4*index)
    await assert.rejects(open(bytes,{life}),/Invalid LFB1/)
  }
})
