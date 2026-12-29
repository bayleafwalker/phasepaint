import { reconcile } from './reconcile.mjs';
import { validate } from './validate.mjs';

const EDITABLE = new Set(['color', 'rect', 'path', 'seed', 'clock', 'coverage', 'joints', 'parts']);

/** Return a validated scene with one layer's editable fields replaced. */
export function edit(scene, layerId, patch) {
  validate(scene);
  if (typeof layerId !== 'string') throw new TypeError('layerId must be a string');
  if (!patch || typeof patch !== 'object' || Array.isArray(patch)) {
    throw new TypeError('patch must be an object');
  }
  const keys = Object.keys(patch);
  if (keys.length === 0) throw new TypeError('patch must contain an editable field');
  for (const key of keys) {
    if (!EDITABLE.has(key)) throw new TypeError(`cannot edit field: ${key}`);
  }
  const index = scene.layers.findIndex(layer => layer.id === layerId);
  if (index < 0) throw new RangeError(`unknown layer: ${layerId}`);
  const current = scene.layers[index];
  for (const key of keys) {
    if ((key === 'path' && current.kind !== 'pose') ||
        (key === 'seed' && current.kind !== 'ripple') ||
        (key === 'clock' && (current.kind === 'plate' || current.kind === 'mask')) ||
        (key === 'coverage' && current.kind !== 'mask' && current.kind !== 'pose') ||
        ((key === 'joints' || key === 'parts') && current.kind !== 'articulated')) {
      throw new TypeError(`${key} cannot be edited on a ${current.kind} layer`);
    }
  }
  const layers = scene.layers.slice();
  layers[index] = { ...current, ...patch,
    ...(Object.hasOwn(patch, 'rect') ? { rect: patch.rect.slice() } : {}),
    ...(Object.hasOwn(patch, 'path') ? { path: patch.path.map(pair => pair.slice()) } : {}),
    ...(Object.hasOwn(patch, 'joints') ? { joints: patch.joints.map(joint => ({ ...joint,
      pivot: joint.pivot.slice(), path: joint.path.map(pose => pose.slice()) })) } : {}),
    ...(Object.hasOwn(patch, 'parts') ? { parts: patch.parts.map(part => ({ ...part,
      rect: part.rect.slice() })) } : {}) };
  const next = { ...scene, layers };
  validate(next);
  return next;
}

const MAX_STEPS = 256;
const MAX_CHECKPOINT = 1024 * 1024;
const encode = text => new TextEncoder().encode(text);
const requireValid = condition => {
  if (!condition) throw new Error('Invalid edit checkpoint');
};

async function digest(text) {
  if (!globalThis.crypto?.subtle) throw new Error('Recovery requires Web Crypto');
  const bytes = await crypto.subtle.digest('SHA-256', encode(text));
  return Array.from(new Uint8Array(bytes), x => x.toString(16).padStart(2, '0')).join('');
}

// Layer JSON is ASCII by schema. Mask strokes (including masks inside parts)
// leave most of the base64 untouched. Store runs of changed characters, joining
// short gaps to avoid paying for an extra offset. Length changes use one splice.
function delta(index, before, after) {
  const a = JSON.stringify(before), b = JSON.stringify(after);
  if (a === b) return null;
  let start = 0, end = a.length, next = b.length;
  while (a[start] === b[start]) start++;
  while (end > start && next > start && a[end-1] === b[next-1]) { end--; next--; }
  const spans = [];
  if (end === next) {
    let first = start, last = start;
    for (let i = start+1; i < end; i++) {
      if (a[i] === b[i]) continue;
      if (i-last > 12) {
        spans.push([first, a.slice(first,last+1), b.slice(first,last+1)]);
        if (spans.length === 4096) break;
        first = i;
      }
      last = i;
    }
    if (spans.length < 4096) {
      spans.push([first, a.slice(first,end), b.slice(first,end)]);
      return [index, spans];
    }
  }
  return [index, [[start, a.slice(start,end), b.slice(start,next)]]];
}

