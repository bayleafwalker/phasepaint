// Exercise a revision handoff using only the standalone UI and exchanged files.
import assert from 'node:assert/strict';
import {mkdtemp,readFile,rm,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {chromium} from 'playwright';
import {standaloneDesk} from '../offline/desk.mjs';
import {office} from '../host/office.mjs';
import {makeCapture} from '../host/capture.mjs';
import {simulate} from '../queue/model.mjs';
import {record} from '../recording/trace.mjs';

const root=await mkdtemp(join(tmpdir(),'phasepaint-revision-'));
const path=name=>join(root,name);
const requests=[],documents=[],errors=[];
const original=office();
const privateName='Private two-lane outage';
const rows=simulate({shared:true,outage:true}).samples;
const frameBytes=record(rows.length,8,100,i=>rows[i]);
const base64=Buffer.from(frameBytes).toString('base64');
const signals=['arrived','waiting','busy','delayed','done','dead'];
const json=async name=>JSON.parse(await readFile(path(name),'utf8'));
let browser;

async function open(name,width=1350){
  const page=await browser.newPage({offline:true,reducedMotion:'reduce',
    serviceWorkers:'block',viewport:{width,height:920}});
  page.setDefaultTimeout(7500);
  page.context().on('request',req=>requests.push([req.resourceType(),req.url()]));
  page.on('pageerror',err=>errors.push(String(err)));
  page.on('console',m=>{if(m.type()==='error')errors.push(m.text());});
  const url=pathToFileURL(path(name)).href;
  documents.push(['document',url]);
  await page.goto(url);
  assert.equal(await page.evaluate(()=>navigator.onLine),false);
  return page;
}

async function edit(source,cueIndex){
  const page=await open('desk.html');
  await page.setInputFiles('#file',path(source));
  await page.waitForFunction(()=>document.querySelector('#status').textContent.startsWith('Opened '));
  await page.setInputFiles('#capture-file',path('rush.queue.json'));
  await page.locator('#capture-panel').waitFor();
  await page.locator('#cues button').nth(cueIndex).click();
  return page;
}

async function save(page,name,button='save'){
  const [file]=await Promise.all([page.waitForEvent('download'),page.click('#'+button)]);
  await file.saveAs(path(name));
  const text=await readFile(path(name),'utf8');
  assert.ok(!text.includes(privateName)&&!text.includes(base64),'Private preview leaked into '+name);
}

async function readouts(page,container,expected){
  const nodes=page.locator(container+' [data-readout]');
  const pairs=await nodes.evaluateAll(list=>list.map(n=>[n.dataset.readout,n.textContent]));
  assert.equal(pairs.length,6);
  assert.deepEqual(Object.fromEntries(pairs),Object.fromEntries(signals.map((s,i)=>[s,String(expected[i])])));
}

try {
  await writeFile(path('desk.html'),standaloneDesk());
  await writeFile(path('original.json'),JSON.stringify(original));
  await writeFile(path('rush.queue.json'),makeCapture(privateName,5600,frameBytes));
  browser=await chromium.launch({executablePath:process.env.CHROME||process.env.TEST_CHROME});
  const artist=await edit('original.json',1);
  await readouts(artist,'#picture',[614,252,5,19,323,15]);
  await artist.click('#copy-cue');
  await artist.fill('#cue-title','Recovery detail');
  await artist.fill('#caption','Follow the return route after service resumes.');
  const shelf=await artist.getAttribute('#picture [data-signal="delayed"]','data-id');
  assert.notEqual(shelf,'shelf');
  await artist.selectOption('#pick',shelf);
  await artist.fill('#text','Retry later');
  await artist.selectOption('#binding','waiting');
  assert.equal(await artist.textContent('#picture [data-id="'+shelf+'"] [data-readout]'),'252');
  await artist.selectOption('#binding','delayed');
  await readouts(artist,'#picture',rows[56]);
  const wire=()=>artist.getAttribute('#picture [data-id="take"] polyline','points');
  const before=await wire();
  await artist.selectOption('#pick','worker');
  await artist.fill('#x','405');
  await artist.press('#x','Tab');
  const after=await wire();
  assert.notEqual(after,before);
  await artist.click('#undo');
  assert.equal(await wire(),before);
  await artist.click('#redo');
  assert.equal(await wire(),after);
  await artist.click('#delete');
  assert.match(await artist.textContent('#notice'),/connector/);

  // Draw a local underline. Use canvas coordinates so scaling cannot move the stroke.
  await artist.click('[data-tool=ink]');
  const stage=artist.locator('#stage');
  await stage.scrollIntoViewIfNeeded();
  const box=await stage.boundingBox();
  const point=(x,y)=>artist.mouse.move(box.x+x*box.width/960,box.y+y*box.height/540,{steps:5});
  await point(368,500);
  await artist.mouse.down();
  await point(494,505);
  await point(596,497);
  await artist.mouse.up();
  const ink=await artist.inputValue('#pick');
  assert.match(ink,/^ink-/);
  await save(artist,'detail.json');
  const detail=await json('detail.json');
  assert.deepEqual(detail.cues[1],original.cues[1],'Original retry cue must remain intact');
  assert.equal(detail.cues.length,4);
  assert.equal(detail.items.find(o=>o.id==='worker').x,405);
  const local=detail.cues[2].items;
  assert.deepEqual(local.find(o=>o.id===shelf).binding,{signal:'delayed',type:'u32',unit:'messages'});
  assert.ok(local.some(o=>o.id===ink&&o.points.length>=3));
  assert.ok(local.some(o=>o.from==='worker'&&o.to===shelf));
  assert.ok(local.some(o=>o.from===shelf&&o.to==='inbox'));
  await artist.context().close();

  const reviewer=await edit('detail.json',2);
  await reviewer.fill('#capture-time','10100');
  await readouts(reviewer,'#picture',[1080,402,5,4,649,20]);
  await reviewer.setInputFiles('#capture-file',{name:'broken.queue.json',mimeType:'application/json',buffer:Buffer.from('{}')});
  await reviewer.getByText('Keeping the previous recording.',{exact:false}).waitFor();
  await readouts(reviewer,'#picture',rows[101]);
  const proposal={drawing:detail.id,revision:detail.revision,edits:[
    {id:'worker',set:{text:'Lajittelu',lang:'fi'}},
    {id:shelf,set:{text:'Uusinta',lang:'fi'}},
    {id:'take',set:{period:2000}}
  ]};
  await reviewer.getByText('Review a proposed edit').click();
  await reviewer.fill('#proposal',JSON.stringify(proposal));
  await reviewer.click('#preview');
  for(const panel of ['#before','#after'])await readouts(reviewer,panel,rows[101]);
  await reviewer.click('#accept');
  await reviewer.click('#preview');
  assert.match(await reviewer.textContent('#notice'),/stale/);
  await save(reviewer,'approved.json');
  const expected=structuredClone(detail);
  expected.revision++;
  for(const {id,set} of proposal.edits)
    Object.assign([...expected.items,...expected.cues[2].items].find(o=>o.id===id),set);
  assert.deepEqual(await json('approved.json'),expected);
  await reviewer.context().close();

  const publisher=await edit('approved.json',2);
  for(const i of [101,56,170,0,56]){
    await publisher.fill('#capture-time',String(i*100));
    await readouts(publisher,'#picture',rows[i]);
  }
  await save(publisher,'reader.html','export');
  await publisher.context().close();
  await rm(path('rush.queue.json'));
  const reader=await open('reader.html',375);
  await readouts(reader,'#view',Array(6).fill('Unavailable'));
  assert.equal(await reader.getAttribute('#view [data-id="'+ink+'"]','aria-hidden'),'true');
  await reader.selectOption('#snapshot','retries');
  await readouts(reader,'#view',[900,57,5,8,764,66]);
  assert.match(await reader.textContent('ul'),/Lajittelu → Uusinta/);
  await reader.locator('nav button').nth(1).click();
  assert.equal(await reader.locator('#view [data-id="'+ink+'"]').count(),0);
  assert.match(await reader.textContent('ul'),/Lajittelu → Wait/);
  assert.equal(await reader.getAttribute('#view [data-id="take"] polyline','points'),after);
  assert.deepEqual(errors,[]);
  assert.deepEqual(requests,documents);
  console.log('Four cues, three offline editing sessions, six bindings, local ink, reviewed edits and cold reader passed.');
} finally {
  try { await browser?.close(); } finally { await rm(root,{recursive:true,force:true}); }
}
