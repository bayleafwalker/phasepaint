import test from 'node:test'
import assert from 'node:assert/strict'
import {feedback,cpu} from './layer-display.mjs'

test('compositor timing excludes warmups and detects missing or ambiguous feedback',()=>{
  const frame=(ts,tid=2)=>({ts,name:'Display::FrameDisplayed',pid:1,tid,ph:'I'})
  const rows=[{name:'layers-start',ts:100},{name:'layers-stop',ts:4000100},frame(99),frame(4000100)]
  assert.throws(()=>feedback(rows),/Missing compositor/)
  rows.push(frame(20100),frame(100))
  assert.deepEqual(feedback(rows),{eventsPerSecond:.5,p95GapMs:20,physical:null})
  assert.throws(()=>feedback([...rows,frame(101,3)]),/Multiple compositor/)
  assert.throws(()=>feedback([...rows,rows[0]]),/layers-start/)
  assert.throws(()=>feedback(rows.slice(1)),/layers-start/)
  assert.throws(()=>feedback([...rows.slice(2),rows[0],{...rows[1],ts:500}]),/duration/)
})

test('browser CPU needs the same live processes throughout',()=>{
  const snap=(id,n)=>new Map([[1,{cpuTime:1}],[id,{cpuTime:n}]])
  assert.equal(cpu(snap(2,1),snap(2,3)),2)
  assert.throws(()=>cpu(snap(2,1),snap(3,3)),/churn/)
  assert.throws(()=>cpu(snap(2,3),snap(2,1)),/reset/)
})
