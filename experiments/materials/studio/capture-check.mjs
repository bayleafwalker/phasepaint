import assert from 'node:assert/strict';
import {mkdtemp,readFile,rm} from 'node:fs/promises';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {chromium} from 'playwright';
import {simulate} from '../queue/model.mjs';
import {makeCapture} from '../host/capture.mjs';
import {record} from '../recording/trace.mjs';
import {testHost} from './test-host.mjs';

const rows=simulate({}).samples;
const frames=record(rows.length,8,100,i=>rows[i]);
const retries=makeCapture('Retries',10000,frames);
const temp=await mkdtemp(new URL('./.capture-check-',import.meta.url));
const {server,origin}=await testHost();
let browser,standalone;

async function download(page,id) {
  const [file]=await Promise.all([page.waitForEvent('download'),page.click('#'+id)]);
  const name=join(temp,file.suggestedFilename());
  await file.saveAs(name);
  return name;
}

try {
  browser=await chromium.launch({executablePath:process.env.CHROME});
  const context=await browser.newContext({reducedMotion:'reduce'});
  const requests=[],errors=[];
  context.on('request',req=>requests.push(req.url()));
  context.on('page',page=>{
    page.setDefaultTimeout(7500);
    page.on('pageerror',err=>errors.push(String(err)));
    page.on('console',m=>{ if(m.type()==='error')errors.push(m.text()); });
  });
  const page=await context.newPage();
  const el=id=>page.locator('#'+id);
  const number=key=>page.locator('#picture [data-readout="'+key+'"]').first().textContent();
  const importFile=async (data,name='review.queue.json')=>{
    await el('capture-file').setInputFiles({name,mimeType:'application/json',buffer:Buffer.from(data)});
  };
  const error=async(data,pattern,name)=>{
    const prior=await el('capture-clock').textContent();
    await importFile(data,name);
    await el('capture-error').filter({hasText:pattern}).waitFor();
    assert.equal(await el('capture-clock').textContent(),prior);
  };
  await page.goto(origin);
  await el('capture-open').waitFor();
  for(const name of ['host/capture','host/signals','recording/trace']){
    assert.ok(requests.some(r=>r.endsWith('/'+name+'.mjs')),'preloaded '+name);
  }
  assert.ok(requests.every(r=>new URL(r).origin===new URL(origin).origin));
  requests.length=0;
  await context.setOffline(true);

  await el('snapshot').selectOption('valid');
  assert.equal(await number('waiting'),'0');
  await error('{',/Malformed JSON/);
  assert.match(await el('capture-status').textContent(),/Fixed sample unchanged/);
  assert.equal(await number('waiting'),'0');
  const revision=await el('revision').textContent();
  const markTime=await el('time').inputValue();
  const [picker]=await Promise.all([page.waitForEvent('filechooser'),el('capture-open').click()]);
  await picker.setFiles({name:'retries.queue.json',mimeType:'application/json',buffer:Buffer.from(retries)});
  await el('capture-panel').waitFor();
  assert.match(await el('capture-status').textContent(),/Retries\s*10\.0 s \/ 17\.0 s/);
  assert.equal(await el('capture-time').inputValue(),'10000');
  assert.equal(await number('waiting'),'57');
  assert.ok(await el('snapshot').isHidden());
  assert.equal(await el('revision').textContent(),revision,'import is a preview, not an edit');
  if (process.env.SCREENSHOT) await page.screenshot({path:process.env.SCREENSHOT,fullPage:true});

  // Drive the public range from the first to the last recorded sample.
  const actual=await el('capture-time').evaluate(input=>{
    const values=[];
    const field=document.querySelector('#picture [data-readout=waiting]');
    for(let ms=0;ms<=+input.max;ms+=+input.step){
      input.valueAsNumber=ms;
      input.dispatchEvent(new Event('input',{bubbles:true}));
      if (!field.isConnected) throw Error('A queue seek replaced the SVG');
      values.push(Number(field.textContent));
    }
    return values;
  });
  assert.deepEqual(actual,rows.map(r=>r[1]));
  await el('capture-reset').click();
  await el('capture-time').press('ArrowLeft');
  assert.equal(await el('capture-time').inputValue(),'9900');
  assert.equal(await number('waiting'),String(rows[99][1]));
  assert.equal(await el('time').inputValue(),markTime);
  assert.equal(await el('revision').textContent(),revision);
  await el('time').fill('2400');
  assert.equal(await el('capture-time').inputValue(),'9900');

  // Change the drawing without moving the held recording.
  await el('binding').selectOption('done');
  await el('text').fill('Sorted');
  assert.equal(await number('done'),String(rows[99][4]));
  await el('undo').click();
  assert.equal(await el('text').inputValue(),'Worker');
  assert.equal(await number('done'),String(rows[99][4]));
  await el('redo').click();
  await page.locator('#cues button').nth(1).click();
  assert.equal(await el('capture-time').inputValue(),'9900');
  assert.equal(await number('done'),String(rows[99][4]));
  await page.getByText('Review a proposed edit').click();
  await el('sample').click();await el('preview').click();
  for(const where of ['before','after']){
    assert.equal(await el(where).locator('[data-readout=done]').textContent(),String(rows[99][4]));
  }
  await el('discard').click();

  // Every failed replacement retains the previous good row and identifies it.
  await error(retries,/Choose a .queue.json/,'wrong.json');
  await error(Buffer.alloc(2_000_001),/2 MB/);
  await error('{}',/Unknown queue file/);
  const corrupt=JSON.parse(new TextDecoder().decode(retries));
  corrupt.frames=Buffer.from(record(rows.length,8,100,i=>{
    const row=[...rows[i]];
    if (i===72) row[1]++;
    return row;
  })).toString('base64');
  await error(JSON.stringify(corrupt),/Invalid queue sample/);
  assert.match(await el('capture-status').textContent(),/Keeping the previous recording/);
  assert.equal(await number('done'),String(rows[99][4]));

  const privateName='Demo-001-<b>Preview</b>-'+('private'.repeat(34));
  await importFile(makeCapture(privateName,5400,frames));
  await el('capture-name').filter({hasText:'Demo-001'}).waitFor();
  assert.equal(await el('capture-name').locator('b').count(),0);
  assert.equal(await el('capture-error').textContent(),'');
  assert.equal(await el('capture-time').inputValue(),'5400');
  assert.equal(await number('done'),String(rows[54][4]));
  for(const width of [320,375,780,1280]){
    await page.setViewportSize({width,height:820});
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'narrow capture UI at '+width);
  }
  const printed=await page.evaluate(()=>{
    window.dispatchEvent(new Event('beforeprint'));
    const text=document.querySelector('.sheets').textContent;
    window.dispatchEvent(new Event('afterprint'));
    return text;
  });
  assert.ok(printed.includes('Unavailable') && !printed.includes('Demo-001'));
  const source=await download(page,'save'), output=await download(page,'export');
  for(const path of [source,output]){
    const text=await readFile(path,'utf8');
    assert.ok(!text.includes('Demo-001') && !text.includes('capture.mjs') &&
      !text.includes(JSON.parse(new TextDecoder().decode(retries)).frames),'preview material escaped');
  }
  const doc=JSON.parse(await readFile(source,'utf8'));
  assert.equal(doc.items.find(o=>o.id==='worker').binding.signal,'done');
  const reader=await context.newPage();
  await reader.goto(pathToFileURL(output).href);
  assert.equal(await reader.locator('#snapshot').inputValue(),'missing');
  assert.equal(await reader.locator('[data-readout=done]').textContent(),'Unavailable');
  await el('capture-close').click();
  assert.equal(await el('snapshot').inputValue(),'valid');
  assert.equal(await el('capture-time').inputValue(),'0');
  assert.equal(await el('capture-time').getAttribute('aria-valuetext'),null);
  assert.equal(await number('waiting'),'0');
  await importFile(retries);await el('capture-panel').waitFor();
  await el('file').setInputFiles(source);
  await el('capture-panel').waitFor({state:'hidden'});
  assert.equal(await el('capture-name').textContent(),'');
  assert.deepEqual(requests,[pathToFileURL(output).href]);
  assert.deepEqual(errors,[]);

  // The desk can also be hosted alone. Missing add-on imports must never
  // block the two built-in snapshots, source editing or reader export.
  standalone=await testHost(false);
  const plain=await browser.newPage({reducedMotion:'reduce'});
  plain.on('pageerror',err=>errors.push(String(err)));
  const missing=plain.waitForResponse(r=>r.url().endsWith('/host/capture.mjs')&&r.status()===404);
  await plain.goto(standalone.origin);
  await missing;
  assert.ok(await plain.locator('#capture-actions').isHidden());
  await plain.locator('#text').fill('Working offline');
  await plain.selectOption('#snapshot','valid');
  assert.equal(await plain.locator('[data-readout=waiting]').textContent(),'0');
  assert.equal(await plain.locator('[data-id=worker]').textContent(),'Working offline');
  await download(plain,'export');
  assert.deepEqual(errors,[]);
  console.log('Passed offline capture preview, '+actual.length+' sampled waits, rejected replacements, editing, privacy, narrow layouts and standalone fallback.');
} finally {
  await browser?.close();
  server.close();standalone?.server.close();
  await rm(temp,{recursive:true,force:true});
}
