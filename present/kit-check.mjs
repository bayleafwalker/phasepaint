// Optional local round-trip with the earlier queue edition. The archive stays local.
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {fromDrawing} from './import-drawing.mjs';
import {openCapture} from '../experiments/materials/host/capture.mjs';
import {createShow} from './show.mjs';
import {standalone} from './export.mjs';
import {chromium} from 'playwright';
import {mkdtempSync,writeFileSync,rmSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {pathToFileURL} from 'node:url';

const zip=process.argv[2];
if(!zip)throw Error('Supply the path to Phasepaint-queue-kit.zip');
const get=name=>execFileSync('python3',['-c',
  'import zipfile,sys; f=zipfile.ZipFile(sys.argv[1]); assert f.getinfo(sys.argv[2]).file_size<=2000000; sys.stdout.buffer.write(f.read(sys.argv[2]))',
  zip,'Phasepaint-queue-kit/'+name+'.json']);
const drawing=JSON.parse(get('Sorting-office.drawing'));
const temp=mkdtempSync(join(tmpdir(),'phasepaint-replay-'));
const browser=await chromium.launch({executablePath:process.env.CHROME||process.env.TEST_CHROME});
try{
  const c=await browser.newContext({reducedMotion:'reduce',offline:true});
  for(const name of ['One-attempt','Retries']){
    const recording=get(name+'.queue');
    const data=fromDrawing(drawing,recording,{replay:true});
    const run=openCapture(recording),show=createShow(data);
    const bound=[...drawing.items,...drawing.cues.flatMap(c=>c.items)].filter(o=>o.binding);
    assert.equal(new Set(bound.map(o=>o.binding.signal)).size,6);
    let readings=0;
    for(const o of bound){
      const shape=data.art[1].group.find(item=>item.id===o.id);
      const label=shape.group.find(n=>n.value!==undefined);
      assert.equal(label.text,'{} '+o.binding.signal);
      for(let ms=run.durationMs;ms>=0;ms-=run.step){
        const expected=run.at(ms)[o.binding.signal].value;
        assert.equal(show.sample(label.value,ms),expected);
        if(ms<run.durationMs)assert.equal(show.sample(label.value,ms+99),expected);
        readings++;
      }
    }
    const file=join(temp,name+'.html');
    writeFileSync(file,await standalone(data));
    const page=await c.newPage();
    const seen=[];
    page.on('request',req=>seen.push(req.url()));
    await page.goto(pathToFileURL(file).href);
    for(const ms of [data.duration,0,run.atMs,100,run.durationMs,0]){
      await page.locator('.scrub input').evaluate((input,t)=>{input.value=t;input.dispatchEvent(new Event('input'))},ms);
      const row=run.at(Math.min(ms,run.durationMs));
      for(const o of bound){
        const text=await page.locator('[data-id="'+o.id+'"]').textContent();
        assert.ok(text.endsWith(row[o.binding.signal].value+' '+o.binding.signal));
      }
    }
    assert.deepEqual(seen,[pathToFileURL(file).href]);
    await page.close();
    console.log(name,readings,'bound readings, replayed for',run.durationMs,'ms, saved reading at',run.atMs,'ms, final',run.at(run.durationMs).done.value,'delivered.');
  }
}finally{
  await browser.close();rmSync(temp,{recursive:true,force:true});
}
