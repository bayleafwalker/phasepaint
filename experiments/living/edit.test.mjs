import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createHistory, edit } from './edit.mjs';
import { validate } from './validate.mjs';
import { createHash } from 'node:crypto';
import { glasswater } from './crossing/glasswater.mjs';

const fixture = JSON.parse(await readFile(new URL('./legacy.json', import.meta.url), 'utf8'));

test('edit immutably replaces fields and validates returned scene', () => {
  const next = edit(fixture, 'wick', {
    color: '#aabbcc', rect: [22, 10, 8, 7], path: [[0, 0], [1, 0]], clock: 'glow',
  });
  assert.equal(next.layers[2].color, '#aabbcc');
  assert.deepEqual(next.layers[2].rect, [22, 10, 8, 7]);
  assert.deepEqual(next.layers[2].path, [[0, 0], [1, 0]]);
  assert.equal(next.layers[2].clock, 'glow');
  assert.equal(fixture.layers[2].color, '#ffb252');
  assert.deepEqual(fixture.layers[2].rect, [23, 11, 8, 7]);
  assert.notEqual(next.layers, fixture.layers);
  assert.notEqual(next.layers[2], fixture.layers[2]);
  assert.equal(validate(next), next);
});

test('edit supports ripple seed and preserves other layers', () => {
  const next = edit(fixture, 'reflection', { seed: 99 });
  assert.equal(next.layers[1].seed, 99);
  assert.equal(next.layers[0], fixture.layers[0]);
});

test('history undo and redo are reversible and new edits clear redo', () => {
  const history = createHistory(fixture);
  const initial = history.scene;
  const changed = history.apply('sky', { color: '#010203' });
  assert.equal(history.undo(), initial);
  assert.equal(history.redo(), changed);
  history.undo();
  history.apply('sky', { rect: [0, 0, 32, 32] });
  assert.equal(history.redo(), null);
  assert.equal(history.undo().layers[0].color, '#223855');
  assert.equal(history.undo(), null);
});

