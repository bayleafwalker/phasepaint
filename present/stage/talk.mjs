import {waiting} from './post/bind.mjs'
import {statSync} from 'node:fs'
import letter from './letter/letter-357.json' with {type:'json'}
import {ferry} from '../../experiments/living/ferry/scene.mjs'

// A talk owns the framing, controls and captions. The media also open alone.
const rack=waiting()
const branch=letter.branches
const mark=['arrive','start','delay','rejoin'].map((id,i)=>[id,['Arrives','Sorting','Retry','Returns'][i]])
const labels=new Map(mark)
const steps=letter.approach.map(e=>[e.pose,labels.get(e.kind)+' · tick '+e.tick.toLocaleString('en-US')])
steps.push([letter.splitPose,'Tick '+letter.decisionTick.toLocaleString('en-US')+' · event '+letter.ordinal.toLocaleString('en-US')])

export const works=[
  {id:'ferry',title:'Last Ferry',src:'../../experiments/living/ferry/last-ferry.qfp.gz',
   alt:'A red-coated traveller on a pier faces a ferry. A full moon throws a path across the water.',
   tracks:[{name:'Ferry',eventText:{'east-turn':'The ferry is at its eastern turn.'}},{name:'Water'},{name:'Wind'}],
   ink:{name:'Cabin lights',on:'Turn the lights out',off:'Light the cabin',
     alt:['The cabin lights are on.','The cabin lights are off.'],
     changes:Object.fromEntries(['saloon','lamplight'].map((id,i)=>{
       const index=ferry().layers.findIndex(layer=>layer.id===id)
       if(index<0)throw Error('Missing layer '+id)
       return [index+1,[0xff513721,0xff75552b][i]]
     }))}},
  {id:'station',title:'The Last Collection',src:'post/last-collection.qfp.gz',
   alt:'A wooden rack with six rows of ten mail slots beside a window overlooking a striped lighthouse at sunset.',
   tracks:[{name:'Queue',rate:rack.hz,max:110,finite:true,
     values:rack.values.slice(0,111),denominator:rack.denominator,unit:'waiting'},{name:'Lamp'},{name:'Water'}],
   start:{vector:[[100,false]]}},
  {id:'sorter',title:'Night Shift',src:'letter/letter-357.qfp.gz',
   alt:'A conveyor takes a letter to a fork. The upper chute leads to a green check. The lower one leads to a red cross.',
   tracks:branch.map(({recoveryTick},i)=>({name:'Recovery at '+recoveryTick.toLocaleString('en-US'),rate:4,
     max:letter.poses-1,denominator:letter.poses,finite:true,marks:steps,
     result:i?'Set aside':'Delivered',event:i?'dead':'ack',
     eventText:i?{dead:'In the lower run the letter is set aside.'}:{ack:'In the upper run the letter goes to delivery.'}}))},
]

const bytes=src=>statSync(new URL(src,import.meta.url)).size.toLocaleString('en-US')
export const slides=[
  {id:'ferry',work:'ferry',chapter:'The crossing',title:'Stop the ferry.',
   body:'In Phasepaint, a boat can have its own clock. Hold it in place and watch the moonlight on the water. Can you spot the traveller’s scarf moving too?',
   controls:[{tracks:[0]}]},
  {id:'light',work:'ferry',chapter:'Layers',title:'Where does the light go?',
   alt:'Close view of the cabin windows and their reflection in the waves.',
   body:'Pause all motion, then turn the cabin lights out. Watch what happens to the windows and their reflection. The boat hasn’t moved.',
   crop:[28,22,92,46],switchInk:true,controls:[{tracks:[0]}]},
  {id:'clocks',work:'ferry',chapter:'Time',title:'Three clocks at sea.',
   body:'The ferry makes a round trip every eight seconds. Wind repeats every three, water every 1⅔. Hold two clocks and see which details still move.',
   ink:0,controls:[{tracks:[0]},{tracks:[1]},{tracks:[2]}]},
  {id:'post',work:'station',chapter:'Recorded data',title:'A pause for questions.',
   body:'At ten seconds, 57 letters are waiting. Each envelope stands for one. Rewind this recorded simulation, or leave the queue here while the lighthouse keeps turning.',
   controls:[{tracks:[0],cue:100,cueLabel:'Jump to 10 s'}]},
  {id:'split',work:'sorter',chapter:'The decision',title:'One letter, two endings.',
   body:'Letter 357 has failed twice. Follow its third attempt in two runs of the sorting office. The animation slows down the decision so you can see both paths.',
   vector:[[20,false],[20,false]],
   controls:[{name:'Both runs',tracks:[0,1],cue:20,cueLabel:'Back to the fork',startLabel:'Compare outcomes'}]},
  {id:'tick',work:'sorter',chapter:'Evidence',title:'One tick later.',
   body:'Service returns at tick 19,820 in the upper run. The letter gets through. In the lower run, recovery comes 1/3,600 of a second later. The office has already given up.',
   vector:[[31,false],[31,false]],controls:[{tracks:[0]},{tracks:[1]}]},
  {id:'carry',work:'ferry',chapter:'Delivery',title:'Take the ferry home.',
   body:`The ferry travels in ${bytes(works[0].src)} bytes. All three works share one ${bytes('../../experiments/living/lifeblood/life.wasm')}-byte drawing engine. Open the painting on its own, or take the whole talk with its player.`,
   ink:0,finish:true,controls:[]}
]

export const title='Phasepaint Present'
export const description='Hold a ferry still, watch the water move and follow a letter through two histories. An interactive talk made with Phasepaint Present.'
