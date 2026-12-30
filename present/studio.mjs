import {areaEditor} from './areas.mjs';
import {createShow} from './show.mjs';
import {starter,retime,split,position,slotValue,objectAt,insert,identify} from './timeline.mjs';
export {starter};

if(!document.getElementById('studio-style')){
  const link=document.createElement('link');
  link.id='studio-style';link.rel='stylesheet';link.href=new URL('./studio.css',import.meta.url);
  document.head.append(link);
}
const round=n=>Math.round(n*10)/10;
const here=state=>Math.floor(state.ms);

// The editor lives only on the author page. History holds validated snapshots,
// including the original show. The player never depends on it.
export function studio(side,{root,read,view,update,notify,history}){
  let tab='script',selected='',record=false,lastCue=-1,busy=false,drag;
  const {undo,redo}=history;
  const signal=new AbortController();
  const on=(node,type,fn)=>node.addEventListener(type,fn,{signal:signal.signal});
  side.innerHTML=`<header><strong>Edit presentation</strong>
    <div><button id="undo" aria-label="Undo" title="Undo"><svg viewBox="0 0 24 24"><path d="M3 9h11a6 6 0 0 1 0 12h-2M9 3L3 9l6 6"/></svg></button>
    <button id="redo" aria-label="Redo" title="Redo"><svg viewBox="0 0 24 24"><path d="M21 9H10a6 6 0 0 0 0 12h2M15 3l6 6-6 6"/></svg></button></div>
    </header><div class="tabs">
    <button data-tab="script">Cues</button><button data-tab="art">Objects</button>
    <button data-tab="areas">Areas</button><button data-tab="style">Colour</button><button data-tab="raw">JSON</button>
    </div><div class="fields"></div><p role="status" class="warning" hidden></p>`;
  const el=q=>side.querySelector(q);
  const fields=el('.fields');
  function report(e){
    el('.warning').hidden=!e;
    if(e)el('.warning').textContent=e.message;
  }
  function status(){
    el('#undo').disabled=!undo.length;el('#redo').disabled=!redo.length;
  }
  function snapshot(){return {data:read(),at:here(view().state()),selected}}
  function apply(next,at,refresh=true){
    busy=true;
    try{
      const data=next.data;
      createShow(data);
      selected=next.selected;
      update(data,Math.min(data.duration,at));
      report(null);
      if(refresh)render();
      else{status();decorate()}
    }finally{busy=false}
  }
  function travel(from,to){
    if(!from.length)return;
    const prev=snapshot(), next=from.pop();
    to.push(prev);
    apply(next,next.at);
  }
  function edit(fn,refresh=true){
    const prev=snapshot(),data=structuredClone(read());
    const state=view().state();
    const next={data,selected,at:here(state)};
    try{
      fn(data,next,state);
      createShow(data);
      undo.push(prev);
      if(undo.length>32)undo.shift();
      redo.length=0;
      apply(next,next.at,refresh);
    }catch(e){report(e)}
  }
  function make(tag,content,parent=fields){
    const node=document.createElement(tag);
    if(content!==undefined)node.textContent=content;
    parent.append(node);return node;
  }
  function row(){const r=make('div');r.className='pair';return r}
  function action(label,fn,parent=fields){
    const b=make('button',label,parent);
    b.type='button';b.onclick=fn;
    return b;
  }
  function field(label,value,save,{kind='text',max,parent=fields,live=false}={}){
    const box=make('label',label,parent);
    const input=make(kind==='area'?'textarea':'input',undefined,box);
    if(kind!=='area')input.type=kind;
    if(kind==='number')input.step='any';
    if(max)input.maxLength=max;
    input.value=value;
    input.onfocus=()=>view().pause();
    input.onchange=()=>{
      if(kind==='number'&&!Number.isFinite(input.valueAsNumber))return report(Error('Enter a number.'));
      save(kind==='number'?input.valueAsNumber:input.value);
    };
    if(live)input.oninput=live;
    return input;
  }
  const state=()=>view().state();
  function script(){
    const d=read(),i=state().active,c=d.cues[i],to=d.cues[i+1]?.at??d.duration;
    field('Presentation name',d.title,v=>edit(o=>{o.title=v},false),{max:80});
    const nav=row();
    action('‹',()=>view().jump(i-1),nav).disabled=!i;
    make('strong','Cue '+(i+1)+' of '+d.cues.length,nav);
    action('›',()=>view().jump(i+1),nav).disabled=i===d.cues.length-1;
    function bind(label,k,max,kind){
      return field(label,c[k]||'',v=>edit(o=>{o.cues[i][k]=v},false),{max,kind});
    }
    bind('Heading','title',60);
    bind('Caption','body',180,'area');
    const line=row();
    field('Short label',c.label||'',v=>edit(o=>{o.cues[i].label=v},false),{max:24,parent:line});
    field('Duration (ms)',to-c.at,v=>edit((o,n)=>{n.at=retime(o,i,v)(n.at)}),{kind:'number',parent:line});
    bind('Speaker notes','notes',2000,'area');
    const actions=row();
    action('Split cue',()=>edit((o,n)=>{n.at=split(o,i,n.at)}),actions);
    action('Remove cue',()=>edit(o=>{
      o.cues.splice(i,1);
      o.cues[0].at=0;
    }),actions).disabled=d.cues.length<2;
    make('p','Split at the playhead, or at the midpoint when parked at the start. Changing duration moves the motion keys too.');
  }
  function walk(items,container,prefix,visit){
    const nodes=[...container.children].filter(n=>n.localName!=='defs'&&!n.hasAttribute('data-inspect'));
    items.forEach((item,i)=>{
      const path=prefix+i, node=nodes[i];
      if(!node)return;
      if(item.id||item.text!==undefined)visit(item,node,path);
      if(item.group)walk(item.group,node,path+'/',visit);
    });
  }
  const areas=areaEditor({read,view,edit,make,row,action,field,render,report});
  function decorate(){
    areas.decorate(tab==='areas');
    walk(read().art,view().scene.svg,'',(item,node,path)=>{
      node.dataset.edit=path;
      node.toggleAttribute('data-selected',path===selected&&tab==='art');
    });
  }
  function current(){
    return selected?objectAt(read(),selected):null;
  }
  function diagram(){
    const actions=row();
    for(const [kind,title] of [['label','+ Label'],['box','+ Box'],['flow','+ Flow']])
      action(title,()=>edit((o,n)=>{n.selected=insert(o,kind)}),actions);
    const label=make('label','Selected object');
    const pick=make('select',undefined,label);
    pick.add(new Option('Choose on the diagram…',''));
    const items=new Map();
    walk(read().art,view().scene.svg,'',(o,node,path)=>{
      pick.add(new Option(o.id||o.text||'(blank label)',path));
      items.set(path,o);
    });
    if(!items.has(selected))selected='';
    pick.value=selected;
    pick.onchange=()=>{selected=pick.value;render()};
    if(!selected){
      make('p','Select a label or named object in the drawing. Drag to move it. To animate, move the playhead and turn on Record position.');
      return;
    }
    const o=current();
    const change=(k,v)=>edit(d=>{objectAt(d,selected)[k]=v},false);
    if(o.text!==undefined){
      field('Text',o.text,v=>change('text',v),{max:256});
      field('Type size',o.size??20,v=>change('size',v),{kind:'number'});
    }
    const labelBox=make('label');
    labelBox.className='switch';
    const checkbox=make('input',undefined,labelBox);
    checkbox.type='checkbox';checkbox.checked=record;
    checkbox.onchange=()=>{record=checkbox.checked;render()};
    labelBox.append('Record position');
    const coords=row();
    const set=()=>edit((d,n,s)=>position(d,objectAt(d,selected),n.at,s.air,x.valueAsNumber,y.valueAsNumber,record));
    const x=field('X',0,set,{kind:'number',parent:coords});
    const y=field('Y',0,set,{kind:'number',parent:coords});
    x.id='pose-x';y.id='pose-y';
    const marker=make('p');
    marker.id='marker';
    if(record){
      action('Key this position',set);
      make('p','Set a first position, scrub, then drag to set another. The first key starts at zero.');
    }else make('p','Dragging shifts the entire motion path. Select a parent group to move its parts together.');
    const parent=selected.includes('/')?selected.slice(0,selected.lastIndexOf('/')):'';
    if(parent&&items.has(parent))action('Select parent',()=>{selected=parent;render()});
    const last=row();
    action('Duplicate',()=>edit((d,n)=>{
      const src=objectAt(d,selected);
      const copy=structuredClone(src);
      function rename(o){delete o.id;o.group?.forEach(rename)}
      rename(copy);
      copy.id=identify(d,'copy');
      const group=parent?objectAt(d,parent).group:d.art;
      group.push(copy);
      n.selected=(parent?parent+'/':'')+(group.length-1);
      const px=copy.x??0;
      copy.x=typeof px==='number'?px+24:typeof px==='string'?[px,1,24]:[px[0],px[1],px[2]+24];
    }),last);
    action('Remove',()=>edit((d,n)=>{
      const group=parent?objectAt(d,parent).group:d.art;
      group.splice(Number(selected.split('/').pop()),1);
      n.selected='';
    }),last);
    showPosition(state());
  }
  let preview;
  function showPosition(s){
    if(!el('#marker'))return;
    if(!preview)preview=createShow(read());
    const o=current();
    for(const axis of ['x','y']){
      const input=el('#pose-'+axis);
      if(document.activeElement!==input)input.value=round(slotValue(preview,o[axis],s.ms,s.air));
    }
    el('#marker').textContent=(record?'Record at ':'Position at ')+here(s)+' ms';
  }
  function style(){
    make('p','Change a shared colour once to update every cue.');
    const colors=make('div');
    colors.className='swatches';
    for(const [key,value] of Object.entries(read().palette)){
      const line=make('div',undefined,colors);
      make('span',key,line);
      const gradient=Array.isArray(value);
      (gradient?value:[value]).forEach((v,i)=>{
        const input=make('input',undefined,line);
        input.type='color';input.value=v;
        input.setAttribute('aria-label',key+(gradient?' stop '+(i+1):''));
        input.onchange=()=>edit(o=>{
          if(gradient)o.palette[key][i]=input.value;
          else o.palette[key]=input.value;
        },false);
      });
    }
    if(!colors.children.length)make('p','This drawing uses direct colour values. Edit them in JSON.');
  }
  function raw(){
    const code=make('textarea');
    code.setAttribute('aria-label','Show JSON');
    code.value=JSON.stringify(read(),null,2);code.spellcheck=false;code.className='source';
    action('Apply JSON',()=>{
      try{
        const data=JSON.parse(code.value);
        createShow(data);edit((o,n)=>{n.data=data;n.selected=''});
      }catch(e){report(e)}
    });
    const spec=document.getElementById('format');
    if(spec){
      const details=make('details');
      make('summary','Format reference',details);
      make('pre',spec.textContent,details).style.whiteSpace='pre-wrap';
    }else{
      const link=make('a','Format reference');
      link.href='./FORMAT.md';link.target='_blank';link.rel='noopener';
    }
    make('p','Apply changes before switching tabs. An invalid show leaves the current presentation intact.');
  }
  function render(){
    preview=null;
    lastCue=state().active;
    fields.replaceChildren();
    for(const b of side.querySelectorAll('[data-tab]'))b.setAttribute('aria-pressed',b.dataset.tab===tab);
    status();decorate();
    ({script,art:diagram,areas:areas.form,style,raw})[tab]();
  }
  for(const b of side.querySelectorAll('[data-tab]'))b.onclick=()=>{
    view().pause();areas.cancel();tab=b.dataset.tab;report(null);render();
  };
  el('#undo').onclick=()=>travel(undo,redo);
  el('#redo').onclick=()=>travel(redo,undo);
  on(document,'keydown',e=>{
    if((e.metaKey||e.ctrlKey)&&e.key.toLowerCase()==='z'&&!e.target.matches('input,textarea,select')&&!document.querySelector('dialog[open]')){
      e.preventDefault();if(e.shiftKey)travel(redo,undo);else travel(undo,redo);
    }
  });
  on(root,'pointerdown',e=>{
    if(e.button!==0||root.classList.contains('theatre'))return;
    if(tab==='areas')return areas.down(e);
    const node=e.target.closest('[data-edit]');
    if(!node)return;
    view().pause();
    selected=node.dataset.edit;tab='art';render();
    const o=current(),show=createShow(read()),s=state();
    const inverse=node.parentNode.getScreenCTM()?.inverse();
    if(!inverse||!Number.isFinite(inverse.a))return;
    const point=e=>new DOMPoint(e.clientX,e.clientY).matrixTransform(inverse);
    const start=point(e),original=node.getAttribute('transform');
    drag={node,point,start,original,id:e.pointerId,x:slotValue(show,o.x,s.ms,s.air),y:slotValue(show,o.y,s.ms,s.air)};
    view().hold(true);
    root.setPointerCapture(e.pointerId);
    e.preventDefault();
  });
  on(root,'pointermove',e=>{
    if(tab==='areas')return areas.move(e);
    if(!drag||drag.id!==e.pointerId)return;
    const {node,point,start,original}=drag;
    const now=point(e),dx=now.x-start.x,dy=now.y-start.y;
    if(Math.hypot(dx,dy)<1&&!drag.moved)return;
    drag.moved=true;drag.dx=dx;drag.dy=dy;
    node.setAttribute('transform','translate('+dx+' '+dy+') '+(original||''));
    el('#pose-x').value=round(drag.x+dx);
    el('#pose-y').value=round(drag.y+dy);
  });
  function drop(e){
    if(tab==='areas')return areas.up(e);
    if(!drag||drag.id!==e.pointerId)return;
    const {node,original,moved,x,y,dx,dy}=drag;drag=null;
    view().hold(false);
    if(original===null)node.removeAttribute('transform');else node.setAttribute('transform',original);
    if(moved&&e.type==='pointerup'){
      edit((d,n,s)=>position(d,objectAt(d,selected),n.at,s.air,round(x+dx),round(y+dy),record));
    }
  }
  on(root,'pointerup',drop);on(root,'pointercancel',drop);on(root,'lostpointercapture',drop);
  render();
  return {
    tick(s){
      if(busy||drag)return;
      if(tab==='script'&&s.active!==lastCue)render();
      if(tab==='art')showPosition(s);
    },
    destroy(){
      signal.abort();areas.cancel();
      if(drag)drop({pointerId:drag.id});
      root.querySelectorAll('[data-edit]').forEach(node=>{
        node.removeAttribute('data-edit');node.removeAttribute('data-selected');
      });
      side.replaceChildren();
    }
  };
}
