import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {test} from 'node:test'
import {openProgram} from '../living/lifeblood/program.mjs'
import {currentEdit} from './current-edit.mjs'

const life=readFileSync(new URL('../living/lifeblood/life.wasm',import.meta.url))
// Two independent clocks, static ink behind the rightmost pixel, empty
// poses, split spans and a moving stroke crossing the last authored column.
function signal() {
  const words=[0x3142464c,8,2,12,2,3,0,0xff121211, 3,1,0, 4,1,0]
  const layer=(ink,clock,poses)=>{
    words.push(ink,clock,poses.length)
    const table=words.length
    words.push(...Array(poses.length+1).fill(0))
    poses.forEach((edges,i)=>{
      words[table+i]=words.length
      words.push(...edges)
    })
    words[table+poses.length]=words.length
  }
  layer(0xffbb7733,64,[[7,8]])
  layer(0xffee7654,0,[[0,4,1720,1724],[1,2],[]])
  layer(0xff112244,1,[[4,8],[5,7],[7,8],[1724,1728]])
  return new Uint8Array(new Uint32Array(words).buffer)
}
const owners=Uint8Array.from({length:16},(_,i)=>Number(i%8>=4))
test('Signed offsets and holds match every independent phase combination',async()=>{
  const base=await openProgram(life,signal())
  const edit=currentEdit(base,owners,'synthetic')
  for(let n=0;n<18;n++){
    const map=edit.blank()
    for(let i=0;i<16;i++)if(edit.active[i])map[i]=[0,128,127,129,117,140][(n*i+n+i)%6]
    assert.deepEqual(edit.load(edit.save(map)),map)
    const raw=edit.rewrite(map)
    const edited=await openProgram(life,edit.transport(raw))
    assert.deepEqual(edited.copyProgram(),raw)
    assert.deepEqual(edited.palette,base.palette)
    for(let t=0;t<12;t++){
      const expected=new Uint32Array(16)
      edit.preview(t,edit.groups(map),expected)
      const actual=new Uint32Array(edited.draw(t).buffer)
      assert.deepEqual(actual,expected)
      for(let i=0;i<16;i++) {
        const shift=map[i]-128
        const src=new Uint32Array(base.draw(t+132+shift).buffer)
        assert.equal(actual[i],map[i]===0?(i===7?0xffbb7733:0xff121211):src[i])
      }
    }
  }
})
test('Painting and map identity, ordering, active coverage and damaged bytes',async()=>{
  const base=await openProgram(life,signal())
  const edit=currentEdit(base,owners,'synthetic')
  assert.throws(()=>currentEdit(base,new Uint8Array(16),'synthetic'),/ownership/)
  assert.throws(()=>edit.load({version:'phasepaint.current-edit\/1',identity:'bad'}),/different/)
  const doc=edit.save(edit.blank())
  assert.throws(()=>edit.load({...doc,spans:[[3,2,0],[4,2,4]]}),/bounds/)
  assert.throws(()=>edit.rewrite(new Uint8Array(7)),/size/)
  const raw=edit.transport(edit.rewrite(edit.blank()))
  raw[raw.length-1]=0
  await assert.rejects(openProgram(life,raw),/Invalid/)
})

import {checkSeams} from './seam.mjs'
const {ink}=(await WebAssembly.instantiate(readFileSync(new URL('../../studio/current/current.wasm',import.meta.url)))).instance.exports
test('local contrast envelope equals all 12 joint poses under all 1024 grades',async()=>{
  const base=await openProgram(life,signal()),edit=currentEdit(base,owners,'fixture')
  for(const code of [128,129,0]){
    const map=edit.blank()
    for(const i of [1,2,7,10])map[i]=code
    const next=await openProgram(life,edit.rewrite(map))
    const result=checkSeams(base,next,edit,map,ink)
    const samples=[base,next].map(p=>Array.from({length:12},(_,i)=>new Uint32Array(p.draw(i).buffer).slice()))
    let increased=0,worst=0
    for(let i=0;i<16;i++)for(const j of [i+1,i+8]){
      if(j>=16||j===8&&i===7)continue
      let any=false
      for(let slot=0;slot<1024;slot++){
        const [l,r]=samples.map(frames=>Math.max(...frames.map(frame=>{
          const a=ink(frame[i],slot),b=ink(frame[j],slot)
          return Math.sqrt([0,8,16].reduce((sum,n)=>sum+(((a>>n)&255)-((b>>n)&255))**2,0)/3)
        })))
        if(r>l){any=true;worst=Math.max(worst,r-l)}
      }
      if(any)increased++
    }
    assert.equal(result.increased,increased)
    assert.equal(result.worst?.increase??0,worst)
  }
})
