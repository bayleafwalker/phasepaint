// North Mole comes from the same LFB1 program as the native player.
// Convert three disjoint moving regions into held paint over a fixed plate.
// Only the authoring step needs Blood. The output is an ordinary show.
import {readFileSync,writeFileSync} from 'node:fs';
import {gunzipSync} from 'node:zlib';
import {pathToFileURL} from 'node:url';
import {openProgram} from '../../experiments/living/lifeblood/program.mjs';
import {createShow} from '../show.mjs';

const read=name=>readFileSync(new URL('../../experiments/living/lifeblood/'+name,import.meta.url));
export const reference=await openProgram(read('life.wasm'),gunzipSync(read('programs/north-mole.qfp.gz')));
const {width,height,hz}=reference;
if(width!==96 || height!==48 || hz!==144)throw Error('Expected the North Mole 144 Hz edition');
const duration=20000,loop=4000;
const palette={
  ground:['#172344','#101e37','#0f1a30'],panel:'#0f1b33',white:'#f7f8ff',
  gold:'#ffce77',mint:'#71f0d7',soft:'#b2c3dd',rail:'#344563',base:'#243757'
};
const tracks={};
const path=(d,fill,other={})=>({path:d,fill,...other});
const line=(d,stroke,width=2,other={})=>path(d,'none',{stroke,width,...other});
const text=(label,x,y,size,fill='white',other={})=>({text:label,x,y,size,fill,weight:600,...other});
const box=(x,y,w,h)=>'M'+x+' '+y+'h'+w+'v'+h+'h-'+w+'Z';
const clock=(sample)=>Math.ceil(1000*sample/hz);
const sample=t=>new Uint32Array(reference.draw(t).slice().buffer);
const ground=sample(0);

// Preserve the layer colours for editing. Coalesce each horizontal run once.
function strokes(pixels,[x,y,w,h],difference=false){
  const paths=new Map();
  for(let row=y;row<y+h;row++){
    for(let start=x;start<x+w;){
      const offset=row*width+start,ink=pixels[offset];
      if(difference && ground[offset]===ink){start++;continue}
      let end=start+1;
      while(end<x+w && pixels[row*width+end]===ink &&
        (!difference || ground[row*width+end]!==ink))end++;
      if(ink>>>24!==255)throw Error('Expected opaque paint');
      const hex=[0,8,16].map(k=>((ink>>>k)&255).toString(16).padStart(2,'0')).join('');
      const name='ink-'+hex;
      palette[name]='#'+hex;
      paths.set(name,(paths.get(name)||'')+box(start,row,end-start,1));
      start=end;
    }
  }
  return [...paths].map(([fill,d])=>path(d,fill));
}
function change(keys,t,value){
  if(!keys.length || keys.at(-1)!==value)keys.push(t,value);
}
function held(name,keys,period){
  tracks[name]={curve:'step',keys,...(period?{period}:{})};
  return name;
}
// Derive a set of small reusable differences and a visibility track for each.
// Rational sample boundaries snap forward to the first whole millisecond.
function moving(id,rect,stride,period){
  const poses=new Map(),sequence=[];
  for(let t=0;t<=(period??duration)*hz/1000;t+=stride){
    const group=strokes(sample(t),rect,true);
    const signature=JSON.stringify(group);
    if(!poses.has(signature))poses.set(signature,{group,keys:[]});
    sequence.push([clock(t),poses.get(signature)]);
  }
  const layers=[];
  for(const pose of poses.values()){
    if(!pose.group.length)continue;
    for(const [ms,p] of sequence)change(pose.keys,ms,+(p===pose));
    layers.push({opacity:held(id+'-'+layers.length,pose.keys,period),group:pose.group});
  }
  return {id,group:layers};
}
const lamp=moving('lamp',[68,8,9,4],72);
const flag=moving('signal',[52,17,14,12],120);
const water=moving('glints',[0,30,51,17],12,loop);
const plate=strokes(ground,[0,0,width,height]);
const cut=[66,6,13,7];
const light=structuredClone(lamp);
delete light.id;
const flash=[];
for(let i=0;i<=duration*hz/1000;i++)
  change(flash,clock(i),+reference.events(i).includes('passing-light'));
held('passing',flash);
tracks.time={keys:[0,0,duration,1]};
tracks.wave={keys:[0,0,loop,1],period:loop};

