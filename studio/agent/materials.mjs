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

const entries=[
  ['harbour','lamp','Warm moving harbour lamp behind a post. Repair the tide binding.', ['watch','tide'],['clock','path','color']],
  ['station','flake-0','Falling snow with independent weather and passing train', ['weather'],['path','color']],
  ['station','headlamp','Train light passing behind foreground trees', ['train'],['clock','path','color']],
  ['station','reflection-14','Static warm window light reflected on wet snow', [],['rect','color']],
  ['mail','worker','Sorting office queue and directed delivery connections', ['take','deliver','hold','send-review'],['text','tone']]
]
export function discover({query='',compatibleWith=[],editable=true}={}) {
  if(typeof query!=='string'||!Array.isArray(compatibleWith)) throw Error('Expected query string and compatibility list')
  const words=query.toLowerCase().split(/\s+/)
  return entries.map(([example,id,description,dependencies,fields])=>{
    const kind=example==='mail'?'diagram':'painting'
    const capabilities=kind==='diagram'?['drawing','interactive']:['living-v2','independent-clock']
    const pixels={station:96*54,harbour:16*12,mail:960*540}[example]
    return {example,id,kind,description,dependencies,fields,capabilities,editable:true,
      cost:{rgbaBytesPerFrame:pixels*4},open:{project:'study',example},
      preview:{project:'study',mode:'frame'}}
  }).filter(m=>editable===true && compatibleWith.every(c=>m.capabilities.includes(c)) &&
    words.every(w=>[m.description,m.id,m.example,...m.dependencies].join(' ').toLowerCase().includes(w)))
}
