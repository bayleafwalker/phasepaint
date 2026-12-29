import test from 'node:test'
import assert from 'node:assert/strict'
import {restorePair,retimeProgram} from './retime.mjs'

test('offset solver matches all edits on mixed clocks including stationary, wrapping and obscured ink',()=>{
  let seed=49249,verified=0
  const rand=m=>(seed=Math.imul(seed,1664525)+1013904223>>>0)%m
  const pair=bits=>bits.toString(2).split('').reverse().flatMap((b,i)=>b==='1'?[i]:[]).slice(-2).join('/')
  for(let trial=0;trial<120;trial++){
    const schedule=[2+rand(5),2+rand(4)].map(m=>[m,rand(m),rand(m)])
    const layers=Array.from({length:6},()=>({clock:[0,1,null][rand(3)]}))
    const paint=layers.map(({clock})=>Array.from({length:clock===null?1:schedule[clock][0]},()=>rand(5)<2))
    const stackAtPhases=ratios=>layers.reduce((v,{clock},i)=>{
      const r=clock===null?0:ratios[clock][0]*schedule[clock][0]/ratios[clock][1]
      return paint[i][r]?v|(1n<<BigInt(i)):v
    },0n)
    const p={layers,schedule,stackAtPhases}
    const target=stackAtPhases(schedule.map(([m])=>[rand(m),m]))
    const period=schedule[0][0]*schedule[1][0]
    const hit=(t,id,change)=>pair(stackAtPhases(schedule.map(([m,s,o],i)=>
      [(t*s+o+(i===id?change:0)+m)%m,m])))===pair(target)
    const count=(i,change)=>Array.from({length:period},(_,t)=>hit(t,i,change)).filter(Boolean).length
    for(const fraction of [[0,1],[1,4],[1,1]]){
      const picks=restorePair(p,0,0,target,fraction)
      if(count(0,0)){assert.equal(picks.length,0);continue}
      for(const [id,[m]] of schedule.entries()){
        const matches=Array.from({length:m},(_,i)=>i).filter(i=>{
          const n=count(id,i)
          return n&&n*fraction[1]>=fraction[0]*period
        })
        const choice=picks.find(c=>c.id===id)
        if(!matches.length){assert.equal(choice,undefined);continue}
        assert.equal(Math.abs(choice.change),Math.min(...matches.map(i=>Math.min(i,m-i))))
        assert(hit(choice.sample,id,choice.change))
        assert.equal(choice.count*period,choice.period*count(id,choice.change))
        verified++
      }
    }
  }
  assert(verified>10)
})
test('unbounded clocks and invalid edits fail explicitly',()=>{
  const p={schedule:[[4294967295,1,0]],layers:[{clock:0}],stackAtPhases:()=>0n}
  assert.throws(()=>restorePair(p,0,0,1n),/budget/)
  assert.throws(()=>restorePair(p,0,0,1n,[2,1]),/fraction/)
  assert.throws(()=>retimeProgram(p,{id:0,offset:-1,modulus:4294967295}),/Invalid/)
})

import {circularVisits,adjustedSource} from './retime.mjs'
test('a visit across the loop boundary is counted once',()=>{
  for(const [bits,expected] of [['000',[0,0,0,0]],['101',[1,2,2,2]],
    ['11010111',[2,6,1,5]],['111',[1,3,3,3]],['0110',[1,2,2,2]]]){
    assert.deepEqual(Object.values(circularVisits(bits.length,i=>bits[i]==='1')),expected)
  }
})
test('repair reduces an obsolete denominator and retains the original author file',()=>{
  const input={scene:{clocks:[{id:'sky'}]},drivers:[{id:'sky',offset:[1,12]}]}
  const p={schedule:[[12,4,1]],copyProgram:()=>new Uint8Array(44)}
  const choice={modulus:12,offset:8,id:0}
  const out=retimeProgram(p,choice)
  assert.deepEqual([...new Uint32Array(out.buffer).slice(8)],[3,1,2])
  assert.deepEqual(adjustedSource(input,choice).drivers[0].offset,[2,3])
  assert.deepEqual(input.drivers[0].offset,[1,12])
})
