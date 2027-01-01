// The handout snapshot supplies the desk's colours, edge anchors and route order.
// Only this import step needs the drawing and recording readers.
import {createShow} from './show.mjs';
import {validateDrawing} from '../experiments/materials/studio/reader.mjs';
import {snapshot} from '../experiments/materials/native-host/scene.mjs';
import {openCapture} from '../experiments/materials/host/capture.mjs';

const step = 8000;
const paper = '#fffdf7';
const page = 'M0 0H960V540H0Z';
const round = n => Math.round(n * 1000) / 1000;
const line = points => 'M' + points.map(([x,y]) => round(x)+' '+round(y)).join('L');
const oval = (w,h) => `M0 ${h/2}A${w/2} ${h/2} 0 1 1 ${w} ${h/2}A${w/2} ${h/2} 0 1 1 0 ${h/2}Z`;

function connector({id,path,stroke,angle,mark}, period, track) {
  const [x,y] = path.at(-1);
  const group = [
    {path:line(path),stroke,width:3},
    // atan2 can differ in the last bit across Node and the browser. At
    // this arrow length, 0.001 degree moves a corner by under 0.0003 px.
    {path:'M0 0L-14 -7L-14 7Z',x,y,turn:round(angle*180/Math.PI),fill:stroke}
  ];
  if (mark) {
    if (!Number.isInteger(period)) throw Error('Use whole milliseconds on '+id);
    const times = [0,period];
    if (path.length===3) {
      const length = ([x,y]) => Math.hypot(path[1][0]-x,path[1][1]-y);
      const first = length(path[0]), last = length(path[2]);
      times.splice(1,0,Math.max(1,Math.min(period-1,Math.round(period*first/(first+last)))));
    }
    const axis = i => track({period,keys:path.flatMap((p,j)=>[times[j],p[i]])});
    group.push({x:axis(0),y:axis(1),fill:stroke,stroke:paper,width:2,
      path:'M-7 0A7 7 0 1 1 7 0A7 7 0 1 1 -7 0Z'});
  }
  return {id,group};
}

