// Cold file:// starts only. Every document opens in a fresh offline profile.
import assert from 'node:assert/strict';
import {copyFile, mkdir, mkdtemp, readFile, rm, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {chromium} from 'playwright';
import {standaloneDesk} from '../offline/desk.mjs';
import {makeCapture} from '../host/capture.mjs';
import {simulate} from '../queue/model.mjs';
import {record} from '../recording/trace.mjs';

const tmp=await mkdtemp(join(tmpdir(),'Phasepaint cold start '));
const desk=join(tmp,'On the road','Drawing desk.html');
const requests=[],expected=[],errors=[];
let browser;
async function open(path,width=1280) {
  const context=await browser.newContext({offline:true,reducedMotion:'reduce',viewport:{width,height:900}});
  const url=pathToFileURL(path).href;
  expected.push(url);
  context.on('request',req=>requests.push(req.url()));
  const page=await context.newPage();
  page.setDefaultTimeout(7500);
  page.on('pageerror',err=>errors.push(String(err)));
  page.on('console',m=>{if(m.type()==='error')errors.push(m.text());});
  await page.goto(url);
  assert.equal(await page.evaluate(()=>navigator.onLine),false);
  return page;
}
async function save(page,id) {
  const [file]=await Promise.all([page.waitForEvent('download'),page.click('#'+id)]);
  const path=join(tmp,id,file.suggestedFilename());
  await file.saveAs(path);
  const text=await readFile(path,'utf8');
  assert.ok(!text.includes('Private Saturday run')&&!text.includes(frames),'recording escaped preview');
  return path;
}
const rows=simulate({rate:120,bad:0}).samples;
const trace=record(rows.length,8,100,i=>rows[i]), frames=Buffer.from(trace).toString('base64');
const label='Lähetys </script><b id="unexpected">post</b>';
async function literal(page) {
  assert.equal(await page.locator('foreignObject div').first().textContent(),label);
  assert.equal(await page.locator('#unexpected').count(),0);
}
try {
  const original=join(tmp,'built.html');
  await writeFile(original,standaloneDesk());
  await mkdir(join(tmp,'On the road'));
  await copyFile(original,desk);
  await rm(original);
  browser=await chromium.launch({executablePath:process.env.CHROME});
  const page=await open(desk);
  await page.click('#new');
  await page.locator('[data-tool=box]').press('Shift+Enter');
  await page.fill('#text',label);
  await page.selectOption('#binding','waiting');
  await literal(page);

  await page.click('[data-tool=ink]');
  const stage=page.locator('#stage');
  await stage.scrollIntoViewIfNeeded();
  const {x,y}=await stage.boundingBox();
  await page.mouse.move(x+60,y+70);await page.mouse.down();
  await page.mouse.move(x+120,y+50,{steps:5});
  await page.mouse.move(x+152,y+73,{steps:4});await page.mouse.up();
  const ink='#picture [data-id^="ink-"] polyline';
  const line=await page.getAttribute(ink,'points');
  await stage.press('Control+z');
  assert.equal(await page.locator(ink).count(),0);
  await stage.press('Control+Shift+z');
  assert.equal(await page.getAttribute(ink,'points'),line);

  const recording=join(tmp,'Saturday rush.queue.json');
  await writeFile(recording,makeCapture('Private Saturday run',10000,trace));
  await page.setInputFiles('#capture-file',recording);
  await page.locator('#capture-time').waitFor();
  const waiting='[data-readout=waiting]';
  for(const [key,value] of [['',199],['ArrowRight',189],['End',0]]){
    if(key)await page.press('#capture-time',key);
    assert.equal(await page.textContent(waiting),String(value));
  }
  const source=await save(page,'save'), output=await save(page,'export');
  await page.context().close();
  await rm(recording);

  const again=await open(desk);
  await again.setInputFiles('#file',source);
  await again.locator(ink).waitFor();
  await literal(again);
  await again.selectOption('#pick',JSON.parse(await readFile(source,'utf8')).items[0].id);
  assert.equal(await again.inputValue('#binding'),'waiting');
  await again.fill('#text','Edited again');
  assert.equal(await again.textContent('foreignObject div'),'Edited again');
  await again.context().close();
  await rm(desk);await rm(source);

  const reader=await open(output,375);
  await literal(reader);
  // Every authored object remains discoverable to an assistive reader after
  // export. Bound objects expose their signal state; ink is intentionally
  // decorative and must not become a second reading of the same drawing.
  const spoken = await reader.locator('#view [role="img"]').evaluateAll(nodes =>
    nodes.map(node => node.getAttribute('aria-label') || ''));
  assert.ok(spoken.some(name => name.startsWith(label)), 'the authored label is exposed');
  assert.ok(spoken.some(name => name.includes('waiting') && name.includes('Unavailable')),
    'the bound label exposes missing-signal state');
  assert.equal(await reader.getAttribute('#view [data-id^="ink-"]','aria-hidden'),'true');
  assert.equal(await reader.textContent(waiting),'Unavailable');
  assert.equal(await reader.getAttribute('#view polyline','points'),line);
  await reader.selectOption('#snapshot','valid');
  assert.equal(await reader.textContent(waiting),'0');
  assert.deepEqual(errors,[]);
  assert.deepEqual(requests,expected,'only the three local documents should be requested');
  console.log('Cold offline desk, keyboard creation, ink undo/redo, recorded waits 199 → 189 → 0, source re-edit and isolated reader passed. Three local navigations only.');
} finally {
  await browser?.close();
  await rm(tmp,{recursive:true,force:true});
}
