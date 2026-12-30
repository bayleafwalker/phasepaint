// Editing operates on copies. Only a complete, validated candidate replaces the show.
import {createShow} from './show.mjs';

export function starter(){
  const nodes=[['Sensor','mint'],['Relay','amber'],['Lamp','coral']];
  const art=[
    {path:'M0 0H1200V600H0Z',fill:'sky'},
    {path:'M85 210H1115M85 494H1115',stroke:'#33495e'},
    {path:'M214 352H988',stroke:'#36566b',width:5},
    {id:'route',path:'M214 352H988',stroke:'mint',width:3,dash:[8,17],offset:'dash'},
    ...nodes.map(([text,color],i)=>({
      id:text.toLowerCase(),x:214+i*387,y:352,
      group:[
        {path:'M-94 -54H94Q108 -54 108 -40V40Q108 54 94 54H-94Q-108 54 -108 40V-40Q-108 -54 -94 -54Z',
          fill:'#173345',stroke:color,width:3},
        {text,align:'middle',y:11,size:34,weight:600,fill:color}
      ]
    })),
    {id:'signal',x:'route-x',y:352,group:[
      {path:'M-22 0a22 22 0 1 1 44 0a22 22 0 1 1 -44 0Z',fill:'amber',opacity:'pulse'},
      {path:'M-10 0a10 10 0 1 1 20 0a10 10 0 1 1 -20 0Z',fill:'amber',stroke:'#ffffff',width:2}
    ]}
  ];
  return {format:'phasepaint.show/1',title:'A signal travels',duration:9000,
    palette:{sky:['#0e1b31','#11263b'],mint:'#6ff1cf',amber:'#ffcb70',coral:'#ffa398'},
    tracks:{
      'route-x':{keys:[0,322,2900,492,3000,492,3500,708,5900,879,9000,879],curve:'smooth'},
      dash:{keys:[0,0,1200,-25],period:1200},
      pulse:{keys:[0,.12,800,.5,1600,.12],period:1600,curve:'smooth'}
    },art,cues:[
      {id:'detect',at:0,label:'Sense',title:'A sensor sees movement',body:'A small signal travels from the detector to a relay.'},
      {id:'forward',at:3000,label:'Switch',title:'The relay switches',body:'Closing the switch completes a second circuit.'},
      {id:'result',at:6000,label:'Light',title:'The lamp lights up',body:'The signal at the sensor can now light a much larger space.'}
    ]};
}
export function identify(data,base){
  const used=new Set([...Object.keys(data.tracks),...data.cues.map(c=>c.id)]);
  function collect(items){for(const o of items){if(o.id)used.add(o.id);if(o.group)collect(o.group)}}
  collect(data.art);
  let i=1;
  while(used.has(base+'-'+i))i++;
  return base+'-'+i;
}
export function retime(data,index,span){
  if(!Number.isInteger(span)||span<1)throw Error('Use a positive whole number of milliseconds.');
  const from=data.cues[index].at, to=data.cues[index+1]?.at??data.duration;
  const delta=span-(to-from);
  if(data.duration+delta>3600000)throw Error('The whole show must fit within one hour.');
  const shift=t=>t<=from?t:t>=to?t+delta:from+Math.round((t-from)*span/(to-from));
  for(const t of Object.values(data.tracks)){
    if(t.period)continue;
    for(let i=0;i<t.keys.length;i+=2){
      t.keys[i]=shift(t.keys[i]);
      if(i && t.keys[i]<=t.keys[i-2])throw Error('Two motion keys would coincide. Use a longer duration.');
    }
  }
  for(const c of data.cues)c.at=shift(c.at);
  for(const area of data.areas||[]){
    if(area.period)continue;
    area.at=shift(area.at);
    if(area.end!==undefined)area.end=shift(area.end);
  }
  data.duration+=delta;
  return shift;
}
export function split(data,index,ms){
  if(data.cues.length>=24)throw Error('This presentation already has 24 cues.');
  const from=data.cues[index].at,to=data.cues[index+1]?.at??data.duration;
  if(to-from<2)throw Error('Lengthen this cue before splitting it.');
  const at=ms>from&&ms<to?ms:Math.floor((from+to)/2);
  data.cues.splice(index+1,0,{id:identify(data,'cue'),at,title:'New cue',body:''});
  return at;
}
export function slotValue(show,source,ms,air){
  if(source===undefined)return 0;
  if(typeof source==='number')return source;
  const [key,factor,bias]=Array.isArray(source)?source:[source,1,0];
  return show.sample(key,ms,air)*factor+bias;
}
export function keyPosition(data,item,at,x,y){
  // Fork each axis before editing it. Another object may share the old track.
  for(const [axis,value] of [['x',x],['y',y]]){
    const src=item[axis]??0;
    const [key,mul,add]=Array.isArray(src)?src:[src,1,0];
    const spec=typeof src==='number'?{keys:[0,src],curve:'smooth'}:data.tracks[key];
    if(spec.period)throw Error('This axis runs on the ambient clock. Move the whole path instead.');
    const keys=spec.keys.map((v,i)=>i%2?v*mul+add:v);
    const pos=keys.findIndex((v,i)=>!(i%2)&&v>=at);
    if(pos<0)keys.push(at,value);
    else if(keys[pos]===at)keys[pos+1]=value;
    else keys.splice(pos,0,at,value);
    let name=key;
    if(typeof src==='number'||!/^pose-[xy]-\d+$/.test(key)||references(data,key)>1)
      name=identify(data,'pose-'+axis);
    data.tracks[name]={...spec,keys};
    item[axis]=name;
  }
}
function references(data,key){
  let count=0;
  function collect(items){
    for(const o of items){
      for(const field of ['x','y','turn','sx','sy','opacity','offset','value']){
        const v=o[field];
        if((Array.isArray(v)?v[0]:v)===key)count++;
      }
      if(o.group)collect(o.group);
    }
  }
  collect(data.art);
  return count;
}
export function position(data,item,at,air,x,y,record){
  if(record)return keyPosition(data,item,at,x,y);
  const show=createShow(data);
  for(const [axis,value] of [['x',x],['y',y]]){
    const src=item[axis]??0;
    if(typeof src==='number')item[axis]=value;
    else {
      const by=value-slotValue(show,src,at,air);
      const [k,f,b]=Array.isArray(src)?src:[src,1,0];
      if(by)item[axis]=[k,f,b+by];
    }
  }
}
export function objectAt(data,path){
  let item={group:data.art};
  for(const index of path.split('/'))item=item.group[index];
  return item;
}
export function insert(data,kind,x=600,y=340){
  const id=identify(data,kind);
  const style={x,y,id};
  const item=kind==='label'?{...style,text:'New label',align:'middle',size:26,weight:600,fill:'#ffffff'}:
    kind==='box'?{...style,group:[
      {path:'M-96 -38H96V38H-96Z',fill:'#133047',stroke:'#68efcf',width:3},
      {text:'New step',y:9,size:25,align:'middle',fill:'#ffffff',weight:600}
    ]}:kind==='flow'?{...style,group:[
      {path:'M-100 0H92',stroke:'#68efcf',width:4,dash:[8,16],offset:id},
      {path:'M100 0L82 -12V12Z',fill:'#68efcf'}
    ]}:null;
  if(!item)throw Error('Unknown diagram object');
  if(kind==='flow')data.tracks[id]={keys:[0,0,900,-24],period:900};
  data.art.push(item);
  return String(data.art.length-1);
}
