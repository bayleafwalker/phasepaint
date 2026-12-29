import {view} from './score.mjs'
import {spawnSync} from 'node:child_process'
import assert from 'node:assert/strict'
import {test} from 'node:test'
test('the 120-second cut closes and every sample is addressable',()=>{
  assert.deepEqual(view(28800),view(0))
  assert.deepEqual(view(28799).slice(1),view(0).slice(1))
  const visits=new Set()
  for(let t=0;t<28800;t++){
    const [sample,x,y,w,h,dusk]=view(t)
    assert.equal(sample,t)
    assert.equal(w*18,h*43)
    assert([x,y,w,h,dusk].every(Number.isSafeInteger))
    assert(x>=0&&y>=0&&x+w<=68800&&y+h<=28800&&w>0&&h>0&&dusk>=0&&dusk<65536)
    if(t%5760===0)visits.add([x,y,w,h,dusk].join(','))
  }
  assert.equal(visits.size,5)
})
test('EGL sequence rejects incomplete rows and out-of-bounds light and camera',()=>{
  for(const input of ['-1 0 0 43 18 1','4294967296 0 0 43 18 1','0 0 0 43 18\n1','0 0 0 430 180','1 0 0 43 18 65536','1 68800 0 43 18 1']){
    const p=spawnSync('sdk/spatial/night-mail',['--sync'],{input,timeout:5000})
    assert.ifError(p.error)
    assert.equal(p.status,1)
    assert.equal(p.stdout.length,0)
  }
  const p=spawnSync('sdk/spatial/night-mail',['--sync'],{input:view(0).join(' ')+'\n',timeout:5000})
  assert.ifError(p.error)
  assert.equal(p.status,0,String(p.stderr))
  assert.deepEqual([...p.stdout],[1])
})
