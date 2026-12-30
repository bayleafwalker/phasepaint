// All inputs are data. The standalone exporter includes these two trusted
// functions verbatim, so neither closes over imports or editor state.
export function validateDrawing(d) {
  function check(condition, message = 'Invalid drawing') {
    if (!condition) throw new Error(message);
  }
  function keys(item, names) {
    check(item && typeof item === 'object' && !Array.isArray(item));
    for (const key of Object.keys(item)) {
      check(names.split(' ').includes(key), 'Unsupported property: ' + key);
    }
  }
  const num = (x, a, b) => Number.isFinite(x) && x >= a && x <= b;
  const text = (value, limit) => typeof value === 'string' && value.length <= limit;
  const seen = new Set();
  function identifier(id) {
    check(typeof id === 'string' && /^[a-z][a-z0-9-]{0,62}$/.test(id) && !seen.has(id),
      'Missing, duplicate or invalid ID');
    seen.add(id);
  }
  keys(d, 'format id revision title items cues');
  check(d.format === 'phasepaint.drawing/1', 'Unsupported drawing version');
  identifier(d.id);
  check(Number.isSafeInteger(d.revision) && d.revision >= 0);
  check(text(d.title, 100) && Array.isArray(d.cues) && d.cues.length > 0 && d.cues.length <= 24,
    'Use a title up to 100 characters and 1–24 cues');
  let count = 0, points = 0;
  function layer(items, shared) {
    const ids = new Set(shared);
    check(Array.isArray(items) && (count += items.length) <= 256, 'Limit of 256 objects per drawing');
    for (const o of items) {
      check(o && typeof o === 'object');
      identifier(o.id);
      const common = 'id type tone locked ';
      check(o.locked === undefined || typeof o.locked === 'boolean');
      check(['pine','ocean','rust','amber','plum','graphite'].includes(o.tone),'Unknown ink colour');
      if (o.type === 'link') {
        keys(o, common + 'from to route period reverse moving');
        check(o.from !== o.to && ['straight','elbow'].includes(o.route) &&
          typeof o.reverse === 'boolean' && (o.moving===undefined || typeof o.moving==='boolean') &&
          num(o.period,400,30000),
          'Choose two different targets and a valid period');
      } else if (o.type === 'ink') {
        keys(o, common + 'points width');
        check(Array.isArray(o.points) && o.points.length >= 2 && o.points.length <= 1024 &&
          (points += o.points.length) <= 20000 && num(o.width,1,24), 'Check stroke width or point budget');
        for (const p of o.points) check(Array.isArray(p) && p.length === 2 &&
          num(p[0],0,960) && num(p[1],0,540), 'Ink lies outside the page');
      } else {
        keys(o, common + 'x y w h text size align lang');
        check(['box','text','ellipse'].includes(o.type), 'Unknown object type');
        check(num(o.x,0,960) && num(o.y,0,540) && num(o.w,36,960-o.x) && num(o.h,24,540-o.y),
          'Object lies outside the page');
        check(text(o.text,2048) && num(o.size,12,84) && ['start','center','end'].includes(o.align) &&
          text(o.lang,35) && /^[a-zA-Z]{2,8}(-[a-zA-Z0-9]{1,8})*$/.test(o.lang),
          'Check text, type size, alignment or language tag');
        ids.add(o.id);
      }
    }
    for (const o of items) if (o.type === 'link') {
      check(ids.has(o.from) && ids.has(o.to), 'Unresolved or out-of-scope connector: ' + o.id);
    }
    return ids;
  }
  const shared = layer(d.items);
  for (const cue of d.cues) {
    keys(cue,'id title caption items');
    identifier(cue.id);
    check(text(cue.title,80) && text(cue.caption,500), 'Check cue title and caption length');
    layer(cue.items,shared);
  }
  return d;
}

