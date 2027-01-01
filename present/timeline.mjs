// Editing operates on copies. Only a complete, validated candidate replaces the show.
import {createShow} from './show.mjs';

export function starter(){
  const disc=r=>'M-'+r+' 0a'+r+' '+r+' 0 1 1 '+(r*2)+' 0a'+r+' '+r+' 0 1 1 -'+(r*2)+' 0Z';
  const line=(path,stroke,width=4)=>({path,stroke,width});
  const symbols=[
    [{path:disc(8),x:-23,fill:'mint'},
      line('M-8 -15Q7 0 -8 15M6 -26Q31 0 6 26M20 -34Q52 0 20 34','mint',5)],
    [line('M-78 3H-41M41 3H78','amber'),
      {path:disc(8),x:-41,y:3,fill:'amber'},{path:disc(8),x:41,y:3,fill:'amber'},
      {...line('M0 0H82','amber',6),x:-41,y:3,turn:'switch'}],
    [{opacity:'lit',group:[
      {path:disc(60),fill:'amber',opacity:.1},{path:disc(45),fill:'amber',opacity:.23},
      {path:disc(31),y:-6,fill:'amber'},
      line('M0 -48V-61M-31 -37L-40 -46M31 -37L40 -46M-45 -8H-58M45 -8H58','amber',5)
    ]},line('M-12 30V23C-12 13 -30 11 -30 -8A30 30 0 0 1 30 -8C30 11 12 13 12 23V30ZM-9 40H9','white')]
  ];
  const nodes=[['Sensor','mint'],['Relay','amber'],['Lamp','coral']];
  const art=[
    {path:'M0 0H1200V600H0Z',fill:'sky'},
    line('M85 180H1115M85 550H1115','rule',2),
    line('M214 330H988','rail',6),
    {id:'route',...line('M214 330H988','mint',3),dash:[8,17],offset:'dash'},
    ...nodes.map(([text,color],i)=>({
      id:text.toLowerCase(),x:214+i*387,y:330,
      group:[
        {path:'M-86 -87H86Q108 -87 108 -65V65Q108 87 86 87H-86Q-108 87 -108 65V-65Q-108 -87 -86 -87Z',
          fill:'tile',stroke:color,width:3},
        ...symbols[i],
        {text,align:'middle',y:147,size:34,weight:600,fill:color}
      ]
    })),
    {id:'signal',x:'route-x',y:330,opacity:'visible',group:[
      {path:disc(22),fill:'amber',opacity:'pulse'},
      {path:disc(10),fill:'amber',stroke:'white',width:2}
    ]}
  ];
  return {format:'phasepaint.show/1',title:'A signal travels',duration:9000,
    palette:{sky:['#0e1b31','#11263b'],mint:'#6ff1cf',amber:'#ffcb70',coral:'#ffa398',tile:'#173345',rule:'#33495e',rail:'#36566b',white:'#ffffff'},
    tracks:{
      'route-x':{keys:[0,322,2900,492,3000,492,3500,708,5900,879,9000,879],curve:'smooth'},
      switch:{keys:[0,-31,3000,-31,3450,0],curve:'smooth'},
      visible:{keys:[0,1,2990,0,3500,1,6000,0],curve:'step'},
      lit:{keys:[0,0,5900,0,6250,1],curve:'smooth'},
      dash:{keys:[0,0,1200,-25],period:1200},
      pulse:{keys:[0,.12,800,.5,1600,.12],period:1600,curve:'smooth'}
    },art,
    areas:nodes.map(([text],i)=>({label:'Show the '+text.toLowerCase(),rect:[106+387*i,243,216,174],at:[1100,3450,6500][i]})),
    cues:[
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
  if(!delta)return shift;
  for(const t of Object.values(data.tracks)){
    if(t.period)continue;
    // A linear leg can cross either boundary without a key there. Preserve
    // its value on both sides before stretching the middle of the leg.
    // A step only needs its existing keys. Smooth segments ease as a whole.
    if(!t.curve||t.curve==='linear')for(const at of [from,to]){
      const k=t.keys,i=k.findIndex((ms,j)=>!(j%2)&&ms>=at);
      if(i<=0||k[i]===at||k[i+1]===k[i-1])continue;
      const u=(at-k[i-2])/(k[i]-k[i-2]);
      k.splice(i,0,at,k[i-1]+u*(k[i+1]-k[i-1]));
    }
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