// A show has single-line text runs and no HTML layout engine. Wrap on words,
// keep authored line breaks, and reduce the type size to fit the label lane.
function label(o,w,h) {
  const pad = o.type==='text'?0:o.type==='ellipse'?w*.14:10;
  const room = w-2*pad;
  const align = o.align==='center'?'middle':o.align;
  const x = align==='middle'?w/2:align==='end'?w-pad:pad;
  const weight = o.size>=30?700:500;
  const paragraphs = o.text.split(/\r\n|[\r\n\u2028\u2029]/);
  if (!o.text.trim()) return [];
  const width = text => Array.from(text).reduce((n,c)=>n+(
    /\s/.test(c) ? .33 : /[iIl.,'!:|]/.test(c) ? .34 : /[a-z0-9]/.test(c) ? .62 : /[A-Z]/.test(c) ? .79 : 1),0);
  for (let size=Math.floor(o.size);size>=10;size--) {
    const lines=[];
    for (const paragraph of paragraphs) {
      let row='';
      for(const token of paragraph.trim().split(/\s+/)) {
        const next=row?row+' '+token:token;
        if(row && width(next)*size>room) { lines.push(row); row=token; }
        else row=next;
      }
      lines.push(row);
    }
    const leading=size*1.16;
    if (lines.length*leading>h || lines.some(s=>s.length>256 || width(s)*size>room)) continue;
    const start=(h-lines.length*leading)/2+size*.92;
    return lines.flatMap((text,i)=>text?[{text,x,y:start+i*leading,size,weight,align,fill:o.stroke}]:[]);
  }
  throw Error('Enlarge the shape or shorten the label on '+o.id);
}

function shape(o,motion) {
  const {id,x,y,w,h,stroke,fill,reading}=o;
  const group=[];
  if(o.type!=='text') group.push({path:o.type==='ellipse'?oval(w,h):`M0 0H${w}V${h}H0Z`,fill,stroke,width:2.5});
  const band=reading?Math.max(18,Math.min(42,h*.43)):0;
  group.push(...label(o,w,h-band));
  if(reading) {
    const {value,signal}=reading;
    const binding=motion.get(signal);
    const text=binding?'{} '+signal:value===null?'Unavailable':value+' '+signal;
    const width=Math.max(126,o.type==='ellipse'?w*.72:w-8);
    const cx=Math.max(width/2,Math.min(960-width/2,x+w/2))-x;
    const length=binding?binding.digits+1+signal.length:text.length;
    const size=Math.min(24,band*.68,width/(length*.68));
    if(width>w-8) group.push({x:cx-width/2,y:h-band,path:`M0 0H${width}V${band}H0Z`,fill:paper});
    group.push({text,...(binding?{value:binding.track}:{}),x:cx,y:h-band/2+size*.34,size,weight:700,align:'middle',fill:value===null?'#922b1e':stroke});
  }
  return {id,x,y,group};
}

export function fromDrawing(drawing,capture=null,{replay=false}={}) {
  validateDrawing(drawing);
  const run=capture===null?null:openCapture(capture);
  if(replay && !run)throw Error('Choose a recording to replay.');
  const signals=run?.at(run.atMs);
  const duration=replay?Math.max(1000*drawing.cues.length,run.durationMs):step*drawing.cues.length;
  const cueTime=i=>Math.floor(i*duration/drawing.cues.length);
  const tracks={};
  let count=0;
  function track(spec) {
    if(++count>256) throw Error('Too many moving marks for a show');
    const name='t-'+count;
    tracks[name]=spec;
    return name;
  }
  const sources=[...drawing.items,...drawing.cues.flatMap(c=>c.items)];
  for(const item of [...drawing.cues,...sources]) {
    if(item.id.length>48) throw Error('Shorten the ID to 48 characters: '+item.id);
  }
  // One track per *bound* signal. Include only changes at their recorded
  // times. Never turn a missing sample into a numeric zero.
  const motion=new Map();
  if(replay){
    const used=new Set(sources.filter(o=>o.binding).map(o=>o.binding.signal));
    if(!used.size)throw Error('The drawing has no recorded-data bindings.');
    for(const name of used)motion.set(name,{keys:[],digits:1});
    for(let ms=0;ms<=run.durationMs;ms+=run.step){
      const row=run.at(ms);
      for(const [name,binding] of motion){
        const value=row[name]?.value;
        if(!Number.isInteger(value) || value>1000000)throw Error('Check the '+name+' count at '+ms+' ms. Try the saved reading instead.');
        if(binding.keys.at(-1)!==value)binding.keys.push(ms,value);
        binding.digits=Math.max(binding.digits,String(value).length);
      }
    }
    for(const binding of motion.values())binding.track=track({curve:'step',keys:binding.keys});
  }
  const periods=new Map(sources.filter(o=>o.type==='link').map(o=>[o.id,o.period]));
  const layers={link:[],shape:[],ink:[]};
  const cues=drawing.cues.map((cue,i)=>{
    const scene=snapshot(drawing,cue.id,0,signals);
    const at=cueTime(i);
    const opacity=drawing.cues.length===1 || !cue.items.length ? 1 : track({curve:'step',keys:[
      ...(i?[0,0]:[]),at,1,...(i+1<drawing.cues.length?[cueTime(i+1),0]:[])
    ]});
    // Each scene begins with the same shared layer. Emit it just once.
    for(let j=i?drawing.items.length:0;j<scene.items.length;j++) {
      const o=scene.items[j];
      const art=o.type==='ink'?{id:o.id,path:line(o.points),stroke:o.stroke,width:o.width}:
        o.type==='link'?connector(o,periods.get(o.id),track):shape(o,motion);
      if(j>=drawing.items.length) art.opacity=opacity;
      layers[o.type==='link'?'link':o.type==='ink'?'ink':'shape'].push(art);
    }
    if(cue.title.length>60 || cue.caption.length>180) throw Error('Shorten the title or caption on '+cue.id);
    return {id:cue.id,at,title:cue.title||cue.id,body:cue.caption};
  });
  if(drawing.title.length>80) throw Error('Shorten the drawing title to 80 characters');
  const show={format:'phasepaint.show/1',title:drawing.title.trim()||drawing.id,duration,
    palette:{},tracks,cues,art:[
      {path:'M0 0H1200V600H0Z',fill:'#12252c'},
      {x:230.4,y:160,sx:.77,sy:.77,clip:page,
        group:[{path:page,fill:paper},...layers.link,...layers.shape,...layers.ink]}
    ]};
  if(replay){
    const pointer=track({keys:run.durationMs?[0,0,run.durationMs,1]:[0,0]});
    const unit=run.durationMs<=1000000?1:1000;
    const clock=track({keys:run.durationMs?[0,0,run.durationMs,run.durationMs/unit]:[0,0]});
    show.art.push({note:true,group:[
      {text:'Recording',x:1125,y:51,size:21,align:'end',fill:'#91ccbd'},
      {text:unit===1?'{} ms':'≈ {} s',x:1125,y:96,size:34,weight:600,align:'end',fill:'#fffdf7',value:clock},
      {path:'M852 123H1125',stroke:'#507072',width:5},
      {path:'M0 0H273',x:852,y:123,sx:pointer,stroke:'#86efce',width:5},
      {path:'M-8 0a8 8 0 1 1 16 0a8 8 0 1 1 -16 0Z',x:[pointer,273,852],y:123,fill:'#86efce'}
    ]});
    if(run.durationMs)show.areas=[
      {label:'Inspect the saved reading',rect:[832,19,310,78],at:run.atMs},
      {label:'Scrub the recorded data',rect:[852,98,273,50],axis:'x',at:0,end:run.durationMs}
    ];
  }
  createShow(show);
  return show;
}
