import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {openCapture} from '../../host/capture.mjs'
import {simulate,branch} from '../../queue/model.mjs'
import {readProject,writeProject} from '../../../../present/stage/project.mjs'
import {works,slides} from '../../../../present/stage/talk.mjs'
import {createHash} from 'node:crypto'
import {observations,exercise} from './study.mjs'
import {capture,replay,readLog} from './replay.mjs'

const read=path=>readFileSync(new URL(path,import.meta.url))
const trace=name=>read('proof/'+name+'.tsv').toString()
const {early,priority,late}=observations()
const types=trail=>trail.map(({kind,attempt})=>[kind,attempt])
const original=simulate({shared:true})

test('the first failed delivery matches both branches of the shared-worker model in kind and attempt',()=>{
  assert.deepEqual(types(early.trail),types(branch(original,{classified:true},540).trail(10)))
  assert.deepEqual(types(late.trail),types(branch(original,{classified:true},541).trail(10)))
  assert.deepEqual([early.claims,late.claims,priority.claims],[18,19,18])
  assert.deepEqual(late.trail.map(e=>e.ns).slice(-4),[10315803132,10815864359,10815877349,10865933529])
  assert.equal(late.trail[4].ns-late.trail[3].ns,12990)
  assert.equal(late.events.find(e=>e.kind==='classify').ns-late.trail[2].ns,190)
  for(const run of [early,late,priority]){
    assert.equal(run.samples.length,171)
    assert.equal(run.samples[100][1],18)
    assert.deepEqual(run.samples.at(-1),[18,0,0,0,17,1,0,0])
    assert.equal(run.samples[104][1],0)
    assert.equal(run.samples[104][3],+(run===late))
  }
})

test('identical sampled files can conceal a deliberately different dispatch order',()=>{
  assert.throws(()=>replay(trace('priority')),/Record 21 .*expected B1, saw B8/)
  assert.throws(()=>replay(trace('early'),{priority:true}),/Record 21 .*expected B8, saw B1/)
  assert.deepEqual(early.samples,priority.samples)
  assert.deepEqual(capture(early),capture(priority))
  assert.notDeepEqual(early.samples,late.samples)
  assert.deepEqual([early,priority].map(r=>r.events.filter(e=>e.id<0&&e.kind==='start').map(e=>-e.id)),
    [[1,2,3,4,5,6,7,8],[8,1,2,3,4,5,6,7]])
})

function change(name,edit){
  const events=readLog(trace(name))
  edit(events)
  return events.map(e=>Object.values(e).join('\t')+'\n').join('')
}

test('nanoseconds and line order both matter for the failure and the edit',()=>{
  const tie=change('late',events=>{events.at(-4).ns=events.at(-5).ns})
  assert.deepEqual(types(replay(tie).trail),types(late.trail))
  const reordered=tie.split('\n')
  const i=reordered.findIndex(row=>row.includes('classify'))
  ;[reordered[i-1],reordered[i]]=[reordered[i],reordered[i-1]]
  assert.throws(()=>replay(reordered.join('\n')),/misplaced classification/)
  // Moving the change to a later attempt still balances every count.
  // This recorder can only make the decision at the first disposition.
  const second=change('late',events=>{
    const [edit]=events.splice(-4,1)
    const firstDelay=events.at(-4)
    const retry=events.at(-2),last=events.at(-1),ns=last.ns
    events.splice(-1,1,{...firstDelay,ns,worker:retry.worker,attempt:2},{...edit,ns},
      {...events.at(-3),ns:ns+500000000,attempt:2},{...retry,ns:ns+500000000,attempt:3},
      {...last,ns:ns+550000000,attempt:3})
  })
  assert.throws(()=>replay(second),/misplaced classification/)
  // One ns too soon. The shift still rounds to the same millisecond.
  assert.throws(()=>replay(change('late',e=>{e.at(-3).ns=e.at(-5).ns+499999999})),/retry was unavailable/)
  assert.throws(()=>replay(change('early',e=>{e.at(-2).ns=e.at(-3).ns-1})),/backwards/)
})

test('fail closed on wrong arrivals, lane, worker, disposition, service and incomplete input',()=>{
  const reject=(edit,error)=>assert.throws(()=>replay(change('early',edit),{hold:true}),error)
  reject(e=>{e[1].id=7},/arrival/)
  reject(e=>{e[18].ns=9999999999},/opening/)
  reject(e=>{e[19].id=-1},/expected A1/)
  reject(e=>{e[20].worker=e[19].worker},/invalid worker/)
  reject(e=>{e[19].worker=0},/invalid worker/)
  reject(e=>{e[19].attempt=2},/invalid worker/)
  reject(e=>{e.at(-1).worker=0},/owner/)
  reject(e=>{e.at(-1).kind='dead'},/expected ack/)
  reject(e=>{e[24].ns=e[23].ns},/premature completion/)
  reject(e=>{e.pop()},/Incomplete history/)
  assert.throws(()=>replay(trace('early').trim()),/Incomplete observation/)
  assert.throws(()=>replay(trace('early').replace('ack','ACK')),/Malformed/)
  assert.throws(()=>replay('a'.repeat(8192)+'\n'),/Incomplete/)
})

test('the exercise is reproducible and usable with both existing readers',()=>{
  const files=exercise()
  for(const [name,bytes] of Object.entries(files))
    assert.deepEqual(read('examples/'+name),Buffer.from(bytes))
  const project=files['Closing-time.phasepaint.json']
  const work=works.find(w=>w.id==='station')
  const sha=createHash('sha256').update(read('../../../../present/stage/'+work.src)).digest('hex')
  const templates=[{...work,program:{sha}}]
  const opened=readProject(project,slides,templates)
  assert.equal(writeProject({works:templates,slides:opened}),String(project))
  for(const [i,s] of opened.entries()){
    const data=openCapture(files[i<2?'Before.queue.json':'After.queue.json'])
    for(let k=0;k<=110;k++)assert.equal(s.waiting[k],data.at(k*100).waiting.value)
    assert.equal(data.at(10400).delayed.value,+(i>=2))
    assert.equal(data.at(10900).dead.value,1)
  }
})
