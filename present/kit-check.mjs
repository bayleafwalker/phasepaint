// Optional local round-trip with the earlier queue edition. The archive stays local.
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {fromDrawing} from './import-drawing.mjs';
import {openCapture} from '../experiments/materials/host/capture.mjs';
import {createShow} from './show.mjs';
import {standalone,illustrated} from './export.mjs';
import {workshop} from './offline.mjs';
import {chromium} from 'playwright';
import {mkdtempSync,readFileSync,writeFileSync,rmSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {pathToFileURL} from 'node:url';

const zip=process.argv[2];
if(!zip)throw Error('Supply the path to Phasepaint-queue-kit.zip');
const get=name=>execFileSync('python3',['-c',
  'import zipfile,sys; f=zipfile.ZipFile(sys.argv[1]); assert f.getinfo(sys.argv[2]).file_size<=2000000; sys.stdout.buffer.write(f.read(sys.argv[2]))',
  zip,'Phasepaint-queue-kit/'+name+'.json']);
const drawingBytes=get('Sorting-office.drawing'),drawing=JSON.parse(drawingBytes);
const bound=[...drawing.items,...drawing.cues.flatMap(c=>c.items)].filter(o=>o.binding);
assert.equal(new Set(bound.map(o=>o.binding.signal)).size,6);
const temp=mkdtempSync(join(tmpdir(),'phasepaint-replay-'));
const browser=await chromium.launch({executablePath:process.env.CHROME||process.env.TEST_CHROME});
try{
  const c=await browser.newContext({reducedMotion:'reduce',offline:true,acceptDownloads:true});
  const errors=[];
  c.setDefaultTimeout(9000);
  c.on('page',p=>{
    p.on('pageerror',e=>errors.push(String(e)));
    p.on('console',m=>{if(m.type()==='error')errors.push(m.text())});
  });
  const workshopFile=pathToFileURL(join(temp,'workshop.html'));
  writeFileSync(workshopFile,await workshop(url=>readFileSync(url,'utf8')));
  const json=(name,buffer)=>({name:name+'.json',mimeType:'application/json',buffer});
  async function guide(name,data,recording,run){
    const p=await c.newPage(),requests=[];
    p.on('request',req=>requests.push(req.url()));
    await p.goto(workshopFile.href);
    await p.locator('#choose').click();
    const [picker]=await Promise.all([p.waitForEvent('filechooser'),p.getByText('Open local files',{exact:true}).click()]);
    const files=[json('Drawing',drawingBytes)];
    if(recording)files.push(json('Capture',recording));
    await picker.setFiles(files);
    if(recording)await p.getByText('Play the recording',{exact:true}).click();
    await p.locator('#panel').waitFor({state:'hidden'});
    await p.locator('#export').click();
    const [save]=await Promise.all([p.waitForEvent('download'),p.getByText('Illustrated guide',{exact:true}).click()]);
    const dest=join(temp,name+'-guide.html');
    await save.saveAs(dest);
    const saved=readFileSync(dest,'utf8'),built=await illustrated(data);
    if(saved!==built){
      let i=0;
      while(saved[i]===built[i])i++;
      assert.fail('Unexpected guide contents for '+name+' at offset '+i);
    }
    const url=pathToFileURL(dest).href;
    await p.goto(url);
    const entries=[];
    for(const section of await p.locator('section').all()){
      await section.scrollIntoViewIfNeeded();
      await section.locator('svg').waitFor();
      const values=await section.evaluate((root,{ids,step})=>{
        const input=root.querySelector('input'),rows=[];
        for(let ms=Math.ceil(+input.min/step)*step;ms<=+input.max;ms+=step){
          input.value=ms;
          input.dispatchEvent(new Event('input'));
          rows.push([ms,ids.map(id=>root.querySelector('[data-id="'+id+'"]').textContent)]);
        }
        return rows;
      },{ids:bound.map(o=>o.id),step:run?.step||1000});
      entries.push(...values);
    }
    let zero=false;
    for(const [ms,values] of entries){
      const row=run?.at(Math.min(ms,run.durationMs));
      for(const [i,{binding:{signal}}] of bound.entries()){
        if(row?.[signal].value===0)zero=true;
        const label=row?row[signal].value+' '+signal:'Unavailable';
        assert(values[i].endsWith(label),name+' '+ms+' '+label);
      }
    }
    assert.equal(entries.length,Math.floor(data.duration/(run?.step||1000))+1);
    assert.equal(zero,!!run);
    assert.deepEqual(requests,[workshopFile.href,url]);
    console.log(name,'guide checked',entries.length*bound.length,'on-screen labels');
    await p.close();
  }
  await guide('Missing',fromDrawing(drawing));
  for(const name of ['One-attempt','Retries']){
    const recording=get(name+'.queue');
    const data=fromDrawing(drawing,recording,{replay:true});
    const run=openCapture(recording),show=createShow(data);
    await guide(name,data,recording,run);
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
  assert.deepEqual(errors,[]);
}finally{
  await browser.close();rmSync(temp,{recursive:true,force:true});
}
