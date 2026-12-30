import test from 'node:test';
import assert from 'node:assert/strict';
import {example} from './example.mjs';
import {validateDrawing} from './reader.mjs';
import {exportReader} from './present.mjs';
import {
  Journal, activeItems, allItems, bounds, deleteItem, duplicateCue, move, previewEdits,
} from './document.mjs';

const fresh=()=>structuredClone(example);
const proposal=(id,set)=>({drawing:'mail',revision:1,edits:[{id,set}]});

test('one material has named, independently accessible views',()=>{
  const d=validateDrawing(fresh());
  assert.equal(activeItems(d,'retry').find(o=>o.id==='worker'),d.items[1]);
  assert.ok(activeItems(d,'retry').some(o=>o.id==='shelf'));
  assert.ok(!activeItems(d,'drain').some(o=>o.id==='shelf'));
  d.items[1].text='Työntekijä';
  for (const c of d.cues) {
    const objects=activeItems(d,c.id);
    assert.equal(objects.find(o=>o.id==='worker').text,'Työntekijä');
    assert.equal(objects.find(o=>o.id==='take').to,'worker');
  }
  assert.throws(()=>deleteItem(d,'worker'),/connector/);
});

test('a duplicated cue refers to its own overlay and the original shared IDs',()=>{
  const d=fresh();
  const id=duplicateCue(d,'retry');
  validateDrawing(d);
  const items=d.cues.find(c=>c.id===id).items;
  const shelf=items.find(o=>o.text==='Wait');
  assert.notEqual(shelf.id,'shelf');
  assert.equal(items.find(o=>o.from==='worker').to,shelf.id);
  assert.equal(items.find(o=>o.to==='inbox').from,shelf.id);
  shelf.text='Wait here';
  assert.equal(allItems(d).find(o=>o.id==='shelf').text,'Wait');
});

test('ink and shapes move inside the authored viewport',()=>{
  const d=fresh(), o=d.items[0], stroke=d.cues[0].items.at(-1);
  move(o,2000,-100);
  assert.deepEqual([o.x,o.y],[760,114]);
  const before=bounds(stroke);
  move(stroke,-2000,2000);
  assert.deepEqual(bounds(stroke),{...before,x:0,y:540-before.h});
  validateDrawing(d);
});

test('preview is immutable, explicit and atomic, with a fresh undo revision',()=>{
  const journal=new Journal(fresh());
  const p=proposal('worker',{text:'検査員',tone:'rust'});
  const {candidate,changes}=previewEdits(journal.current,'normal',p);
  assert.equal(changes.length,2);
  assert.ok(changes.every(c=>c.shared));
  assert.equal(journal.current.items[1].text,'Worker');
  journal.set(candidate);
  assert.equal(journal.current.items[1].text,'検査員');
  journal.step(false);
  assert.equal(journal.current.items[1].text,'Worker');
  assert.equal(journal.current.revision,3);
  assert.throws(()=>previewEdits(journal.current,'normal',p),/stale/);
  journal.step(true);
  assert.equal(journal.current.items[1].text,'検査員');
  journal.commit(d=>d.items[1].text='A','label');
  journal.commit(d=>d.items[1].text='AB','label');
  journal.step(false);
  assert.equal(journal.current.items[1].text,'検査員');
  journal.commit(d=>d.items[1].size=30);
  assert.equal(journal.future.length,0);
});

test('locked, invisible, stale, dangling and model-changing proposals fail closed',()=>{
  const d=fresh();
  d.items[1].locked=true;
  const multi=proposal('inbox',{text:'Do not apply'});
  multi.edits.push({id:'worker',set:{size:26}});
  for (const invalid of [multi,proposal('review',{text:'Invisible'}),proposal('vanished',{size:40}),
    proposal('take',{to:'inbox'}),proposal('inbox',{queueLimit:1}),proposal('worker',{locked:false}),
    proposal('inbox',{text:'x'.repeat(2049)}),proposal('take',{period:1}),
    proposal('inbox',JSON.parse('{"__proto__":{}}')),proposal('inbox',{lang:'<script>'}),
    {...proposal('inbox',{size:28}),revision:0},{...proposal('inbox',{size:28}),drawing:'other'}]){
    assert.throws(()=>previewEdits(d,'normal',invalid));
  }
  assert.equal(d.items[0].text,'Inbox');
});

test('untrusted documents have bounded structure and resolve endpoints by ID',()=>{
  for (const change of [d=>d.format='unknown',d=>d.cues=[],d=>d.id='bad id',d=>d.cues[1].id='worker',
    d=>d.items[1].id='inbox',d=>d.items[0].x=-1,d=>d.items[0].size=Infinity,d=>d.items[3].from='review',
    d=>d.items[3].to='take',d=>d.items[0].url='example',d=>d.items[0].type='script',
    d=>d.items[0].tone='url(test)',d=>d.items[0].locked='no',d=>d.cues[0].items.at(-1).points=Array(1025).fill([0,0]),
    d=>d.items.push(...Array(257).fill({}))]){
    const d=fresh(); change(d);
    assert.throws(()=>validateDrawing(d));
  }
  assert.equal(validateDrawing(fresh()).title,'A letter in transit');
});

test('the offline reader quotes markup as text and leaves author-only locks behind',()=>{
  const d=fresh();
  d.items[1].locked=true;
  d.title='</script><script>window.injected=true</script>';
  const html=exportReader(d,'retry');
  assert.equal(html.match(/<script[ >]/g).length,2);
  assert.ok(!html.includes(d.title));
  const [delivered,first]=JSON.parse(html.match(/id="drawing">([^<]+)</)[1]);
  assert.equal(delivered.title,d.title);
  assert.equal(first,'retry');
  assert.ok(!Object.hasOwn(delivered.items[1],'locked'));
  assert.throws(()=>exportReader(d,'missing'));
});
