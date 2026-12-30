// Fixed stage hit boxes are deliberately independent of object transforms.
// A gauge can cover the entire travel of a pointer.
export function areaEditor({read,view,edit,make,row,action,field,render,report}){
  let index=0,mode='',drag;
  const bound=(v,lo,hi)=>Math.max(lo,Math.min(hi,v));
  const select=(title,choices,value,save)=>{
    const label=make('label',title);
    const input=make('select',undefined,label);
    input.setAttribute('aria-label',title);
    for(const [key,name] of choices)input.add(new Option(name,key));
    input.value=value;
    input.onchange=()=>save(input.value);
  };
  function rect(parent,[x,y,width,height],selected){
    const node=document.createElementNS(parent.namespaceURI,'rect');
    for(const [k,v] of Object.entries({x,y,width,height,rx:4,stroke:selected?'#ffe388':'#72fce1',
      'stroke-width':selected?4:2,fill:selected?'#ffe388':'#72fce1','fill-opacity':selected ? .19 : .07}))
      node.setAttribute(k,v);
    parent.append(node);
    return node;
  }
  function decorate(active){
    const svg=view().scene.svg;
    svg.querySelector('[data-map]')?.remove();
    svg.toggleAttribute('data-mapping',active);
    if(!active)return;
    const layer=document.createElementNS(svg.namespaceURI,'g');
    layer.setAttribute('data-map','');
    svg.append(layer);
    (read().areas||[]).forEach((a,i)=>{
      const r=rect(layer,a.rect,i===index);
      r.dataset.index=i;
      r.style.cursor='pointer';
    });
    if(mode){
      const cover=rect(layer,[0,0,1200,600],false);
      cover.setAttribute('stroke','none');cover.setAttribute('fill-opacity',0);
      cover.style.cursor='crosshair';
    }
  }
  function form(){
    const {areas=[],cues,duration}=read();
    index=bound(index,0,Math.max(0,areas.length-1));
    decorate(true);
    function start(name){mode=name;render()}
    if(mode){
      make('p','Drag across the diagram to cover the part you want the audience to operate.');
      action('Cancel drawing',()=>start(''));
      return;
    }
    const bar=row();
    action('Draw area',()=>start('new'),bar).disabled=areas.length>=32;
    if(areas.length)action('Redraw',()=>start('resize'),bar);
    if(!areas.length){
      make('p','Draw an area to jump to a moment or scrub through an animation. The new link starts at the playhead.');
      return;
    }
    select('Interactive area',areas.map((a,i)=>[i,(i+1)+'. '+a.label]),index,v=>{index=+v;render()});
    const area=areas[index];
    const change=(fn,refresh=true)=>edit(data=>fn(data.areas[index]),refresh);
    field('Accessible label',area.label,v=>change(a=>{a.label=v},false),{max:100});
    select('Action',[['jump','Jump to a moment'],['x','Scrub left to right'],['y','Scrub top to bottom']],area.axis||'jump',v=>change(a=>{
      if(v==='jump'){delete a.axis;delete a.end;delete a.smooth}
      else{
        a.axis=v;
        if(a.end===undefined){a.at=0;a.end=a.period?a.period-1:duration}
      }
    }));
    select('Clock',[['show','Presentation'],['air','Ambient motion']],area.period?'air':'show',v=>change(a=>{
      if(v==='air'){
        a.period=Object.values(read().tracks).find(t=>t.period>1)?.period||4000;
        a.at=0;if(a.axis)a.end=a.period-1;
      }else{
        delete a.period;
        a.at=0;if(a.axis)a.end=duration;
      }
    }));
    if(area.period)field('Loop length (ms)',area.period,v=>change(a=>{
      const move=t=>Math.round(t*(v-1)/Math.max(1,a.period-1));
      a.at=move(a.at);if(a.axis)a.end=move(a.end);a.period=v;
    }),{kind:'number'});
    else if(!area.axis)select('Jump to cue',[['','Custom time'],...cues.map((c,i)=>[c.at,(i+1)+'. '+c.title])],
      cues.some(c=>c.at===area.at)?area.at:'',v=>{if(v!=='')change(a=>{a.at=+v})});
    const endpoints=row();
    field(area.axis?'Start (ms)':'Time (ms)',area.at,v=>change(a=>{a.at=v}),{kind:'number',parent:endpoints});
    if(area.axis){
      field('End (ms)',area.end,v=>change(a=>{a.end=v}),{kind:'number',parent:endpoints});
      const smooth=make('label');
      smooth.className='switch';
      const box=make('input',undefined,smooth);
      box.type='checkbox';box.checked=!!area.smooth;
      box.onchange=()=>change(a=>{a.smooth=box.checked});
      smooth.append('Match a smooth motion curve');
    }else action('Use current position',()=>change(a=>{
      const {ms,air}=view().state();a.at=Math.floor(a.period?air%a.period:ms);
    }),endpoints);
    let coords;
    ['Left','Top','Width','Height'].forEach((name,i)=>{
      if(!(i%2))coords=row();
      field(name,area.rect[i],v=>change(a=>{a.rect[i]=v},false),{kind:'number',parent:coords});
    });
    action('Remove area',()=>edit(data=>{data.areas.splice(index,1)}));
    make('p','Choose Done to try the interaction. The rectangle stays in place when an object moves.');
  }
  function down(e){
    const svg=view().scene.svg;
    if(!svg.contains(e.target))return;
    if(!mode){
      if(e.target.dataset.index!==undefined){index=+e.target.dataset.index;render()}
      return;
    }
    view().pause();view().hold(true);
    const inverse=svg.getScreenCTM().inverse();
    const point=e=>{
      const {x,y}=new DOMPoint(e.clientX,e.clientY).matrixTransform(inverse);
      return [bound(Math.round(x),0,1200),bound(Math.round(y),0,600)];
    };
    const [x,y]=point(e);
    drag={x,y,point,id:e.pointerId};
    svg.setPointerCapture(e.pointerId);
    e.preventDefault();
  }
  function move(e){
    if(!drag||drag.id!==e.pointerId)return;
    const [u,v]=drag.point(e),{x,y}=drag;
    drag.box=[Math.min(u,x),Math.min(v,y),Math.abs(u-x),Math.abs(v-y)];
    drag.node?.remove();
    drag.node=rect(view().scene.svg.querySelector('[data-map]'),drag.box,true);
  }
  function up(e){
    if(!drag||drag.id!==e.pointerId)return;
    const {box,node}=drag;
    drag=null;node?.remove();view().hold(false);
    if(e.type!=='pointerup')return;
    if(!box||box[2]<3||box[3]<3){report(Error('Drag a larger rectangle.'));return}
    const resize=mode==='resize';
    mode='';
    edit((data,next,state)=>{
      data.areas??=[];
      if(resize)data.areas[index].rect=box;
      else{
        index=data.areas.length;
        data.areas.push({label:'Go to '+(data.cues[state.active].title||'cue '+(state.active+1)),rect:box,at:next.at});
      }
    });
  }
  return {form,decorate,down,move,up,cancel(){
    if(drag)up({pointerId:drag.id});
    mode='';decorate(false);
  }};
}
