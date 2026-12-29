// Run directly on a local PT01 print, including the actual ground.
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {join} from 'node:path'
import {openProgram} from '../../experiments/living/lifeblood/program.mjs'
import {crc,edition} from './edition.mjs'

const wasm=readFileSync(new URL('../../experiments/living/lifeblood/life.wasm',import.meta.url))
const read=name=>readFileSync(join(process.argv[2],name))
const print=edition(read('edition.pt'))
const base=print.ground?read('ground.rgba'):null
if(base){
  assert.equal(base.length,3840*2160*4)
  assert.equal(crc(base),print.rgba)
}
let pairs=0
for(const [i,tile] of print.tiles.entries()){
  const data=read(i+'.lfb')
  assert.equal(data.length,tile.size)
  assert.equal(crc(data),tile.raw)
  const ground=base?Buffer.alloc(1280*720*4):undefined
  if(base)for(let y=0;y<720;y++){
    const at=((Math.floor(i/3)*720+y)*3840+i%3*1280)*4
    base.copy(ground,y*5120,at,at+5120)
  }
  const ref=await openProgram(wasm,data,ground)
  const p=await openProgram(wasm,data,ground,{patches:true})
  const copy=Buffer.alloc(1280*720*4)
  for(let n=0;n<3600;n+=30){
    for(const t of [(n+3599)%3600,n]){
      const {rgba,blocks}=p.patch(t)
      const src=Buffer.from(rgba.buffer,rgba.byteOffset,rgba.length)
      for(let j=0;j<blocks.length;j++)if(blocks[j]){
        const start=(Math.floor(j/160)*1280+j%160)*32
        for(let y=start;y<start+8*5120;y+=5120)src.copy(copy,y,y,y+32)
      }
      const expected=Buffer.from(ref.draw(t))
      assert(src.equals(expected)&&copy.equals(expected),'plate '+i+' sample '+t)
    }
    pairs++
  }
}
console.log(pairs+' plate pairs matched full Wasm draws, including the seam')