function replay(scene, change, forward, limit = Infinity) {
  requireValid(Array.isArray(change) && change.length === 2);
  const [index, spans] = change;
  requireValid(Number.isInteger(index) && index >= 0 && index < scene.layers.length &&
    Array.isArray(spans) && spans.length > 0 && spans.length <= 4096);
  const old = scene.layers[index], text = JSON.stringify(old);
  const chunks = [];
  let at = 0;
  for (const span of spans) {
    requireValid(Array.isArray(span) && span.length === 3);
    const [offset, before, after] = span;
    const from = forward ? before : after, to = forward ? after : before;
    requireValid(Number.isInteger(offset) && offset >= at && offset <= text.length &&
      typeof from === 'string' && typeof to === 'string' && from !== to &&
      (spans.length === 1 || from.length === to.length) && text.startsWith(from, offset));
    chunks.push(text.slice(at, offset), to);
    at = offset + from.length;
  }
  chunks.push(text.slice(at));
  const result = chunks.join('');
  requireValid(result.length <= limit);
  const layer = JSON.parse(result);
  requireValid(layer?.id === old.id && layer.kind === old.kind && layer.poses === old.poses &&
    JSON.stringify(layer) === result);
  const layers = scene.layers.slice();
  layers[index] = layer;
  return validate({...scene, layers});
}

/** Byte budget counts retained UTF-8 delta payloads across both directions.
 * The current scene and immutable source live outside this budget. */
