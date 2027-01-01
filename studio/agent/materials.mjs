import {edit} from './composition.mjs'
import {nightTrain} from './night-train.mjs'
import {capture,describe,isSavedReference,withReference} from './library.mjs'
import {captureDrawing,describeDrawing} from './drawing-material.mjs'
import {example as mail} from '../../experiments/materials/studio/example.mjs'
import {example as harbour} from './painting.mjs'
import {lastReach} from './last-reach.mjs'

// The generator returns ordinary Living source. No generator is needed at playback.
export function station({light='#ffd18b', flakes=12}={}) {
  if (!Number.isInteger(flakes) || flakes<0 || flakes>20) throw Error('flakes must be 0..20')
  const layers=[]
  const plate=(id,rect,color)=>layers.push({id,kind:'plate',rect,color})
  const pose=(id,rect,color,clock,path)=>layers.push({id,kind:'pose',rect,color,clock,path})
  plate('sky',[0,0,96,54],'#172238')
  plate('dusk',[0,14,96,17],'#344567')
  plate('moon',[74,5,5,5],'#dae6e9')
  for(let i=0;i<9;i++) plate('fir-'+i,[i*11,16+i%4,7,13],'#233251')
  plate('ground',[0,29,96,25],'#788eae')
  plate('station',[10,19,43,14],'#633e49')
  plate('chimney',[42,10,4,9],'#392e40')
  plate('roof',[7,16,49,5],'#24283f')
  plate('snowcap',[7,15,49,2],'#c4d5e5')
  plate('door',[29,23,5,10],'#2d293b')
  for(const x of [14,22,37,45]){
    plate('window-'+x,[x,23,4,6],light)
    plate('sash-'+x,[x,25,4,1],'#975d48')
    plate('reflection-'+x,[x-1,34,6,1],'#e8b992')
  }
  plate('platform',[0,36,96,2],'#c4d5e5')
  plate('near-rail',[0,46,96,2],'#263450')
  plate('far-rail',[0,41,96,1],'#263450')
  // Offstage poses hide under the two dark foreground trees.
  const path=[0,0,0,0,18,40,62,84].map(x=>[x,0])
  pose('carriage',[0,30,12,11],'#182639','train',path)
  pose('headlamp',[10,37,2,2],'#fff4cf','train',path)
  pose('beam',[0,43,6,2],'#ffda9d','train',path.map(([x])=>[x===0?0:Math.min(x+15,90),0]))
  plate('pine-west',[0,23,12,31],'#101c30')
  plate('pine-east',[84,19,12,35],'#101c30')
  for(let i=0;i<flakes;i++){
    const fall=Array.from({length:8},(_,k)=>[k>>1,((k+i*3)%8)*6])
    pose('flake-'+i,[i*37%92,i%6,1,1],'#d2dfef','weather',fall)
  }
  return {version:2,id:'station',width:96,height:54,clocks:[{id:'train'},{id:'weather'}],layers,
    events:[{id:'passing',clock:'train',start:[4,8],end:[7,8]}]}
}

export function platform(options) {
  const operations=[]
  for(const x of [14,22,37,45]) {
    const source='window-'+x
    operations.push({op:'bindLight',id:source,intensity:1,unlit:'#352c40'},
      {op:'bindReflection',id:'reflection-'+x,source,receiver:'ground',
        attenuation:0.65,occludedBy:['carriage'],distortion:{clock:'weather',
          path:[0,1,1,0,0,-1,-1,0].map(dx=>[dx,0])}})
  }
  // At train pose 3, the foreground pine still hides the entire engine.
  // The headlamp's pool has already reached the snow just beyond the tree.
  operations.push({op:'removeLayer',id:'beam'},
    {op:'addLayer',before:'pine-west',layer:{id:'beam',kind:'plate',rect:[0,43,6,2],color:'#ffda9d'}},
    {op:'bindLight',id:'headlamp',intensity:1,unlit:'#182639'},
    {op:'bindReflection',id:'beam',source:'headlamp',receiver:'ground',projection:'spill',
      attenuation:0.88,occludedBy:['pine-west','pine-east'],
      distortion:{clock:'train',path:[0,0,0,13,15,15,15,6].map(dx=>[dx,0])}})
  return edit(station(options),operations,[],{mode:'structure'})
}

export const recipes={station,platform,'night-train':nightTrain}
export const paintings={...recipes,harbour,'last-reach':lastReach}

