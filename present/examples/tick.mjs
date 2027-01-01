// The presentation clock is deliberately stretched. One presentation ms
// is one 1/3600 s event tick. No rounding of a policy boundary is needed.
import assert from 'node:assert/strict';
import {recompute} from '../../experiments/materials/event/cases.mjs';
import {createShow} from '../show.mjs';

const initial={rate:60,bad:1,limit:2,outage:true,classified:true,shared:true};
const edits=[{outage:false},{classified:false},{limit:3},{outage:true},{classified:true,limit:2}];
const runs=[0,1].map(offset=>recompute(initial,edits.map((patch,i)=>({tick:14400+i*1800+offset,patch}))));
const [a,b]=runs.map(run=>new Map(run.events.filter(e=>e.kind==='ack'||e.kind==='dead').map(e=>[e.id,e])));
const delays=runs.map(run=>{
  const map=new Map();
  for(const e of run.events)if(e.kind==='delay'){
    if(!map.has(e.id))map.set(e.id,[]);
    map.get(e.id).push(e.tick);
  }
  return map;
});
const duration=runs[0].finish;
assert.equal(duration,runs[1].finish);
assert.equal(a.size,780);
assert.equal(b.size,a.size);

// The optional article inspector keeps a row for each envelope in reading
// order. The editable show can be used without the inspector or this table.
export const receipts=Array.from({length:780},(_,i)=>{
  const id=i<600?i+1:'B'+(i-599);
  const first=a.get(id),second=b.get(id);
  assert.equal(first.kind,second.kind);
  const row=[first.tick,second.tick,first.kind==='ack'];
  if(delays.some(map=>map.has(id)))row.push(...delays.map(map=>map.get(id)??[]));
  return row;
});
const palette={
  desk:['#162947','#11223f','#0d1930'],panel:'#0f1d36',paper:'#f3f6ff',muted:'#b1c6df',
  grid:'#354d70',quiet:'#496889',gold:'#ffc268',aqua:'#60efcf',
};
const ink=(path,fill,props)=>({path,fill,...props});
const line=(path,stroke,width=2,props)=>ink(path,'none',{stroke,width,...props});
const type=(text,x,y,size,fill='paper',props)=>({text,x,y,size,fill,...props});
const rect=(x,y,w,h)=>'M'+x+' '+y+'h'+w+'v'+h+'h-'+w+'Z';
// Wind the triangular flap against the rectangle. Closing it returns to
// (1,1) so the next glyph starts 17 units to the right and one up.
const glyph='h14v10h-14Zm1 1l6 5 6-5Z';
const envelope=(x,y)=>'M'+x+' '+y+glyph;
// Same two-row timeline for the talk and for an inspected envelope. The
// article swaps just this small layer, leaving all 780 envelopes mounted.
export function journey(index,row,duration){
  const position=t=>+(200+830*t/duration).toFixed(3);
  const dot='M-9 0a9 9 0 1 0 18 0a9 9 0 1 0 -18 0Z';
  const born=index<600?index*60:7200+(index-600)*120;
  const start=position(born);
  const tracks={};
  const label=index<600?String(index+1):'B'+(index-599);
  const art=[{id:'letter',text:'Letter '+label,x:42,y:466,size:21,weight:700}];
  for(const i of [0,1]){
    const y=512+i*49,finish=position(row[i]),color=i?'gold':'paper';
    const stops=[...(row[i+3]||[]),row[i]];
    const draw='draw-'+i;
    tracks[draw]={keys:born?[0,0,born,0,row[i],1]:[0,0,row[i],1]};
    art.push({id:'route-'+i,group:[
      {path:'M'+start+' '+y+'H'+finish,stroke:color,width:6,opacity:.22},
      {x:start,y,sx:draw,group:[{path:'M0 0H'+(finish-start).toFixed(3),stroke:color,width:6}]},
      ...stops.map((t,j)=>{
        const key='stop-'+i+'-'+j;
        tracks[key]={curve:'step',keys:[0,0,t,1]};
        return {x:position(t),y,group:[
          {path:dot,fill:'panel',stroke:color,width:2},
          {opacity:key,group:[
            {path:dot,fill:color},
            {path:row[2]&&t===row[i]?'M-4 0L-1 3L5-4':'M-3-3L3 3M3-3L-3 3',stroke:'panel',width:2.4},
          ]},
        ]};
      }),
      {text:(row[i]/3600).toFixed(3)+' s',x:1160,y:y+7,size:20,weight:700,align:'end',fill:color,note:true},
    ]});
  }
  return {art,tracks};
}
const focus=journey(200,receipts[200],duration);
const tracks={clock:{keys:[0,200,duration,1030]},...focus.tracks};
const step=(name,t)=>{
  tracks[name]={curve:'step',keys:[0,0,t,1]};
  return name;
};
const grid=[],changes=[],later=[],sooner=[];
for(let r=0;r<13;r++){
  const y=178+r*17+(r>=10?13:0);
  for(let col=0;col<60;col++){
    const i=60*r+col,x=85+col*18;
    const [first,second]=receipts[i];
    if(first===second)continue;
    const at=Math.min(first,second);
    const key='letter-'+(i+1);
    (first<second?later:sooner).push(at);
    changes.push(ink(envelope(x,y),first<second?'gold':'aqua',{id:key,opacity:step(key,at)}));
  }
  // Use one clipped sweep for each row. The front crosses the centre
  // of each envelope at its arrival. Only the decision marks are steps.
  const key='row-'+r,spacing=r<10?60:120;
  const start=r<10?r*3600:7200+(r-10)*7200;
  tracks[key]={keys:[Math.max(0,start-spacing/2),start?0:9,start+spacing*59.5,1080]};
  grid.push({clip:envelope(85,y)+('m17-1'+glyph).repeat(59),group:[
    ink(rect(83,y,1080,10),'grid'),ink(rect(-997,y,1080,10),'quiet',{x:key}),
  ]});
}
for(const [name,events] of [['later',later],['sooner',sooner]]){
  const keys=[0,0];
  events.sort((a,b)=>a-b).forEach((t,i)=>{
    if(keys.at(-2)===t)keys[keys.length-1]=i+1;
    else keys.push(t,i+1);
  });
  tracks[name]={curve:'step',keys};
}
const art=[
  ink('M0 0H1200V600H0Z','desk'),
  line('M770 32V134M954 32V134M43 154H1157M85 351H1161','grid'),
  ...['later','sooner'].map((name,i)=>({x:862+i*196,y:0,group:[
    type('{}',0,91,67,i?'aqua':'gold',{id:'count-'+name,value:name,weight:700,align:'middle'}),
    type(name,0,126,24,'paper',{weight:600,align:'middle'}),
  ]})),
  type('A',43,270,26,'muted',{weight:700}),type('B',43,389,26,'muted',{weight:700}),
  {id:'mail',group:grid},
  {id:'changed',group:changes},
  // The two outliers are in the same column, one row apart.
  line(rect(442,226,20,16),'gold',1.8,{note:true}),
  line(rect(442,243,20,16),'aqua',1.8,{note:true}),
  ink('M0 428H1200V600H0Z','panel'),
  type('First run',42,519,21,'muted'),type('1 tick later',42,568,21,'muted'),
  ...[0,2,4,6,8,10].map(s=>({x:+(200+830*s*3600/duration).toFixed(3),group:[
    type(s+' s',0,465,19,'muted',{align:'middle'}),
    line('M0 482V578','grid',1.5),
  ]})),
  line('M200 512H1030M200 561H1030','grid'),
  {id:'journey',group:focus.art},
  {x:'clock',id:'cursor',group:[
    line('M0 481V580','aqua',2,{opacity:.8}),
    ink('M-6 477H6L0 485Z','aqua'),
  ]},
];
const cues=[
  ['start',0,'Two queues share five workers','Queue A sends 60 letters a second. Each blue envelope brightens as the letter arrives.'],
  ['second',7200,'Queue B joins in','The lower rows fill half as fast. Gold means a later finish in the second run. Mint means an earlier one.'],
  ['arrive',12000,'Follow letter 201','It joins queue A. The first run turns off the outage at four seconds. The second waits one more tick.'],
  ['split',14400,'The first difference','The first run delivers letter 201. In the second the service is still down, so the worker schedules a retry.'],
  ['edit',14401,'One tick later','Both services are back. Letter 201 must still wait for its retry. One tick is about 0.278 milliseconds.'],
  ['early',19800,'A lucky letter','The second run delivers letter 261 just before the outage returns. In the first run the same letter has to wait.'],
  ['retry',20820,'The second attempt fails','Letter 201 hits the next outage. The limit has risen to three attempts, so it gets another chance.'],
  ['spread',21720,'More letters wait','The workers have more retries to handle. Gold envelopes show where a letter finished sooner in the first run.'],
  ['arrived',30180,'Letter 201 arrives','Originally delivered at four seconds, it now takes two retries and arrives more than four seconds later.'],
  ['end',36000,'The same finish','Both runs end at tick 38,460. Each delivers 720 letters and sets 60 aside. Every letter keeps its outcome.'],
].map(([id,at,title,body],i)=>({id,at,title,body,
  label:['Queue A','Queue B','201','Split','+1 tick','261','Retry','Delay','Arrival','Finish'][i]}));
cues[0].notes='The talk runs at one presentation millisecond per simulation tick, 3.6 times slower than the model. The two clocks in the drawing show simulated seconds.';
export const tick={
  format:'phasepaint.show/1',title:'220 letters took longer',duration,palette,tracks,cues,art,
  areas:[
    {label:'Inspect the second of the two decisions',rect:[72,166,1096,180],at:14401},
    {label:'Scrub the two timelines',rect:[200,476,830,110],axis:'x',at:0,end:duration},
    {label:'See the first split at four seconds',rect:[428,216,49,26],at:14400},
    {label:'See letter 261 finish sooner',rect:[428,243,49,29],at:19800},
  ],
};
createShow(tick);
