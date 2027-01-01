import {edit} from './composition.mjs'
import {nightTrain} from './night-train.mjs'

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

export function generators() {
  return Object.keys(recipes).map(recipe=>({
    recipe,inputs:['brief (provenance)','light (#RRGGBB)','flakes (0..20)'],
    output:recipe==='station'?'Living v2':'phasepaint.composition/1',
    license:'MIT',cost:'local CPU, no service fees'
  })).concat({
    recipe:'mask',inputs:['a painting revision and digest','provider','box','phases','points or alternate phases'],
    providers:['connected','difference','sam2'],output:'reviewable mask layer or coverage proposal',
    license:'MIT adapter, SAM 2 weights require separate local setup',cost:'local worker, up to 65536 pixels'
  })
}

const entries=[
  ['harbour','lamp','Warm moving harbour lamp behind a post. Repair the tide binding.', ['watch','tide'],['clock','path','color']],
  ['station','flake-0','Falling snow with independent weather and passing train', ['weather'],['path','color']],
  ['station','headlamp','Train light passing behind foreground trees', ['train'],['clock','path','color']],
  ['station','reflection-14','Static warm window light reflected on wet snow', [],['rect','color']],
  ['platform','reflection-14','Window reflection linked to light on wet ground with weather distortion',
    ['window-14','ground','carriage','weather'],['attenuation','distortion','rect']],
  ['platform','beam','Passing train illuminates the platform before the engine arrives',
    ['headlamp','ground','train','pine-west','pine-east'],['attenuation','distortion','rect']],
  ['night-train','window-reflection','Window light reflected on snow under a passing train at Aava',
    ['waiting-room','platform','carriage','spruce'],['attenuation','distortion','rect','coverage']],
  ['night-train','headlamp','Approaching railcar headlamp with two pools of light',
    ['train'],['intensity','unlit','color','clock','path','rect','coverage']],
  ['night-train','snowfall','Falling snow in front of an independent railcar',
    ['weather'],['clock','path','rect','coverage','color']],
  ['timing','monitor','Processor timing margin and voltage feedback, with a frozen measurement and recovery',
    ['clock','path'],['text','freeze','heldMargin']],
  ['mail','worker','Sorting office queue and directed delivery connections', ['take','deliver','hold','send-review'],['text','tone']]
]
export function discover({query='',compatibleWith=[],editable=true}={}) {
  if(typeof query!=='string'||!Array.isArray(compatibleWith)) throw Error('Expected query string and compatibility list')
  const words=query.toLowerCase().split(/\s+/)
  return entries.map(([example,id,description,dependencies,fields])=>{
    const kind=['mail','timing'].includes(example)?'diagram':'painting'
    const capabilities=example==='timing'?['timing-model','interactive']:
      kind==='diagram'?['drawing','interactive']:['living-v2','independent-clock']
    if(['platform','night-train'].includes(example)) capabilities.push('linked-light')
    const pixels={platform:96*54,station:96*54,'night-train':160*90,harbour:16*12,mail:960*540,timing:960*540}[example]
    const project='study-'+example+'-'+id
    return {key:example+'/'+id,example,id,kind,description,dependencies,fields,capabilities,editable:true,
      cost:{rgbaBytesPerFrame:pixels*4},open:{project,example},
      preview:{project,mode:'frame'},inspect:{project,target:id}}
  }).filter(m=>editable===true && compatibleWith.every(c=>m.capabilities.includes(c)) &&
    words.every(w=>[m.description,m.id,m.example,...m.dependencies,...m.fields].join(' ').toLowerCase().includes(w)))
}
