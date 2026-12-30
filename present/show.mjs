// The complete diagram reader. No scheduler, network, authoring code or example data.
// Kept as a single portable function so an exported figure can carry its own reader.
export function createShow(data) {
  function check(ok, message) {
    if (!ok) throw new Error(message || 'Malformed presentation');
  }
  function record(o, allowed) {
    check(o && typeof o === 'object' && !Array.isArray(o));
    if (allowed) for (const k of Object.keys(o))
      check(allowed.includes(k), 'Unexpected property ' + k);
  }
  const name = s => typeof s === 'string' && /^[a-z][a-z0-9-]{0,47}$/.test(s);
  const text = (s,max) => typeof s === 'string' && s.length <= max;
  const number = (v,lo=-1e6,hi=1e6) => Number.isFinite(v) && v >= lo && v <= hi;
  const time = (v,max) => Number.isInteger(v) && v >= 0 && v <= max;
  const hex = s => typeof s === 'string' && /^#[a-f0-9]{6}$/i.test(s);
  record(data,['format','title','duration','palette','tracks','cues','art','areas']);
  check(data.format === 'phasepaint.show/1','Expected a Phasepaint show, version 1');
  check(new TextEncoder().encode(JSON.stringify(data)).length <= 524288,'Show exceeds 512 KiB');
  const {title,duration,palette,tracks,cues,art} = data;
  check(text(title,80) && title.trim() && time(duration,3600000) && duration > 0,'Invalid title or duration');
  check(Array.isArray(cues) && cues.length && cues.length <= 24,'Expected 1–24 cues');
  if(data.areas!==undefined){
    check(Array.isArray(data.areas) && data.areas.length<=32,'Too many interactive areas');
    for(const a of data.areas){
      record(a,['label','rect','at','end','axis','smooth','period']);
      const limit=a.period===undefined?duration:a.period-1;
      if(a.period!==undefined)check(time(a.period,3600000) && a.period>0,'Invalid ambient area period');
      check(text(a.label,100) && a.label.trim() && Array.isArray(a.rect) && a.rect.length===4 &&
        time(a.at,limit),'Invalid interactive area');
      const [x,y,w,h]=a.rect;
      check(number(x,0,1200) && number(y,0,600) && number(w,1,1200-x) && number(h,1,600-y),
        'Interactive area outside the stage');
      if(a.end===undefined)check(a.axis===undefined && a.smooth===undefined);
      else check(time(a.end,limit) && a.end!==a.at && ['x','y'].includes(a.axis) &&
        (a.smooth===undefined || typeof a.smooth==='boolean'),'Invalid scrub range');
    }
  }
  const ids = new Set();
  function identify(id) {
    check(name(id) && !ids.has(id),'Invalid or duplicate ID ' + id);
    ids.add(id);
  }
  cues.forEach((c,i)=>{
    record(c,['id','at','title','body','notes','label']);
    identify(c.id);
    check(time(c.at,duration-1) && (i ? c.at > cues[i-1].at : c.at === 0),'Invalid cue time');
    check((c.label===undefined || text(c.label,24)) && text(c.title,60) && text(c.body,180) && (c.notes===undefined || text(c.notes,2000)),
      'Check title, caption and notes in ' + c.id);
  });
  record(palette);
  record(tracks);
  check(Object.keys(palette).length <= 256 && Object.keys(tracks).length <= 256,'Too many colours or tracks');
  for (const [k,v] of Object.entries(palette)) {
    check(k!=='none' && name(k) && (hex(v) || (Array.isArray(v) && v.length>=2 && v.length<=8 && v.every(hex))),
      'Invalid colour ' + k);
  }
  let pairs=0, count=0, chars=0;
  let ambient=false;
  for (const [k,t] of Object.entries(tracks)) {
    record(t,['keys','period','curve']);
    const {keys,period,curve}=t;
    check(name(k) && [undefined,'step','smooth','linear'].includes(curve),'Invalid track ' + k);
    if (period!==undefined) {
      check(time(period,3600000) && period>0,'Invalid period in ' + k);
      ambient=true;
    }
    check(Array.isArray(keys) && keys.length>=2 && !(keys.length%2) &&
      (pairs+=keys.length/2)<=12000,'Invalid key count');
    for(let i=0;i<keys.length;i+=2)
      check(time(keys[i],period??duration) && (!i || keys[i]>keys[i-2]) && number(keys[i+1]),
        'Invalid key in ' + k);
  }
  const slot = v => number(v) || (name(v) && Object.hasOwn(tracks,v)) ||
    (Array.isArray(v) && v.length===3 && name(v[0]) && Object.hasOwn(tracks,v[0]) &&
      number(v[1]) && number(v[2]));
  const colour = c => hex(c) || c==='none' || (name(c) && Object.hasOwn(palette,c));
  function path(s) {
    check(text(s,24000) && /^[Mm]/.test(s) && (chars+=s.length)<=180000,'Invalid path or path budget exceeded');
    const parts=/[MmZzLlHhVvCcSsQqTtAa]|[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?|[ \t\r\n]+|,/y;
    const arity={M:2,L:2,H:1,V:1,C:6,S:4,Q:4,T:2,A:7,Z:0};
    let cmd,n=0,comma=false;
    const complete=()=>check(!comma && (!arity[cmd] || (n && !(n%arity[cmd]))),'Incomplete path');
    while(parts.lastIndex<s.length){
      const token=parts.exec(s)?.[0];
      check(token,'Unknown path token');
      if(/^\s/.test(token))continue;
      if(token===','){
        check(n && !comma,'Unexpected comma');
        comma=true;
      } else if(Object.hasOwn(arity,token.toUpperCase())){
        complete();
        cmd=token.toUpperCase();
        n=0;
      } else {
        check(arity[cmd] && number(+token),'Invalid path coordinate');
        if(cmd==='A' && (n%7===3 || n%7===4))check(token==='0'||token==='1','Invalid arc flag');
        n++;
        comma=false;
      }
    }
    complete();
  }
  const pose = ['x','y','turn','sx','sy','opacity'];
  const common = ['id','note','clip',...pose];
  function inspect(list,depth) {
    check(Array.isArray(list) && depth<=12 && (count+=list.length)<=1600,'Too many diagram objects');
    for (const o of list) {
      record(o);
      if (o.id!==undefined) identify(o.id);
      if (o.clip!==undefined) path(o.clip);
      check(o.note===undefined || typeof o.note==='boolean');
      for(const k of pose) if (o[k]!==undefined) check(slot(o[k]),'Invalid '+k+' in '+(o.id||'object'));
      if (o.group!==undefined) {
        record(o,[...common,'group','crisp']);
        check(o.crisp===undefined || typeof o.crisp==='boolean','Invalid pixel alignment');
        inspect(o.group,depth+1);
      } else if (o.path!==undefined) {
        record(o,[...common,'path','fill','stroke','width','dash','offset']);
        path(o.path);
        check((o.fill===undefined || colour(o.fill)) && (o.stroke===undefined || colour(o.stroke)) &&
          (o.width===undefined || number(o.width,.01,1000)) && (o.offset===undefined || slot(o.offset)) &&
          (o.dash===undefined || (Array.isArray(o.dash) && o.dash.length && o.dash.length<=16 &&
            o.dash.every(v=>number(v,.01,10000)))),'Invalid path style');
      } else {
        record(o,[...common,'text','fill','size','weight','align','value']);
        check(text(o.text,256) && !/[\n\r\u2028\u2029]/.test(o.text) && (o.fill===undefined || colour(o.fill)) &&
          (o.size===undefined || number(o.size,1,400)) &&
          [undefined,400,500,600,700,800].includes(o.weight) &&
          [undefined,'start','middle','end'].includes(o.align) &&
          (o.value===undefined || slot(o.value)),'Invalid diagram label');
      }
    }
  }
  inspect(art,1);
  function sample(key,ms,air=ms) {
    const {keys:a,curve,period}=tracks[key];
    const t=period ? air%period : ms;
    let lo=0, hi=a.length/2-1;
    if(t<=a[0])return a[1];
    if(t>=a[hi*2])return a[hi*2+1];
    while(hi-lo>1) {
      const mid=(hi+lo)>>1;
      if(a[mid*2]<=t)lo=mid;
      else hi=mid;
    }
    const i=lo*2;
    if(curve==='step')return a[i+1];
    let u=(t-a[i])/(a[i+2]-a[i]);
    if(curve==='smooth')u=u*u*(3-2*u);
    return a[i+1]+(a[i+3]-a[i+1])*u;
  }
  function cueAt(ms) {
    let i=cues.length-1;
    while(i && cues[i].at>ms)i--;
    return i;
  }
  function mount(root) {
    const uid='pp'+(createShow.uid=(createShow.uid||0)+1)+'-';
    const make=(tag,attrs,parent)=>{
      const el=document.createElementNS('http://www.w3.org/2000/svg',tag);
      for(const [k,v] of Object.entries(attrs))el.setAttribute(k,v);
      if(parent)parent.append(el);
      return el;
    };
    const svg=make('svg',{viewBox:'0 0 1200 600',width:'100%',height:'100%',
      display:'block',role:'img','aria-label':title,'stroke-linecap':'round','stroke-linejoin':'round',
      'font-family':'system-ui, sans-serif'});
    const defs=make('defs',{},svg);
    const colors=new Map();
    for(const [k,v] of Object.entries(palette)){
      if(hex(v)){colors.set(k,v);continue}
      const id=uid+'g-'+k, gradient=make('linearGradient',{id,x1:0,x2:0,y1:0,y2:1},defs);
      v.forEach((c,i)=>make('stop',{offset:i/(v.length-1),'stop-color':c},gradient));
      colors.set(k,'url(#'+id+')');
    }
    const paint=c=>colors.get(c)??c;
    const values=Object.create(null), updates=[], notes=[];
    const get=v=>typeof v==='number'?v:typeof v==='string'?values[v]:values[v[0]]*v[1]+v[2];
    let clips=0;
    function bind(el,key,fn,moving) {
      let last;
      function update(){
        const v=fn();
        if(v===last)return;
        if(key)el.setAttribute(key,v);
        else el.textContent=v;
        last=v;
      }
      if(moving)updates.push(update);
      else update();
    }
    function draw(o,parent) {
      const el=o.group?make('g',{},parent):o.path?make('path',{d:o.path,fill:paint(o.fill??'none')},parent):
        make('text',{fill:paint(o.fill??'#ffffff'),'font-size':o.size??20,'font-weight':o.weight??400,
          'text-anchor':o.align??'start'},parent);
      if(o.crisp)el.setAttribute('shape-rendering','crispEdges');
      if(o.id)el.setAttribute('data-id',o.id);
      if(o.note){notes.push(el);el.setAttribute('data-note','')}
      if(o.clip){
        const id=uid+'c'+clips++;
        make('path',{d:o.clip},make('clipPath',{id},defs));
        el.setAttribute('clip-path','url(#'+id+')');
      }
      const {x=0,y=0,turn=0,sx=1,sy=1,opacity=1}=o;
      if(x||y||turn||sx!==1||sy!==1)
        bind(el,'transform',()=> 'translate('+get(x)+' '+get(y)+')'+
          (turn?' rotate('+get(turn)+')':'')+(sx!==1||sy!==1?' scale('+get(sx)+' '+get(sy)+')':''),
          [x,y,turn,sx,sy].some(v=>typeof v!=='number'));
      if(opacity!==1)bind(el,'opacity',()=>get(opacity),typeof opacity!=='number');
      if(o.group)for(const child of o.group)draw(child,el);
      else if(o.path) {
        if(o.stroke)el.setAttribute('stroke',paint(o.stroke));
        if(o.width!==undefined)el.setAttribute('stroke-width',o.width);
        if(o.dash)el.setAttribute('stroke-dasharray',o.dash.join(' '));
        if(o.offset!==undefined)bind(el,'stroke-dashoffset',()=>get(o.offset),typeof o.offset!=='number');
      } else bind(el,null,()=>o.value===undefined?o.text:o.text.replace('{}',Math.round(get(o.value))),o.value!==undefined);
    }
    for(const item of art)draw(item,svg);
    const names=Object.keys(tracks);
    let labeled=true;
    function seek(ms,air=ms,labels=true) {
      check(number(ms,0,duration) && number(air,0,Number.MAX_SAFE_INTEGER),'Invalid presentation time');
      for(const k of names)values[k]=sample(k,ms,air);
      for(const update of updates)update();
      if(labeled!==labels)for(const el of notes)el.setAttribute('display',labels?'inline':'none');
      labeled=labels;
      return cueAt(ms);
    }
    seek(0);
    root.replaceChildren(svg);
    return {svg,seek};
  }
  return {mount,sample,cueAt,ambient};
}
