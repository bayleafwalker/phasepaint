// Run after the default publish. Everything below opens directly from disk.
import assert from 'node:assert/strict';
import {mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {chromium} from 'playwright';
import {standaloneDesk} from '../offline/desk.mjs';
import {starters} from '../offline/field.mjs';
import {build} from '../offline/bundle.mjs';

const dir=mkdtempSync(join(tmpdir(),'phasepaint-field-'));
const file=name=>join(dir,name);
// Optionally replay the files taken out of the actual ZIP. Verify the
// supplied edition against the build before opening anything in Chromium.
const kit=process.argv[2]&&resolve(process.argv[2]);
function load(name,expected){
  if(!kit)return expected;
  const bytes=readFileSync(join(kit,name));
  assert.ok(bytes.equals(Buffer.from(expected)),'Unexpected publication input '+name);
  return bytes;
}
const requests=[],documents=[],errors=[];
const launch=()=>chromium.launch({executablePath:process.env.CHROME||process.env.TEST_CHROME});
let browser;
async function open(name) {
  const page=await browser.newPage({offline:true,reducedMotion:'reduce',acceptDownloads:true,serviceWorkers:'block'});
  page.setDefaultTimeout(7500);
  page.context().on('request',r=>requests.push([r.resourceType(),r.url()]));
  page.on('pageerror',e=>errors.push(String(e)));
  page.on('console',m=>{if(m.type()==='error')errors.push(m.text());});
  const url=pathToFileURL(file(name)).href;
  documents.push(['document',url]);
  await page.goto(url);
  return page;
}
async function save(page,id,name) {
  const [download]=await Promise.all([page.waitForEvent('download'),page.click('#'+id)]);
  await download.saveAs(file(name));
  return file(name);
}
const waiting=(page,n)=>page.waitForFunction(value=>
  document.querySelector('[data-id="inbox"] [data-readout="waiting"]')?.textContent===String(value),n);
const json=path=>JSON.parse(readFileSync(path,'utf8'));
const label='Saapuneet';

try {
  writeFileSync(file('talk.html'),load('Letters-after-dark.html',build()));
  writeFileSync(file('desk.html'),load('Drawing-desk.html',standaloneDesk()));
  for(const [name,data] of Object.entries(starters()))writeFileSync(file(name),load(name,data));
  browser=await launch();
  const talk=await open('talk.html');
  await talk.click('#drawing');
  await waiting(talk,57);
  await talk.click('#mapping summary');
  // Save a non-default observation so the desk's built-in preview cannot pass.
  await talk.press('#route-time','ArrowRight');
  await waiting(talk,49);
  const source=await save(talk,'save-source','mail.drawing.json');
  const capture=await save(talk,'save-run','retries.queue.json');

  const desk=await open('desk.html');
  await desk.setInputFiles('#file',source);
  await desk.waitForFunction(()=>document.querySelector('#status').textContent.startsWith('Opened '));
  assert.deepEqual(json(source),json(file('Sorting-office.drawing.json')));
  await desk.setInputFiles('#capture-file',file('One-attempt.queue.json'));
  await waiting(desk,0);
  await desk.setInputFiles('#capture-file',file('Retries.queue.json'));
  await waiting(desk,57);
  await desk.setInputFiles('#capture-file',capture);
  await waiting(desk,49);
  assert.equal(await desk.inputValue('#capture-time'),'10100');
  const x=async ms=>{
    await desk.fill('#time',String(ms));
    return desk.getAttribute('#picture [data-id="take"] circle','cx');
  };
  const start=await x(620);
  assert.notEqual(await x(1420),start);
  assert.equal(await x(2220),start,'The moving mark repeats every 1,600 ms');
  await desk.selectOption('#pick','inbox');
  await desk.fill('#text',label);
  const edited=await save(desk,'save','edited.drawing.json');
  const expected=json(source);
  expected.items.find(o=>o.id==='inbox').text=label;
  expected.revision++;
  assert.deepEqual(json(edited),expected,'Only the label and revision change');

  await talk.setInputFiles('#route-file',edited);
  await talk.getByText(label,{exact:true}).waitFor();
  await waiting(talk,49);
  await save(talk,'save-talk','revised.html');
  await browser.close();

  // A new browser process has no open tabs or cached state from the desk.
  browser=await launch();
  const fresh=await open('revised.html');
  await waiting(fresh,57);
  assert.equal(await fresh.inputValue('#route-time'),'10000');
  assert.equal(await fresh.getAttribute('#sketch [data-id="take"]','aria-label'),label+' → Worker');
  await fresh.click('#next');
  await waiting(fresh,0);
  await fresh.click('#prev');
  await waiting(fresh,57);
  await fresh.click('#mapping summary');
  assert.deepEqual(json(await save(fresh,'save-source','reopened.json')),expected);
  await fresh.press('#route-time','ArrowRight');
  await waiting(fresh,49);
  assert.deepEqual(json(await save(fresh,'save-run','again.queue.json')),json(capture));
  assert.deepEqual(errors,[]);
  assert.deepEqual(requests,documents,'Only the three file documents may load');
  console.log('Offline desk → revised talk passed. Three local document loads, no other requests.');
}finally{
  try { await browser?.close(); } finally { rmSync(dir,{recursive:true,force:true}); }
}
