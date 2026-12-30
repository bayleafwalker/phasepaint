import assert from 'node:assert/strict'
import test from 'node:test'
import {authoredLinks,linkKinds,lensRequest,lensTurns,importedLens} from './revision.mjs'
import {requestCodec} from '../../sdk/media/record.mjs'
import {crc} from '../../sdk/media/index.mjs'

test('authored links reserve identity even among repeated silhouettes',()=>{
  const links=authoredLinks(['one','two'],['a','b'],[['one','a']])
  const matches=[{i:0,j:0},{i:0,j:1},{i:1,j:0},{i:2,j:2}]
  assert.deepEqual(linkKinds(matches,links),['Authored','Ambiguous','Ambiguous','Inferred'])
  assert.deepEqual(linkKinds(matches,[]),['Ambiguous','Ambiguous','Ambiguous','Inferred'])
  for(const pairs of [[['one','c']],[['one','a'],['two','a']],[['one','a'],['one','b']]])
    assert.throws(()=>authoredLinks(['one','two'],['a','b'],pairs))
})

test('camera translates within the painting and preserves requested output size',()=>{
  const clocks=['tide','bird'],program={width:160,height:96,schedule:[[37,1,7],[19,3,1]]}
  const codec=requestCodec({id:42,size:67,clocks,...program},crc)
  const meta={program,clocks,codec,identity:'earlier'}
  const sample=(1n<<64n)-1n
  const source={sample,viewport:{x:52,y:20,width:40,height:30},outputWidth:83,outputHeight:61,
    phases:{bird:[2,5]}}
  const bytes=codec.save(source)
  const {view,prior}=importedLens(meta,bytes)
  assert.deepEqual(view.turns,[[Number((sample+7n)%37n),37,false],[2,5,true]])
  assert.deepEqual(codec.save(lensRequest(meta,view.turns,sample,view,prior)),bytes)
  for(const [x,y,left,top] of [[78,35,58,20],[0,0,0,0],[159,95,120,66]]){
    const moved=lensRequest(meta,view.turns,sample,{x,y},prior)
    assert.deepEqual(moved,{...source,viewport:{...source.viewport,x:left,y:top}})
  }
  assert.deepEqual(lensRequest(meta,view.turns,sample,{x:0,y:95}).viewport,
    {x:0,y:87,width:9,height:9})
  assert.deepEqual(lensTurns(program,view.turns,sample,false)[1],[Number((sample*3n+1n)%19n),19,false])
  assert.ok(lensTurns(program,view.turns,null,false).every(t=>t[2]))
  bytes[21]^=1
  assert.throws(()=>importedLens(meta,bytes),/PR01/)
})
