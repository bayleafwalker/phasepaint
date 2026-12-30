import {chromium} from 'playwright';
import assert from 'node:assert/strict';
import {mkdtempSync,readFileSync,rmSync,existsSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {pathToFileURL} from 'node:url';
import {execFileSync} from 'node:child_process';
import {office} from '../experiments/materials/host/office.mjs';
import {makeCapture} from '../experiments/materials/host/capture.mjs';
import {record} from '../experiments/materials/recording/trace.mjs';
import {createShow} from './show.mjs';

const base=new URL(process.argv[2]||'http://127.0.0.1:8792/present/');
const dir=mkdtempSync(join(tmpdir(),'phasepaint-show-'));
const errors=[];
const browser=await chromium.launch({executablePath:process.env.CHROME||process.env.TEST_CHROME});
function watch(context){
  context.setDefaultTimeout(7500);
  context.on('page',p=>{
    p.on('pageerror',e=>errors.push(String(e)));
    p.on('console',m=>{if(m.type()==='error')errors.push(m.text())});
    p.on('dialog',d=>d.accept());
  });
}
try{
  const c=await browser.newContext({offline:base.protocol==='file:',reducedMotion:'reduce',acceptDownloads:true,viewport:{width:1380,height:840}});
  watch(c);
  const issued=[];c.on('request',req=>issued.push(req.url()));
  const p=await c.newPage();
  const el=q=>p.locator(q);
  const text=s=>p.getByText(s,{exact:true});
  async function revise(label,value){
    const input=p.getByLabel(label,{exact:true});
    await input.fill(value);await input.press('Tab');
  }
  async function save(title,name,pin=false,notes=false){
    await el('#export').click();
    if(pin)await p.getByLabel('Start paused',{exact:false}).check();
    if(notes)await p.getByLabel('Include speaker notes',{exact:false}).check();
    const [download]=await Promise.all([p.waitForEvent('download'),el('.row b').filter({hasText:new RegExp('^'+title+'$')}).click()]);
    const file=join(dir,name);
    await download.saveAs(file);
    return file;
  }
  async function choose(files){
    await el('#choose').click();
    const [picker]=await Promise.all([p.waitForEvent('filechooser'),text('Open local files').click()]);
    await picker.setFiles(files);
  }
  async function seek(t){
    await el('.scrub input').evaluate((input,t)=>{
      input.value=t;input.dispatchEvent(new Event('input',{bubbles:true}));
    },t);
  }
  await p.goto(new URL('?show=lock&at=12250&air=1555',base).href);
  await el('.art svg').waitFor();
  assert.equal(await el('[data-id=gauge]').textContent(),'2 m');
  await el('#edit').click();
  const title='Lift <one> & </script><script>window.leak=1</script>';
  await revise('Heading',title);
  assert.equal(await el('h1').textContent(),title);
  await revise('Speaker notes','Private draft notes • 315');
  await revise('Duration (ms)','9600');
  assert.equal(await el('.scrub input').getAttribute('max'),'36000');
  await el('#undo').click();
  assert.equal(await el('.scrub input').getAttribute('max'),'34000');
  await el('#redo').click();
  assert.equal(await el('.scrub input').getAttribute('max'),'36000');
  await text('Split cue').click();
  assert.equal(await el('#chapters button').count(),7);
  await text('Remove cue').click();
  assert.equal(await el('#chapters button').count(),6);
  await el('[data-tab=style]').click();
  await p.getByLabel('red',{exact:true}).evaluate(input=>{
    input.value='#8877dd';input.dispatchEvent(new Event('change'));
  });
  assert.ok(await el('path[fill="#8877dd"]').count());
  await el('[data-tab=art]').click();
  await text('+ Label').click();
  await revise('Text','Inspection');
  const label=el('.art [data-selected]');
  assert.equal(await label.textContent(),'Inspection');
  await p.getByLabel('Record position').check();
  await seek(18000);
  const start=await label.boundingBox();
  await p.mouse.move(start.x+start.width/2,start.y+start.height/2);
  await p.mouse.down();
  await p.mouse.move(start.x+start.width/2+57,start.y+start.height/2+31,{steps:9});
  await p.mouse.up();
  const end=await label.boundingBox();
  assert.ok(Math.abs(end.x-start.x-57)<1 && Math.abs(end.y-start.y-31)<1);
  await seek(0);
  assert.ok(Math.abs((await label.boundingBox()).x-start.x)<1);
  await seek(12250);
  await el('[data-tab=raw]').click();
  await el('.source').fill('{"format":"malformed"}');
  await text('Apply JSON').click();
  await el('.warning').waitFor();
  assert.equal(await el('h1').textContent(),title);
  await el('#edit').click();
  const html=await save('Presentation','cold.html',true);
  const small=await save('Animated figure','figure.html',true);
  const full=await save('Presentation','notes.html',true,true);
  const kit=await save('Website kit','web.zip');
  const still=await save('Current frame','step.svg');
  const source=await save('Editable source','revision.show.json');
  const data=JSON.parse(readFileSync(source));
  assert.equal(data.cues[2].notes,'Private draft notes • 315');
  assert.equal(data.cues[2].title,title);
  assert.equal(data.palette.red,'#8877dd');
  const engine=createShow(data);
  assert.ok(engine.sample(data.art.at(-1).x,18000)>600);
  assert.equal(engine.sample(data.art.at(-1).x,0),600);
  assert.ok(readFileSync(full,'utf8').includes('Private draft notes'));
  for(const file of [html,small,still])assert.ok(!readFileSync(file,'utf8').includes('Private draft notes'));
  execFileSync('python3',['-m','zipfile','-e',kit,dir]);
  assert.ok(!readFileSync(join(dir,'show.json'),'utf8').includes('Private draft notes'));
  await choose(source);
  await el('#panel').waitFor({state:'hidden'});
  await seek(12250);
  assert.equal(await el('h1').textContent(),title);
  const json=(name,v)=>({name,mimeType:'application/json',buffer:Buffer.from(JSON.stringify(v))});
  await choose(json('bad.show.json',{...data,art:[{text:'bad',onclick:'throw Error()'}]}));
  await el('#error').waitFor();
  await el('.dismiss').click();
  assert.equal(await el('h1').textContent(),title);
  const recording=makeCapture('Restricted name',100,record(3,8,100,i=>[
    [8,2,2,1,3,0,0,0],[11,0,3,2,5,1,0,0],[11,0,0,0,10,1,0,0]
  ][i]));
  await choose([json('desk.drawing.json',office()),
    {name:'retries.queue.json',mimeType:'application/json',buffer:Buffer.from(recording)}]);
  await text('Keep the saved reading').click();
  await el('[data-id=inbox]').waitFor();
  assert.match(await el('[data-id=inbox]').textContent(),/0 waiting/);
  const imported=await save('Editable source','office.json');
  assert.ok(!readFileSync(imported,'utf8').includes('Restricted name'));
  await choose([json('desk.drawing.json',office()),
    {name:'retries.queue.json',mimeType:'application/json',buffer:Buffer.from(recording)}]);
  await text('Play the recording').click();
  await el('#panel').waitFor({state:'hidden'});
  assert.match(await el('[data-id=inbox]').textContent(),/2 waiting/);
  await p.getByRole('button',{name:'Inspect the saved reading'}).click();
  assert.match(await el('[data-id=inbox]').textContent(),/0 waiting/);
  await seek(200);
  assert.match(await el('[data-id=delivered]').textContent(),/10 done/);
  await seek(99);
  assert.match(await el('[data-id=inbox]').textContent(),/2 waiting/);
  const replayed=await save('Editable source','replay.json');
  assert.ok(!readFileSync(replayed,'utf8').includes('Restricted name'));
  await el('#choose').click();await text('New presentation').click();
  await el('#editor').waitFor();
  await el('#edit').click();
  for(const [part,pos] of [['sensor','1100'],['relay','3450'],['lamp','6500']]){
    await p.getByRole('button',{name:'Show the '+part}).click();
    assert.equal(await el('.scrub input').inputValue(),pos);
  }
  await el('#edit').click();
  await text('Objects').click();
  for(const name of ['+ Box','+ Flow']){
    await text(name).click();await text('Duplicate').click();await text('Remove').click();
  }
  assert.equal(await el('[data-id^="box-"]').count(),1);
  assert.equal(await el('[data-id^="flow-"]').count(),1);
  await text('Areas').click();
  await seek(3900);
  await text('Draw area').click();
  const bounds=await el('.art svg').boundingBox();
  const point=(x,y)=>p.mouse.move(bounds.x+x*bounds.width/1200,bounds.y+y*bounds.height/600,{steps:5});
  await point(500,260);await p.mouse.down();await point(700,430);await p.mouse.up();
  await revise('Accessible label','Inspect the relay');
  await p.getByLabel('Jump to cue').selectOption('3000');
  await el('#edit').click();
  await seek(0);
  await p.getByRole('button',{name:'Inspect the relay'}).click();
  assert.equal(await el('.scrub input').inputValue(),'3000');
  await el('#edit').click();await text('Areas').click();
  await p.getByLabel('Interactive area',{exact:true}).selectOption({label:'4. Inspect the relay'});
  await p.getByLabel('Action',{exact:true}).selectOption('x');
  await revise('End (ms)','7000');
  await p.getByLabel('Match a smooth motion curve').check();
  await text('Remove area').click();
  await el('#undo').click();
  const mapSource=await save('Editable source','areas.json');
  const areas=JSON.parse(readFileSync(mapSource)).areas;
  assert.deepEqual(areas.slice(0,3).map(a=>[a.label,a.at,a.axis]),
    [['Show the sensor',1100,undefined],['Show the relay',3450,undefined],['Show the lamp',6500,undefined]]);
  const area=areas.at(-1);
  assert.equal(area.axis,'x');
  assert.equal(area.smooth,true);
  assert.ok(area.rect.every((n,i)=>Math.abs(n-[500,260,200,170][i])<3));
  assert.equal(area.end,7000);
  await el('#edit').click();
  await p.getByRole('slider',{name:'Inspect the relay'}).press('End');
  assert.equal(await el('.scrub input').inputValue(),'7000');
  if(base.protocol==='file:')assert.deepEqual(issued,[new URL('?show=lock&at=12250&air=1555',base).href]);
  console.log('Drew a jump target, linked it to a cue, changed it to an eased slider and reopened its source.');
  console.log('Revised a cue, retimed, split, undid and redid, recoloured, recorded a drag, exported and reopened. Desk pin and zero preserved.');
  await c.close();
  const offline=await browser.newContext({offline:true,reducedMotion:'reduce',viewport:{width:375,height:790}});
  watch(offline);
  const requests=[];
  offline.on('request',req=>requests.push(req.url()));
  for(const file of [html,small,full,still]){
    const page=await offline.newPage();
    await page.goto(pathToFileURL(file).href);
    if(file===still){
      assert.ok(await page.locator('svg [data-id=boat]').count());
      assert.equal(await page.locator('[data-inspect]').count(),0);
    }else{
      const selector=file===small?'figcaption b':'h1';
      assert.equal(await page.locator(selector).textContent(),title);
      assert.equal(await page.locator('input[type=range]').inputValue(),'12250');
      assert.equal(await page.evaluate(()=>window.leak),undefined);
      assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
      if(file!==small)assert.equal(await page.locator('.notes').isVisible(),file===full);
    }
    await page.close();
  }
  assert.deepEqual(requests,[html,small,full,still].map(f=>pathToFileURL(f).href));
  const web=await browser.newContext({reducedMotion:'reduce',serviceWorkers:'block'});
  watch(web);
  const origin='https://edition.invalid/';
  await web.route('**/*',route=>{
    const url=route.request().url();
    const name=url.slice(origin.length)||'index.html';
    if(!url.startsWith(origin)||!/^[a-z]+\.(mjs|json|html)$/.test(name)||!existsSync(join(dir,name))){
      errors.push(url);return route.abort();
    }
    return route.fulfill({path:join(dir,name),...(name.endsWith('.mjs')?{contentType:'text/javascript'}:{})});
  });
  const clean=await web.newPage();await clean.goto(origin);
  assert.equal(await clean.locator('figcaption b').textContent(),data.cues[0].title);
  await clean.getByRole('button',{name:'See water enter the chamber'}).click();
  assert.equal(await clean.locator('figcaption b').textContent(),title);
  assert.deepEqual(errors,[]);
  console.log('Three cold HTML launches and SVG used only the requested files. Static site from ZIP passed, notes private by default.');
}finally{
  await browser.close();rmSync(dir,{recursive:true,force:true});
}