function rail(id,title,x,y,unit,n,fill,track){
  const width=296;
  const ticks=Array.from({length:n-1},(_,i)=>'M'+(x+width*(i+1)/n)+' '+(y-7)+'v14').join('');
  return {id,group:[
    text(title,x,y-35,22,'white'),text(unit,x+width,y-35,18,fill,{align:'end'}),
    line('M'+x+' '+y+'h'+width,'rail',7),
    line(ticks,'soft',2),
    line('M0 0h'+width,fill,6,{x,y,sx:track}),
    path('M-10 0a10 10 0 1 1 20 0a10 10 0 1 1 -20 0Z',fill,{x:[track,width,x],y,stroke:'panel',width:3}),
  ]};
}
export const mole={
  format:'phasepaint.show/1',title:'Two clocks at North Mole',duration,palette,tracks,
  art:[
    path('M0 0H1200V600H0Z','ground'),
    path(box(824,22,350,556),'panel'),
    {id:'painting',x:40,y:164,sx:8,sy:8,crisp:true,group:[...plate,lamp,flag,water]},
    {note:true,group:[
      line(box(565,211,110,60),'gold',2),
      line('M675 241H740L796 178H840','gold',2,{dash:[5,6]}),
      text('NORTH MOLE',40,579,16,'soft',{weight:700}),
      text('96 × 48 pixels',808,579,17,'soft',{align:'end'})
    ]},
    {id:'detail',crisp:true,x:856,y:90,group:[
      {sx:22,sy:22,group:[
        {x:-cut[0],y:-cut[1],group:[...strokes(ground,cut),light]}
      ]}
    ]},
    text('Lantern room',848,64,23),
    text('× 2.75',1144,64,18,'soft',{align:'end'}),
    {id:'window',x:849,y:277,group:[
      path('M0 -7h13v13H0Z','rail'),
      text('Passing light',26,6,19,'soft'),
      {opacity:'passing',group:[
        path('M-5 -12h23v23H-5Z','gold',{opacity:.32}),
        path('M0 -7h13v13H0Z','gold'),
        text('Passing light',26,6,19,'gold')
      ]},
      text('83 ms',295,6,18,'soft',{align:'end'})
    ]},
    line('M849 310H1145','base',1.5),
    rail('lamp-control','Beam & flag',849,397,'4 turns',4,'gold','time'),
    rail('sea-control','Water',849,508,'3 ripples',3,'mint','wave'),
    text('Drag either track',997,554,17,'soft',{align:'middle',note:true})
  ],
  areas:[
    {label:'Inspect the passing light',at:17014,rect:[838,76,320,221]},
    {label:'See the light in the lantern',at:2014,rect:[559,207,122,70]},
    {label:'Inspect the folded flag',at:11800,rect:[448,288,109,91]},
    {label:'Drag the beam and flag',at:0,end:duration,axis:'x',rect:[849,367,296,60]},
    {label:'Drag the water separately',at:0,end:loop-1,period:loop,axis:'x',rect:[849,478,296,60]}
  ],
  cues:[
    {id:'pair',at:0,label:'Two clocks',title:'Two clocks at North Mole',
      body:'The beam turns once in five seconds. The sea repeats in just over a second. Watch where they meet.',
      notes:'The painting is 96 by 48 pixels. The inset enlarges the actual lantern panes. The two tracks below it cover different spans of time.'},
    {id:'hold',at:5000,label:'Hold a wave',title:'Hold the sea still',
      body:'Drag the mint track. The glints stop wherever you leave them. The beam keeps its own time.',
      notes:'The water runs three turns in four seconds. Use the wind button to restart it. Dragging the gold track moves just the explanation.'},
    {id:'turn',at:10000,label:'Flag & lamp',title:'One turn, two movements',
      body:'The flag folds as the lamp sweeps past. They share a clock, even though each has a different rhythm.',
      notes:'The lamp has ten time slots per turn. The flag has six, and several successive slots hold the same pose. Select the flag to see it folded.'},
    {id:'blink',at:15000,label:'Light signal',title:'Catch a passing light',
      body:'The signal lasts only a twelfth of a second. Select the lantern to land inside that moment.',
      notes:'The source marks passing-light from two fifths to five twelfths of a turn, twelve samples at 144 Hz. Advance in single milliseconds to find the edge.'}
  ]
};
createShow(mole);
if(process.argv[1] && pathToFileURL(process.argv[1]).href===import.meta.url)
  writeFileSync(new URL('mole.json',import.meta.url),JSON.stringify(mole)+'\n');
