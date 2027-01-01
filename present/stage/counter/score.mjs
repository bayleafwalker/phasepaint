import {bind} from './bind.mjs'
import {stride,dock,poses,hz} from './scene.mjs'

const runs=bind()
const last=7*stride+dock
const at=(upper,lower=upper)=>[[upper,false],[lower,false]]
const linked=[{name:'Both belts',tracks:[0,1],cue:0,cueLabel:'Back to the start',startLabel:'Watch both belts'}]
const separate=[{tracks:[0]},{tracks:[1]}]

export const title='Which letter went first?'
export const description='Follow the orange envelope through two real queue runs. Both produced identical counter files. Can you spot the difference?'
export const works=[{
  id:'counter',title:'The evening post',src:'counter/which-letter.qfp.gz',
  alt:'Two belts carry eight letters to the left beside a river at sunset. The orange envelope starts at the back of each line.',
  tracks:runs.map(({clock,order},i)=>({
    name:i?'lower belt':'upper belt',rate:hz,max:poses-1,denominator:poses,finite:true,
    marks:order.map((_,k)=>[k*stride,'Pick '+(k+1)+' of 8']),
    eventText:Object.fromEntries(order.map(n=>[clock+'-b'+n,
      'The '+(i?'lower':'upper')+' window holds '+(n===8?'orange ':'')+'B'+n+'.'])),
    event:clock+'-b'+order[0],result:'B'+order[0]+' first'
  }))
}]

export const slides=[
  {id:'watch',work:'counter',chapter:'The evening post',title,
    body:'Eight letters enter queue B in order. Watch the orange one, B8. We slowed two recorded runs down to one pickup at a time.',
    vector:[[0,true],[0,true]],controls:linked},
  {id:'first',work:'counter',chapter:'Record 21',title:'B8 jumps the line.',
    body:'The upper belt sent the oldest letter, B1, first. On the lower belt we gave B8 priority. Try moving just one belt.',
    vector:at(dock),controls:separate},
  {id:'last',work:'counter',chapter:'The last pickup',title:'Who came last?',
    body:'B8 came last above and B7 below. Drag the slider back through the pickups. Each cream envelope moved back one place.',
    vector:at(last),controls:linked},
  {id:'evidence',work:'counter',chapter:'What the counters missed',title:'Last and first.',
    body:'Here B8’s two pickups line up. All eight counters matched at every one of 171 samples. The files were identical. The event logs kept the order.',
    vector:at(last,dock),controls:separate}
]