export function createHistory(initialScene, {byteBudget = 256 * 1024} = {}) {
  validate(initialScene);
  if (!Number.isSafeInteger(byteBudget) || byteBudget < 0) throw new RangeError('Invalid history byte budget');
  let current = initialScene, entries = [], cursor = 0, bytes = 0, dropped = 0, revision = 0;
  let source, marks = [];
  // Each unresolved layer stores two source-relative deltas. Reconstruct
  // both branches instead of trusting a persisted conflict classification.
  function unpack(list) {
    requireValid(Array.isArray(list) && list.length <= initialScene.layers.length);
    let base = initialScene, incoming = initialScene, last = -1;
    for (const mark of list) {
      requireValid(Array.isArray(mark) && mark.length === 3);
      const [i,a,b] = mark;
      requireValid(Number.isInteger(i) && i > last && i < initialScene.layers.length);
      last = i;
      if (a !== null) {
        requireValid(a?.[0] === i);
        base = replay(base,a,true,MAX_CHECKPOINT);
      }
      if (b !== null) {
        requireValid(b?.[0] === i);
        incoming = replay(incoming,b,true,MAX_CHECKPOINT);
      }
      requireValid(JSON.stringify(base.layers[i]) !== JSON.stringify(incoming.layers[i]));
    }
    return {base,incoming};
  }
  function step(scene,list,change,forward,limit,allowReview=true) {
    if (change?.[0] !== 'review') return [replay(scene,change,forward,limit),list];
    requireValid(allowReview && Array.isArray(change) && change.length === 4);
    const [,pixel,removed,added] = change;
    const remove = forward ? removed : added, add = forward ? added : removed;
    requireValid(Array.isArray(remove) && Array.isArray(add) && (remove.length || add.length));
    const remaining = new Map(list.map(m=>[m[0],m]));
    for (const mark of remove) {
      requireValid(JSON.stringify(remaining.get(mark?.[0])) === JSON.stringify(mark));
      remaining.delete(mark[0]);
    }
    unpack(add);
    const next = [...remaining.values(),...add].sort((a,b)=>a[0]-b[0]);
    requireValid(next.every((m,i)=>!i || m[0] > next[i-1][0]));
    return [pixel===null ? scene : replay(scene,pixel,forward,limit),next];
  }
  const sourceDigest = () => source ??= digest(JSON.stringify(initialScene));
  const entry = change => {
    const text = JSON.stringify(change);
    return {text, size: encode(text).length};
  };
  function move(forward) {
    const item = entries[forward ? cursor : cursor-1];
    if (!item) return null;
    // Keep object identity while a caller still holds the scene (compiled
    // programs and takes key on it), without retaining old masks ourselves.
    const cached = (forward ? item.after : item.before)?.deref();
    const change = JSON.parse(item.text);
    const [next,list] = cached && change[0] !== 'review' ? [cached,marks] :
      step(current,marks,change,forward,MAX_CHECKPOINT);
    marks = list;
    item[forward ? 'before' : 'after'] = new WeakRef(current);
    cursor += forward ? 1 : -1;
    revision++;
    return current = cached ?? next;
  }
  function commit(next,index,review=null){
      const pixel = next===current ? null : delta(index,current.layers[index],next.layers[index]);
      const change = review ? ['review',pixel,...review] : pixel;
      if (!change) return current;
      const item = entry(change);
      if (review) {
        if (item.size > byteBudget) throw Error('Resolution exceeds undo budget');
        marks = step(current,marks,change,true,MAX_CHECKPOINT)[1];
      }
      item.before = new WeakRef(current);
      item.after = new WeakRef(next);
      while (entries.length > cursor) bytes -= entries.pop().size;
      entries.push(item);
      bytes += item.size;
      while (bytes > byteBudget || entries.length > MAX_STEPS) {
        bytes -= entries.shift().size;
        dropped++;
      }
      cursor = entries.length;
      revision++;
      return current = next;
  }
  function reviewRows(base,other,resuming,explicit) {
    const expected=revision;
    const ensure=()=>{if(expected!==revision)throw Error('Review expired after an edit')};
    const rows=reconcile(base,current,other);
    const pending=resuming?marks:[];
    const byId=new Map(rows.map(r=>[r.id,r]));
    const targets=[];
    for(const [index,origin] of initialScene.layers.entries()){
      const id=origin.id, row=byId.get(id);
      const relevant=JSON.stringify(base.layers[index])!==JSON.stringify(other.layers[index]);
      if(resuming ? !relevant : !row || (explicit&&!relevant))continue;
      if(!resuming && relevant)pending.push([index,delta(index,origin,base.layers[index]),delta(index,origin,other.layers[index])]);
      targets.push({index,id,row});
    }
    return targets.map(({index,id,row})=>{
      function candidate(mode){
        ensure();
        if(mode==='keep'||(!row&&mode==='combine'))return current;
        if(mode==='combine'&&row?.combined)return edit(current,id,row.combined);
        if(mode!=='replace')throw Error('Choose a resolution for '+id);
        const layers=current.layers.slice();
        layers[index]=structuredClone(other.layers[index]);
        return validate({...current,layers});
      }
      return {id,conflicts:row?.conflicts??[],own:row?.own,added:row?.incoming,
        preview(mode){return structuredClone(candidate(mode))},
        canRemember:!resuming&&pending.length>0&&marks.length===0,
        remember(){
          ensure();
          if(resuming||!pending.length||marks.length)throw Error('Finish the open review first');
          return commit(current,null,[[],pending]);
        },
        apply(mode){
          const next=candidate(mode);
          if(resuming)return commit(next,index,[[pending.find(m=>m[0]===index)],[]]);
          if(explicit){
            if(marks.length)throw Error('Finish the open review first');
            const rest=pending.filter(m=>m[0]!==index);
            if(rest.length)return commit(next,index,[[],rest]);
          }
          const change=delta(index,current.layers[index],next.layers[index]);
          if(change&&entry(change).size>byteBudget)throw Error('Resolution exceeds undo budget');
          return commit(next,index);
        }
      };
    });
  }
  return {
    get scene() { return current; },
    get stats() { return {bytes, byteBudget, undo:cursor, redo:entries.length-cursor, dropped}; },
    get revision() { return revision; },
    async storageKey() { return 'phasepaint.edits.1.' + await sourceDigest(); },
    apply(layerId, patch) {
      const next = edit(current, layerId, patch);
      const index = current.layers.findIndex(l => l.id === layerId);
      return commit(next,index);
    },
    get unresolved() { return marks.map(([i])=>initialScene.layers[i].id); },
    async compare(text,ancestor) {
      const expected = revision;
      const read = data => createHistory(initialScene,{byteBudget}).recover(data);
      const [other,base] = await Promise.all([read(text),ancestor===undefined?initialScene:read(ancestor)]);
      if(expected!==revision) throw Error('Review expired after an edit');
      return reviewRows(base,other,false,ancestor!==undefined);
    },
    resume() {
      const {base,incoming} = unpack(marks);
      return reviewRows(base,incoming,true,true);
    },
    clearReview() {
      return marks.length ? commit(current,null,[marks,[]]) : current;
    },
    undo() { return move(false); },
    redo() { return move(true); },
    async checkpoint() {
      const changes = [];
      current.layers.forEach((layer, i) => {
        if (initialScene.layers[i] === layer) return;
        const change = delta(i, initialScene.layers[i], layer);
        if (change) changes.push(change);
      });
      const snapshot = {v:1, changes, cursor, dropped, log:entries.map(e => e.text)};
      if (marks.length || snapshot.log.some(line=>line.startsWith('["review",'))) {
        snapshot.v=2;
        snapshot.marks=marks;
      }
      snapshot.source = await sourceDigest();
      const payload = JSON.stringify(snapshot);
      if (encode(payload).length + 65 > MAX_CHECKPOINT) throw new Error('Checkpoint exceeds 1 MiB. Save a bundle.');
      return await digest(payload) + '\n' + payload;
    },
    async recover(text) {
      const start = revision;
      requireValid(typeof text === 'string' && text.length <= MAX_CHECKPOINT &&
        text[64] === '\n' && encode(text).length <= MAX_CHECKPOINT);
      const payload = text.slice(65);
      if (await digest(payload) !== text.slice(0,64)) throw new Error('Checkpoint checksum mismatch');
      const data = JSON.parse(payload);
      requireValid((data?.v === 1 || data?.v === 2) && Array.isArray(data.changes) &&
        data.changes.length <= initialScene.layers.length &&
        Array.isArray(data.log) && data.log.length <= MAX_STEPS &&
        Number.isSafeInteger(data.dropped) && data.dropped >= 0 &&
        Number.isInteger(data.cursor) && data.cursor >= 0 && data.cursor <= data.log.length);
      if (data.source !== await sourceDigest()) throw new Error('Checkpoint source changed');
      if (start !== revision) throw new Error('Edits changed during recovery');
      let restored = initialScene, last = -1;
      for (const change of data.changes) {
        restored = replay(restored, change, true, MAX_CHECKPOINT);
        requireValid(change[0] > last);
        last = change[0];
      }
      const pending = data.log.map(line => {
        requireValid(typeof line === 'string' && JSON.stringify(JSON.parse(line))===line);
        return {text:line, size:encode(line).length};
      });
      const size = pending.reduce((n,e) => n + e.size, 0);
      if (size > byteBudget) throw new Error('Checkpoint exceeds history byte budget');
      // Test both tails before replacing anything, including currently hidden redo.
      const active=data.v===2?data.marks:[];
      unpack(active);
      let past=restored,future=restored,earlier=active,later=active;
      for(let i=data.cursor-1;i>=0;i--)
        [past,earlier]=step(past,earlier,JSON.parse(pending[i].text),false,MAX_CHECKPOINT,data.v===2);
      for(let i=data.cursor;i<pending.length;i++)
        [future,later]=step(future,later,JSON.parse(pending[i].text),true,MAX_CHECKPOINT,data.v===2);
      if(!data.dropped)requireValid(!earlier.length&&JSON.stringify(past)===JSON.stringify(initialScene));
      marks=active;
      entries = pending;
      cursor = data.cursor;
      bytes = size;
      dropped = data.dropped;
      revision++;
      return current = restored;
    },
  };
}