// Stateless with respect to time. One retained tree per host, rebuilt on
// identity, revision or cue change. The host decides when to advance time.
export function drawScene(root, drawing, cueId, ms = 0) {
  if (!Number.isFinite(ms)) throw new Error('Expected a time in milliseconds');
  const cache = drawScene.cache ??= new WeakMap();
  let view = cache.get(root);
  if (!view || view.drawing !== drawing || view.revision !== drawing.revision ||
      view.cueId !== cueId || view.svg.parentNode !== root) {
    validateDrawing(drawing);
    const cue = drawing.cues.find(c => c.id === cueId);
    if (!cue) throw new Error('Unknown cue');
    function node(tag, attrs, parent) {
      const n = document.createElementNS('http://www.w3.org/2000/svg',tag);
      for (const [k,v] of Object.entries(attrs)) n.setAttribute(k,v);
      if (parent) parent.append(n);
      return n;
    }
    const svg = node('svg',{viewBox:'0 0 960 540', width:'100%', display:'block', role:'group',
      'aria-label': [drawing.title,cue.title,cue.caption].filter(Boolean).join('. ')});
    node('rect',{width:960,height:540,fill:'#fffdf7'},svg);
    const palette = {
      pine:['#115846','#d5ecdf'], ocean:['#215a77','#dbecf4'], rust:['#a03f27','#fbe0d5'],
      amber:['#885009','#ffebbb'], plum:['#6d447d','#efe0f9'], graphite:['#263331','#e4e6e2'],
    };
    const objects = [...drawing.items,...cue.items];
    const byId = new Map(objects.map(o => [o.id,o]));
    const marks = [];
    function edge(o,dx,dy) {
      const ratio = o.type === 'ellipse' ? Math.hypot(dx/o.w,dy/o.h) :
        Math.max(Math.abs(dx/o.w),Math.abs(dy/o.h));
      const k = ratio ? .5/ratio : 0;
      return [o.x+o.w/2+dx*k, o.y+o.h/2+dy*k];
    }
    function route(o,g,stroke) {
      const a = byId.get(o.from), b = byId.get(o.to);
      const ax=a.x+a.w/2, ay=a.y+a.h/2, bx=b.x+b.w/2, by=b.y+b.h/2;
      const dx=bx-ax, dy=by-ay;
      const elbow = o.route === 'elbow' && Math.abs(dx)>a.w/2 && Math.abs(dy)>b.h/2;
      const path = elbow ? [edge(a,dx,0),[bx,ay],edge(b,0,-dy)] :
        [edge(a,dx,dy),edge(b,-dx,-dy)];
      if (o.reverse) path.reverse();
      node('polyline',{points:path.join(' '),fill:'none',stroke,'stroke-width':3,'stroke-linejoin':'round'},g);
      node('polyline',{points:path.join(' '),fill:'none',stroke:'transparent','stroke-width':17},g);
      const [x,y] = path.at(-1), [u,v] = path.at(-2);
      const head = Math.atan2(y-v,x-u)*180/Math.PI;
      node('path',{d:'M0 0L-14 -7L-14 7Z',transform:'translate('+x+' '+y+') rotate('+head+')',fill:stroke},g);
      if (o.moving!==false) {
        const segments = path.slice(1).map(([x,y],i) => {
          const [sx,sy]=path[i], dx=x-sx, dy=y-sy;
          return { sx, sy, dx, dy, len: Math.hypot(dx,dy) };
        });
        const length = segments.reduce((n,s) => n+s.len,0);
        const dot = node('circle',{r:7,stroke:'#fffdf7','stroke-width':2,fill:stroke},g);
        marks.push({dot,segments,length,period:o.period});
      }
    }
    // Draw wires behind boxes, then ink, preserving authored order within a pass.
    for (const kind of ['link','shape','ink']) for (const o of objects) {
      if ((['ink','link'].includes(o.type) ? o.type : 'shape') !== kind) continue;
      const [stroke,fill] = palette[o.tone];
      const g = node('g',{'data-id':o.id},svg);
      if (kind === 'link') {
        g.setAttribute('role','img');
        const names = [byId.get(o.from),byId.get(o.to)].map(a => a.text || a.id);
        g.setAttribute('aria-label',(o.reverse ? names.reverse() : names).join(' → '));
        route(o,g,stroke);
      } else if (kind === 'ink') {
        g.setAttribute('aria-hidden','true');
        node('polyline',{points:o.points.join(' '),fill:'none',stroke,'stroke-width':o.width,
          'stroke-linecap':'round','stroke-linejoin':'round'},g);
      } else {
        const {x,y,w,h} = o;
        const attrs = o.type === 'text' ? {fill:'transparent'} : {fill,stroke,'stroke-width':2.5};
        if (o.type === 'ellipse') node('ellipse',{cx:x+w/2,cy:y+h/2,rx:w/2,ry:h/2,...attrs},g);
        else node('rect',{x,y,width:w,height:h,rx:14,...attrs},g);
        const box = node('foreignObject',{x,y,width:w,height:h},g);
        const label = document.createElement('div');
        label.setAttribute('dir','auto');
        label.lang = o.lang;
        Object.assign(label.style,{height:'100%',boxSizing:'border-box',margin:'0',
          padding:o.type === 'text' ? '0' : o.type === 'ellipse' ? '0 14%' : '0 10px',
          display:'grid', alignItems:'safe center', color:stroke, whiteSpace:'pre-wrap',
          overflowWrap:'anywhere',overflow:'hidden',textAlign:o.align,
          font:(o.size>=30?'650 ':'520 ')+o.size+'px/1.16 system-ui, sans-serif'});
        label.textContent=o.text;
        box.append(label);
      }
    }
    root.replaceChildren(svg);
    view = {drawing,revision:drawing.revision,cueId,svg,marks};
    cache.set(root,view);
  }
  for (const {dot,segments,length,period} of view.marks) {
    let pos = ((ms%period+period)%period)/period * length;
    for (const {sx,sy,dx,dy,len} of segments) {
      if (pos<=len) {
        dot.setAttribute('cx',sx+dx*pos/(len||1));
        dot.setAttribute('cy',sy+dy*pos/(len||1));
        break;
      }
      pos-=len;
    }
  }
  return view.svg;
}