test('invalid edits fail validation without mutating the source scene', () => {
  assert.throws(() => edit(fixture, 'wick', { color: 'red' }), /color: must be #RRGGBB/);
  assert.throws(() => edit(fixture, 'wick', { rect: [60, 30, 8, 7] }), /extends beyond canvas/);
  assert.throws(() => edit(fixture, 'reflection', { path: [[0, 0]] }), /path cannot be edited/);
  assert.throws(() => edit(fixture, 'missing', { color: '#ffffff' }), /unknown layer/);
  assert.equal(fixture.layers[1].seed, 41);
});

test('edit and history immutably update exact masks and articulated joint keys', () => {
  const mask = btoa(String.fromCharCode(255, 0, 0, 255));
  const scene = {
    version: 1, id: 'editable-rig', width: 4, height: 4, hz: 12,
    clocks: [{ id: 'move', period: 2, offset: 0 }], events: [],
    layers: [
      { id: 'sky', kind: 'plate', color: '#000000', rect: [0, 0, 4, 4] },
      { id: 'shape', kind: 'mask', color: '#ffffff', rect: [0, 0, 2, 2], coverage: mask },
      { id: 'rig', kind: 'articulated', color: '#ff0000', rect: [0, 0, 4, 4], clock: 'move',
        joints: [{ id: 'root', parent: null, pivot: [1, 1], path: [[0, 0, 0], [1, 0, 0]] }],
        parts: [{ id: 'part', joint: 'root', rect: [0, 0, 2, 2], coverage: mask }] },
    ],
  };
  const history = createHistory(scene);
  const nextMask = btoa(String.fromCharCode(0, 255, 255, 0));
  history.apply('shape', { coverage: nextMask });
  assert.equal(history.scene.layers[1].coverage, nextMask);
  const joints = [{ id: 'root', parent: null, pivot: [1, 1], path: [[0, 0, 0], [0, 1, 1]] }];
  const parts = [{ id: 'part', joint: 'root', rect: [0, 0, 2, 2], coverage: nextMask }];
  const changed = history.apply('rig', { joints, parts });
  assert.deepEqual(changed.layers[2].joints[0].path[1], [0, 1, 1]);
  assert.notEqual(changed.layers[2].joints, joints);
  joints[0].path[1][1] = 3;
  parts[0].rect[0] = 2;
  assert.deepEqual(changed.layers[2].joints[0].path[1], [0, 1, 1]);
  assert.deepEqual(changed.layers[2].parts[0].rect, [0, 0, 2, 2]);
  assert.equal(history.undo().layers[2].joints[0].path[1][1], 0);
  assert.equal(history.redo().layers[2].joints[0].path[1][1], 1);
});

test('combined byte budget expires oldest edits, including a single oversize edit', () => {
  const change = (history, i) => history.apply('sky', {color:'#' + i.toString(16).padStart(6,'0')});
  const h = createHistory(fixture, {byteBudget:70});
  for (let i=1; i<=12; i++) {
    change(h,i);
    assert.ok(h.stats.bytes <= 70);
  }
  const {undo,bytes,dropped} = h.stats;
  assert.ok(undo > 0 && dropped > 0);
  assert.equal(undo+dropped,12);
  for (let i=0; i<undo; i++) h.undo();
  assert.equal(h.undo(),null);
  assert.equal(h.stats.bytes,bytes);
  assert.equal(h.stats.redo,undo);
  h.apply('sky',{color:h.scene.layers[0].color});
  assert.equal(h.stats.redo,undo,'a no-op must preserve redo');
  assert.throws(()=>change(h,0x1000000), /color/);
  assert.equal(h.stats.redo,undo);
  change(h,99);
  assert.equal(h.redo(),null);
  const many = createHistory(fixture);
  for (let i=1;i<=260;i++) change(many,i);
  assert.equal(many.stats.undo,256);
  assert.equal(many.stats.dropped,4);
  const tiny = createHistory(fixture,{byteBudget:1});
  assert.equal(change(tiny,1).layers[0].color,'#000001');
  assert.equal(tiny.stats.bytes,0);
  assert.equal(tiny.undo(),null);
  assert.throws(()=>createHistory(fixture,{byteBudget:-1}),/budget/);
});

test('checkpoint replays length changes and additions, including edits that expired',async()=>{
  const h=createHistory(fixture,{byteBudget:90});
  h.apply('wick',{coverage:btoa('\xff'.repeat(56)),path:[[0,0],[1,1]]});
  h.apply('reflection',{seed:205613});
  const baseline=h.scene;
  h.apply('sky',{color:'#ffbb11'});
  const final=h.scene;
  h.undo();
  assert.ok(h.stats.dropped);
  const restored=createHistory(fixture,{byteBudget:90});
  assert.deepEqual(await restored.recover(await h.checkpoint()),baseline);
  assert.deepEqual(restored.stats,h.stats);
  assert.deepEqual(restored.redo(),final);
  assert.deepEqual(restored.undo(),baseline);
  const all=createHistory(fixture);
  all.apply('wick',{coverage:btoa('\xff'.repeat(56)),path:[[0,0],[1,1]]});
  const fresh=createHistory(fixture);
  await fresh.recover(await all.checkpoint());
  assert.deepEqual(fresh.undo(),fixture);
  assert.deepEqual(fresh.redo(),all.scene);
});

test('wrong source, damaged redo, altered ids, invalid coverage, over-budget and stale restore fail atomically',async()=>{
  const h=createHistory(fixture);
  h.apply('sky',{color:'#111111'});
  h.apply('wick',{coverage:btoa('\xff'.repeat(56))});
  h.undo();
  const saved=await h.checkpoint();
  const other=createHistory(edit(fixture,'sky',{color:'#aabbcc'}));
  assert.notEqual(await other.storageKey(),await h.storageKey());
  await assert.rejects(other.recover(saved),/source/);
  await assert.rejects(createHistory(fixture,{byteBudget:1}).recover(saved),/byte budget/);
  const current=h.scene,stats=h.stats;
  const damaged=fn=>{
    const data=JSON.parse(saved.slice(65));
    fn(data);
    const payload=JSON.stringify(data);
    return createHash('sha256').update(payload).digest('hex')+'\n'+payload;
  };
  for (const bad of [saved.slice(0,-1),saved+'!',null,'x'.repeat(1048577),
    damaged(d=>d.cursor=99),
    damaged(d=>d.log[1]=JSON.stringify([2,[[99999,'x','y']]])),
    damaged(d=>d.log[1]=d.log[1].replace('////','AAAB')),
    damaged(d=>d.changes=[[0,[[7,'sky','sun']]]]),
    damaged(d=>d.log[0]='not json')]){
    assert.notEqual(bad,saved);
    await assert.rejects(h.recover(bad));
    assert.equal(h.scene,current);
    assert.deepEqual(h.stats,stats);
  }
  const pending=h.recover(saved);
  h.redo();
  await assert.rejects(pending,/changed during/);
  assert.equal(h.stats.redo,0);
});

test('Glasswater sparse multi-row brush history is reversible across a checkpoint',async t=>{
  const original=glasswater(), h=createHistory(original);
  const layer=original.layers.find(l=>l.id==='gate-0');
  const [, , w, height]=layer.rect;
  const bytes=Uint8Array.from(atob(layer.coverage),v=>v.charCodeAt(0));
  const controls=[layer.coverage];
  for(let i=0;i<96;i++){
    const x=i*37%(w-3), y=i*13%(height-3);
    for(let row=0;row<3;row++)for(let col=0;col<3;col++)bytes[(y+row)*w+x+col]^=255;
    const coverage=btoa(String.fromCharCode(...bytes));
    controls.push(coverage);
    h.apply(layer.id,{coverage});
  }
  assert.equal(h.stats.undo,96);
  const previous=layer.coverage.length*96;
  assert.ok(h.stats.bytes < previous/20);
  for(let i=0;i<20;i++)h.undo();
  const saved=await h.checkpoint(), restored=createHistory(original);
  await restored.recover(saved);
  const value=scene=>scene.layers.find(l=>l.id===layer.id).coverage;
  for(let i=75;i>=0;i--)assert.equal(value(restored.undo()),controls[i]);
  assert.deepEqual(restored.scene,original);
  for(let i=1;i<=96;i++)assert.equal(value(restored.redo()),controls[i]);
  t.diagnostic('96 × 3×3 strokes · prior mask characters '+previous+' · undo + redo '+h.stats.bytes+' B · checkpoint '+saved.length+' B');
});

test('checkpoint review isolates conflicting colours, independent fields and stale choices',async()=>{
  const a=createHistory(fixture),b=createHistory(fixture)
  a.apply('wick',{color:'#aaaaaa'})
  b.apply('wick',{rect:[22,11,8,7]})
  a.apply('sky',{color:'#777777'})
  b.apply('sky',{color:'#444444'})
  const saved=await b.checkpoint()
  const [ink,pose]=await a.compare(saved)
  assert.deepEqual(ink.conflicts,['ink'])
  assert.throws(()=>ink.apply('combine'),/resolution/)
  assert.equal(ink.preview('replace').layers[0].color,'#444444')
  assert.equal(a.scene.layers[0].color,'#777777')
  const preview=pose.preview('combine')
  preview.layers[2].rect[0]=0
  pose.apply('combine')
  assert.equal(a.scene.layers[2].color,'#aaaaaa')
  assert.equal(a.scene.layers[2].rect[0],22)
  assert.throws(()=>ink.apply('replace'),/expired/)
  a.undo()
  assert.equal(a.scene.layers[2].rect[0],23)
  assert.throws(()=>ink.preview('replace'),/expired/)
  await assert.rejects(a.compare(saved+' '),/checksum/)
  await assert.rejects(createHistory(glasswater()).compare(saved),/source/)
  assert.equal(await b.checkpoint(),saved)
})
test('mask review joins disjoint pixels and rejects destructive empty coverage',async()=>{
  const mask=bits=>btoa(String.fromCharCode(...bits.map(x=>255*x)))
  const base=structuredClone(fixture)
  base.layers.push({id:'arch',kind:'mask',rect:[0,0,4,1],color:'#dddddd',coverage:mask([1,1,0,0])})
  const a=createHistory(base),b=createHistory(base)
  a.apply('arch',{coverage:mask([1,0,0,0])})
  b.apply('arch',{coverage:mask([0,1,0,0])})
  let [row]=await a.compare(await b.checkpoint())
  assert.deepEqual(row.conflicts,['geometry'])
  b.apply('arch',{coverage:mask([1,1,0,1])})
  ;[row]=await a.compare(await b.checkpoint())
  assert.equal(row.own,1);assert.equal(row.added,1)
  row.apply('combine')
  assert.equal(a.scene.layers.at(-1).coverage,mask([1,0,0,1]))
  const restored=createHistory(base)
  await restored.recover(await a.checkpoint())
  restored.undo()
  assert.equal(restored.scene.layers.at(-1).coverage,mask([1,0,0,0]))
  const tiny=createHistory(base,{byteBudget:0})
  const other=createHistory(base,{byteBudget:0})
  other.apply('arch',{color:'#123456'})
  const [large]=await tiny.compare(await other.checkpoint())
  assert.throws(()=>large.apply('replace'),/undo budget/)
})

test('three-way review distinguishes a deliberate revert and preserves unresolved deltas across sessions',async()=>{
  const base=createHistory(fixture)
  base.apply('sky',{color:'#777777'})
  base.apply('wick',{color:'#111111'})
  const saved=await base.checkpoint()
  const a=createHistory(fixture),b=createHistory(fixture)
  await Promise.all([a.recover(saved),b.recover(saved)])
  a.apply('sky',{color:fixture.layers[0].color})
  a.apply('wick',{rect:[22,11,8,7]})
  a.apply('reflection',{seed:402})
  b.apply('sky',{color:'#444444'})
  b.apply('wick',{color:'#aaaaaa'})
  const incoming=await b.checkpoint()
  const [ink,pose,...others]=await a.compare(incoming,saved)
  assert.equal(others.length,0,'local-only edit is already settled')
  assert.deepEqual(ink.conflicts,['ink'])
  assert.deepEqual(pose.conflicts,[])
  assert.deepEqual((await a.compare(incoming))[0].conflicts,[])
  const before=a.scene
  pose.apply('combine')
  assert.equal(a.scene.layers[2].rect[0],22)
  assert.equal(a.scene.layers[2].color,'#aaaaaa')
  assert.deepEqual(a.unresolved,['sky'])
  assert.throws(()=>ink.remember(),/expired/)
  assert.equal(a.undo(),before)
  assert.deepEqual(a.unresolved,[])
  a.redo()
  const h=createHistory(fixture)
  await h.recover(await a.checkpoint())
  assert.deepEqual(h.scene,a.scene)
  const [pending]=h.resume()
  assert.deepEqual(pending.conflicts,['ink'])
  assert.equal(pending.preview('replace').layers[0].color,'#444444')
  pending.apply('keep')
  assert.deepEqual(h.unresolved,[])
  h.undo()
  assert.deepEqual(h.unresolved,['sky'])
  h.apply('sky',{color:'#777777'})
  const [changed]=h.resume()
  assert.deepEqual(changed.conflicts,[])
  changed.apply('combine')
  assert.equal(h.scene.layers[0].color,'#444444')
  h.undo()
  const reload=createHistory(fixture)
  await reload.recover(await h.checkpoint())
  assert.deepEqual(reload.unresolved,['sky'])
  reload.redo()
  assert.deepEqual(reload.unresolved,[])
  assert.equal(reload.scene.layers[0].color,'#444444')
})

test('review storage rejects wrong sources, corrupt alternatives, invalid hidden redo and oversized marks atomically',async()=>{
  const a=createHistory(fixture),b=createHistory(fixture)
  const ancestor=await a.checkpoint()
  b.apply('wick',{color:'#00ff00'})
  const text=await b.checkpoint()
  await assert.rejects(a.compare(text,await createHistory(glasswater()).checkpoint()),/source/)
  await assert.rejects(a.compare(text,ancestor+'x'),/checksum/)
  const tiny=createHistory(fixture,{byteBudget:0})
  const [small]=await tiny.compare(await (async()=>{
    const h=createHistory(fixture,{byteBudget:0})
    h.apply('wick',{color:'#abcdef'})
    return h.checkpoint()
  })(),ancestor)
  assert.throws(()=>small.remember(),/budget/)
  assert.deepEqual(tiny.unresolved,[])
  const [row]=await a.compare(text,ancestor)
  row.remember()
  assert.throws(()=>row.remember(),/expired/)
  assert.deepEqual(a.unresolved,['wick'])
  const held=await a.checkpoint()
  a.clearReview()
  assert.deepEqual(a.unresolved,[])
  const invalid=async(data)=>{
    const payload=JSON.stringify(data)
    await assert.rejects(a.recover(createHash('sha256').update(payload).digest('hex')+'\n'+payload))
    assert.deepEqual(a.unresolved,[])
    assert.equal(a.scene,fixture)
  }
  const doc=JSON.parse(held.slice(65))
  doc.marks[0][0]=0
  await invalid(doc)
  a.undo()
  a.undo()
  const hidden=JSON.parse((await a.checkpoint()).slice(65))
  const change=JSON.parse(hidden.log[0])
  change[3][0][2][1][0][0]=-1
  hidden.log[0]=JSON.stringify(change)
  await invalid(hidden)
  a.redo()
  assert.deepEqual(a.unresolved,['wick'])
  assert.equal(await a.compare(text,ancestor).then(rows=>rows[0].canRemember),false)
})

test('undecided brush strokes survive ordinary edits, history expiry and portable recovery',async()=>{
  const mask=bits=>btoa(String.fromCharCode(...bits.map(x=>255*x)))
  const original=structuredClone(fixture)
  original.layers.push({id:'arch',kind:'mask',rect:[0,0,4,1],color:'#dddddd',coverage:mask([1,1,1,0])})
  const base=createHistory(original)
  base.apply('arch',{coverage:mask([1,1,0,0])})
  const ancestor=await base.checkpoint()
  const a=createHistory(original),b=createHistory(original)
  a.apply('arch',{coverage:mask([1,0,0,0])})
  b.apply('arch',{coverage:mask([0,1,0,0])})
  const [row]=await a.compare(await b.checkpoint(),ancestor)
  assert.deepEqual(row.conflicts,['geometry'])
  row.remember()
  for(let i=1;i<=257;i++)a.apply('reflection',{seed:i})
  assert(a.stats.dropped>0)
  const h=createHistory(original)
  await h.recover(await a.checkpoint())
  const [conflict]=h.resume()
  assert.deepEqual(conflict.conflicts,['geometry'])
  assert.throws(()=>conflict.apply('combine'),/resolution/)
  h.apply('arch',{coverage:mask([1,0,0,1])})
  const [ready]=h.resume()
  assert.deepEqual(ready.conflicts,[])
  ready.apply('combine')
  assert.equal(h.scene.layers.at(-1).coverage,mask([0,0,0,1]))
  assert.equal(h.scene.layers[1].seed,257)
  h.undo()
  assert.deepEqual(h.unresolved,['arch'])
})
