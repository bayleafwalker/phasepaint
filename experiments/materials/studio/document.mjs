import { validateDrawing } from './reader.mjs';

export const activeItems = (d, cue) => [...d.items, ...d.cues.find(c => c.id === cue).items];
export const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
export const hasLabel = o => !!o && ['box','ellipse','text'].includes(o.type);
export const allItems = d => [...d.items, ...d.cues.flatMap(c => c.items)];

export function nextId(d, prefix) {
  const taken = new Set([d.id, ...d.cues.map(c => c.id), ...allItems(d).map(o => o.id)]);
  let i = d.revision+1;
  while (taken.has(prefix + '-' + i)) i++;
  return prefix + '-' + i;
}

export function duplicateCue(d, source) {
  const n = structuredClone(d.cues.find(c => c.id === source));
  n.id = nextId(d,'cue');
  n.title = (n.title + ' copy').slice(0,80);
  d.cues.splice(d.cues.findIndex(c => c.id === source)+1,0,n);
  const rename = new Map();
  for (const o of n.items) {
    const id = nextId(d,o.type);
    rename.set(o.id,id);
    o.id=id;
  }
  for (const o of n.items) if (o.type === 'link') {
    o.from=rename.get(o.from) || o.from;
    o.to=rename.get(o.to) || o.to;
  }
  return n.id;
}

export function deleteItem(d, id) {
  const items = allItems(d);
  if (items.find(o => o.id === id)?.locked) throw new Error('Unlock this object first.');
  const dependency = items.find(o => o.type === 'link' && (o.from === id || o.to === id));
  if (dependency) throw new Error('Remove connector “'+dependency.id+'” before removing this object.');
  for (const layer of [d,...d.cues]) layer.items = layer.items.filter(o => o.id !== id);
}

export function bounds(o) {
  if (o.type !== 'ink') return o;
  const xs = o.points.map(p=>p[0]), ys = o.points.map(p=>p[1]);
  const x = Math.min(...xs), y = Math.min(...ys);
  return {x,y,w:Math.max(...xs)-x,h:Math.max(...ys)-y};
}

export function move(o, dx, dy) {
  const {x,y,w,h} = bounds(o);
  dx = clamp(dx,-x,960-w-x);
  dy = clamp(dy,-y,540-h-y);
  if (o.type === 'ink') o.points = o.points.map(([x,y])=>[x+dx,y+dy]);
  else { o.x+=dx; o.y+=dy; }
}

// The revision increases on undo as well. A proposal from a discarded branch
// cannot silently target an unrelated edit made at the old history position.
export class Journal {
  constructor(d) {
    this.current = validateDrawing(d);
    this.past=[]; this.future=[];
  }
  set(d,mergeKey) {
    validateDrawing(d);
    if (!mergeKey || mergeKey !== this.lastKey) {
      this.past.push(this.current);
      if (this.past.length>50) this.past.shift();
    }
    this.future=[];
    this.lastKey=mergeKey;
    this.current=d;
  }
  commit(edit,mergeKey) {
    const d = structuredClone(this.current);
    edit(d);
    d.revision++;
    this.set(d,mergeKey);
  }
  step(redo) {
    const [from,to] = redo ? [this.future,this.past] : [this.past,this.future];
    if (!from.length) return;
    const d = from.at(-1);
    const next = validateDrawing({...d,revision:this.current.revision+1});
    to.push(this.current);
    from.pop();
    this.current=next;
    this.lastKey=null;
  }
}

// A patch is a data-only proposal for the visible drawing. Its scope is
// deliberately smaller than the human editor. No topology or model changes.
export function previewEdits(d, cue, proposal) {
  function check(ok,why) { if (!ok) throw new Error(why); }
  function exact(obj,names) {
    check(obj && typeof obj === 'object' && !Array.isArray(obj) &&
      Object.keys(obj).length===names.split(' ').length && Object.keys(obj).sort().join(' ')===names,'Unexpected proposal fields');
  }
  exact(proposal,'drawing edits revision');
  check(proposal.drawing === d.id && proposal.revision === d.revision,
    'Wrong drawing or stale revision. Start with a fresh proposal.');
  check(Array.isArray(proposal.edits) && proposal.edits.length>0 && proposal.edits.length<=32,
    'A proposal needs 1–32 edits.');
  const candidate=structuredClone(d);
  const visible = activeItems(candidate,cue);
  const changes = [];
  const seen = new Set();
  for (const edit of proposal.edits) {
    exact(edit,'id set');
    const o=visible.find(o=>o.id===edit.id);
    check(o && !seen.has(edit.id),'Use each visible target once.');
    seen.add(edit.id);
    check(!o.locked,edit.id+' is locked.');
    const allowed = hasLabel(o) ? ['text','size','tone','align','lang'] :
      o.type==='link' ? ['tone','period','reverse','moving'] : ['tone','width'];
    check(edit.set && typeof edit.set==='object' && !Array.isArray(edit.set),'Use a set object.');
    for (const [k,v] of Object.entries(edit.set)) {
      check(allowed.includes(k),'Field is outside proposal scope: '+k);
      if (o[k]===v) continue;
      changes.push({id:o.id,field:k,from:o[k],to:v,shared:candidate.items.includes(o)});
      o[k]=v;
    }
  }
  check(changes.length,'The proposal changes nothing.');
  candidate.revision++;
  validateDrawing(candidate);
  return {candidate,changes};
}
