import {readFileSync,writeFileSync,mkdirSync} from 'node:fs'
import {createHash} from 'node:crypto'
import {replay,capture} from './replay.mjs'
import {clipRecording,writeProject} from '../../../../present/stage/project.mjs'
import {works} from '../../../../present/stage/talk.mjs'

const file=path=>new URL(path,import.meta.url)

export function observations(){
  const read=name=>replay(readFileSync(file('proof/'+name+'.tsv'),'utf8'),{hold:true,priority:name==='priority'})
  return {early:read('early'),late:read('late'),priority:read('priority')}
}

// A project for an existing, edition-bound drawing. Only the six named
// counters travel to the desk. Present uses the waiting count alone.
export function exercise(){
  const {early,late}=observations()
  const before=capture(early),after=capture(late)
  const station=works.find(w=>w.id==='station')
  const sha=createHash('sha256').update(readFileSync(file('../../../../present/stage/'+station.src))).digest('hex')
  const rack=(id,title,body,sample,data)=>({id,work:station.id,view:'post',title,body,
    vector:[[sample,false]],waiting:clipRecording(data,station.tracks[0])})
  const slides=[
    rack('open','Closing time','Five workers tackle two queues. A letter has a bad address. When the rack empties, can everyone go home?',100,before),
    rack('before','The address was checked in time.','At 10.4 seconds the rack is empty. The workers have delivered 17 letters and set one aside. No retries remain.',104,before),
    rack('after','The rack looks exactly the same.','In the second recording, the rule changed just after the worker scheduled a retry. The rack is empty at 10.4 seconds. One letter is still due back.',104,after),
    rack('return','Did you see it come back?','The retry waited less than a millisecond before a worker picked it up. The recording samples every 100 milliseconds. At 10.9 seconds the final counts agree. Which questions can a rack answer?',109,after)
  ]
  const project=writeProject({works:[{id:station.id,program:{sha}}],slides})
  return {'Before.queue.json':before,'After.queue.json':after,'Closing-time.phasepaint.json':Buffer.from(project)}
}

if(import.meta.main){
  mkdirSync(file('examples/'),{recursive:true})
  for(const [name,bytes] of Object.entries(exercise()))writeFileSync(file('examples/'+name),bytes)
}
