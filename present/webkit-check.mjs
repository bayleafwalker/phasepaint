// WebKitGTK MiniBrowser via its local W3C WebDriver. Run under xvfb-run.
import {spawn} from 'node:child_process';
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {createServer} from 'node:net';
import {setTimeout as delay} from 'node:timers/promises';
import {readFile,mkdtemp,writeFile,rm} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {workshop} from './offline.mjs';
import {checkArticle,readings,checkMail,mailReadings,checkSteps,stepReadings,
  checkDevice,deviceReadings,checkWalk,walkReadings} from './read-proof.mjs';
import {standalone} from './export.mjs';

const base=new URL(process.argv[2]||'http://127.0.0.1:8792/present/');
assert.ok(base.protocol==='http:'&&['127.0.0.1','localhost'].includes(base.hostname));
const port=await new Promise((resolve,reject)=>{
  const server=createServer().on('error',reject);
  server.listen(0,'127.0.0.1',()=>{const {port}=server.address();server.close(()=>resolve(port))});
});
const endpoint='http://127.0.0.1:'+port;
const temp=await mkdtemp(join(tmpdir(),'phasepaint-webkit-'));
const driver=spawn(process.env.WEBKIT_DRIVER||'WebKitWebDriver',['--port='+port],{stdio:'inherit'});
let id,failed;
driver.on('error',e=>{failed=e});
async function request(path,data,method='POST'){
  const r=await fetch(endpoint+path,{method,signal:AbortSignal.timeout(25000),
    ...(data&&{headers:{'Content-Type':'application/json'},body:JSON.stringify(data)})});
  const {value}=await r.json();
  if(!r.ok)throw Error(path+' '+value.message);
  return value;
}
const call=(path,data)=>request('/session/'+id+'/'+path,data);
const js=script=>call('execute/sync',{script,args:[]});
async function waitFor(test){
  for(let i=0;i<80;i++){
    if(await js('return !!('+test+')'))return;
    await delay(80);
  }
  throw Error('Missing '+test+' '+await js('return document.body.innerText.slice(0,320)'));
}
async function local(file,html){
  const path=join(temp,file);
  await writeFile(path,html);
  return pathToFileURL(path);
}
try{
  for(let i=0;i<=50;i++){
    if(failed)throw failed;
    try{await request('/status',null,'GET');break}catch(e){if(i===50)throw e;await delay(60)}
  }
  const session=await request('/session',{capabilities:{alwaysMatch:{browserName:'MiniBrowser'}}});
  id=session.sessionId;
  console.log('WebKitGTK',session.capabilities.browserVersion);
  const inline=await local('studio.html',await workshop(url=>readFile(url,'utf8')));
  for(const entry of [base,inline]){
    await call('url',{url:new URL('?show=mole&at=2014&air=444',entry).href});
    await waitFor('document.querySelector("[data-id=painting]")');
    assert.equal(await js("return document.querySelector('[data-id=window] g').getAttribute('opacity')"),'1');
    await js("document.querySelector('.next').click(); document.querySelector('#edit').click()");
    await waitFor('document.querySelector("#editor textarea")');
    assert.equal(await js("return document.querySelector('.scrub input').value"),'5000');
    await js("document.querySelector('[data-tab=areas]').click(); document.querySelector('#edit').click();document.querySelector('#export').click()");
    await waitFor('document.querySelector(".row:not(:disabled) em")?.textContent.endsWith("KiB")');
    if(entry===inline)assert.equal(await js('return performance.getEntriesByType("resource").length'),0);
  }
  for(const small of [true,false]){
    const data=JSON.parse(await readFile(new URL('examples/post.json',import.meta.url)));
    const html=await standalone(data,{small,options:{at:6888,air:12,play:false,breeze:false}});
    const file=await local(small?'figure.html':'talk.html',html);
    await call('url',{url:file.href});
    await waitFor('document.querySelector("[data-id=retry-result]")');
    const opacity=()=>js("return document.querySelector('[data-id=retry-result]').getAttribute('opacity')");
    assert.equal(await opacity(),'0');
    await js("const i=document.querySelector('input[type=range]');i.value=6889;i.dispatchEvent(new Event('input'))");
    assert.equal(await opacity(),'1');
    assert.equal(await js('return performance.getEntriesByType("resource").length'),0);
  }
  for(const entry of [base,import.meta.url]){
    await call('url',{url:new URL('read.html',entry).href});
    await waitFor('document.querySelectorAll(".plate svg").length===3');
    assert.deepEqual(await js('return ('+checkArticle+')()'),readings);
    await call('url',{url:new URL('tick.html',entry).href});
    await waitFor('document.querySelector("[data-id=letter]")');
    assert.deepEqual(await js('return ('+checkMail+')()'),mailReadings);
    assert.equal(await js('return performance.getEntriesByType("resource").length'),0);
    await call('url',{url:new URL('guide.html',entry).href});
    await waitFor('document.querySelector(".plate svg")');
    assert.deepEqual(await js('return ('+checkSteps+')()'),stepReadings);
    assert.equal(await js('return performance.getEntriesByType("resource").length'),0);
    await call('url',{url:new URL('walk.html',entry).href});
    await waitFor('document.querySelector("[data-id=sea-control]")');
    assert.deepEqual(await js('return ('+checkWalk+')()'),walkReadings);
    await call('url',{url:new URL('device.html',entry).href});
    await waitFor('document.querySelector("#start:not(:disabled)")');
    const device=await call('execute/async',{
      script:'const done=arguments[0];('+checkDevice+')().then(done,e=>done(String(e)))',args:[],
    });
    assert.deepEqual(device,deviceReadings);
  }
  console.log('WebKitGTK passed web and offline editor preview, export preparation, cold talk, figure, guide, walkthrough, device check and both articles.');
}finally{
  if(id)await request('/session/'+id,null,'DELETE').catch(()=>{});
  if(driver.pid&&driver.exitCode===null){const done=once(driver,'exit');driver.kill();await done}
  await rm(temp,{recursive:true,force:true});
}