export function generators() {
  return Object.keys(recipes).map(recipe=>({
    recipe,inputs:['brief (provenance)','light (#RRGGBB)','flakes (0..20)'],
    output:recipe==='station'?'Living v2':'phasepaint.composition/1',
    license:'MIT',cost:'local CPU, no service fees'
  })).concat({
    recipe:'plate',inputs:['brief','plate.png (base64 RGB or opaque RGBA PNG)','plate.id','plate.clocks',
      'optional plate.size [maxWidth,maxHeight] and plate.colors (2..64)'],
    output:'New Living v2 painting with editable inks, preview and error report. Exact by default.',
    license:'MIT adapter, supply artwork you can use',cost:'local CPU, max 4 MiB PNG, 262144 output pixels'
  },{
    recipe:'translation',inputs:['clean painting revision and digest','brief','motion.id','motion.slots (2..384)',
      'motion.observations [{phases,png}] (base64 opaque PNGs)','optional motion.selection (first-frame rect and coverage), motion.protect and motion.checks'],
    output:'Proposed moving stencil, next phase to observe, or reason an exact translation is unsupported',
    license:'MIT adapter, supply observations you can use',cost:'local CPU, 4 MiB PNGs and 16 million sample pixels total'
  },{
    recipe:'lift',inputs:['static painting revision and digest','brief','lift.id','lift.clock','lift.path (starts at zero)',
      'lift.rect and optional binary lift.coverage','optional lift.protect and lift.checks',
      'on completion, same inputs with lift.requestDigest and lift.png (full opaque replacement)'],
    output:'PNG mask of writable backing pixels in white, then a proposal with one moving layer per ink',
    license:'MIT adapter, supply artwork you can use',cost:'local CPU, 4 MiB PNG, 262144 pixels and 16 million pose visits'
  },{
    recipe:'mask',inputs:['a painting revision and digest','provider','box','phases','points or alternate phases'],
    providers:['connected','difference','sam2'],output:'reviewable mask layer or coverage proposal',
    license:'MIT adapter, SAM 2 weights require separate local setup',cost:'local worker, up to 65536 pixels'
  })
}

const entries=[
  ['harbour','lamp','Warm moving harbour lamp behind a post. Repair the tide binding with watch.'],
  ['station','flake-0','Falling snow with independent weather and passing train'],
  ['station','headlamp','Train light passing behind foreground trees'],
  ['station','reflection-14','Static warm window light reflected on wet snow'],
  ['platform','reflection-14','Window reflection linked to light on wet ground with weather distortion'],
  ['platform','beam','Passing train illuminates the platform before the engine arrives'],
  ['night-train','window-reflection','Window light reflected on snow under a passing train at Aava'],
  ['night-train','headlamp','Approaching railcar headlamp with two pools of light'],
  ['night-train','snowfall','Falling snow in front of an independent railcar'],
  ['last-reach','waterline','A warm beacon reflection on stepped water with current distortion'],
  ['last-reach','skiff','A small drifting boat below a lighthouse and a pair of waterfalls'],
  ['timing','monitor','Processor timing margin and voltage feedback, with a frozen measurement and recovery',
    {dependencies:['clock','path'],fields:['text','freeze','heldMargin']}],
  ['mail','worker','Sorting office queue and directed delivery connections', {dependencies:['take','deliver','hold','send-review']}],
  ['mail','inbox','Queue, receiving worker and moving pickup route',{include:['worker','take']}],
  ['mail','hold','Retry detour with a waiting shelf and two directed connectors',{include:['shelf','rejoin']}],
  ['mail','deliver','Animated delivery connection between two external endpoints'],
  ['mail','delivered','Delivered messages destination box',{dependencies:['deliver']}]
]
let examples
function catalogue() {
  const scenes=new Map()
  return entries.map(([example,id,description,{dependencies=[],fields,include}={}])=>{
    const project='study-'+example+'-'+id
    const view={project,revision:1}
    const card={key:example+'/'+id,example,description,open:{project,example}}
    if(example==='mail') {
      const drawing=describeDrawing(mail,id,include,view)
      return {...card,...drawing,dependencies:[...drawing.dependencies,...dependencies]}
    }
    if(fields) {
      const capabilities=['timing-model','interactive']
      return {...card,id,kind:'diagram',dependencies,fields,capabilities,editable:true,
        cost:{rgbaBytesPerFrame:960*540*4},preview:{...view,mode:'frame'},inspect:{...view,target:id}}
    }
    if(!scenes.has(example)) scenes.set(example,paintings[example]())
    return {...card,...describe(scenes.get(example),id,view)}
  })
}
export function discover({query='',compatibleWith=[],editable=true,scope='examples'}={},saved=[]) {
  if(typeof query!=='string'||!Array.isArray(compatibleWith)) throw Error('Expected query string and compatibility list')
  const words=query.toLowerCase().split(/\s+/)
  const builtIn=scope==='saved'?[]:structuredClone(examples??=catalogue())
  const catalog=scope==='examples'?builtIn:scope==='saved'?saved:[...saved,...builtIn]
  return catalog.filter(m=>m.editable===editable && compatibleWith.every(c=>m.capabilities.includes(c)) &&
    words.every(w=>[m.description,m.key,...m.dependencies,...m.fields,...(m.members??[])].join(' ').toLowerCase().includes(w)))
    .map(withReference)
}

// Resolve only when staging an edit. Accepted and pending work carries a
// concrete copy and never consults this catalogue during bundle replay.
export function resolveMaterial(ref,db) {
  if(Object.keys(ref).length!==3||typeof ref.key!=='string'||typeof ref.digest!=='string')
    throw Error('Invalid material reference')
  let card
  if(isSavedReference(ref)) {
    const [,project,name,...rest]=ref.key.split('/')
    if(project&&name&&!rest.length) card=db.material(project,name)
  } else {
    card=(examples??=catalogue()).find(m=>m.key===ref.key)
  }
  if(!card?.capture||card.key!==ref.key) throw Error('Unknown material reference')
  if(withReference(card).reference.digest!==ref.digest) throw Error('Stale material reference. Discover it again.')
  const {project,revision,target,include}=card.capture
  const source=card.example ? (card.example==='mail'?mail:paintings[card.example]()) : db.read(project,revision).source
  const material=card.kind==='diagram'?captureDrawing(source,target,include):capture(source,target)
  if(material.sourceDigest!==card.sourceDigest) throw Error('Stale material reference source')
  return material
}
