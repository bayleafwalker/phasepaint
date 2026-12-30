import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {existsSync,mkdtempSync,rmSync,statSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,resolve,sep} from 'node:path';
import {pathToFileURL} from 'node:url';
import {chromium} from 'playwright';

const tmp=mkdtempSync(join(tmpdir(),'phasepaint-archive-'));
const root=join(tmp,'Phasepaint-lab');
let browser;
try {
  execFileSync('python3',['-m','zipfile','-e','out/Phasepaint-lab.zip',tmp]);
  execFileSync(process.execPath,['event/verify.mjs',...[10,357].map(n=>
    join(root,'letter-'+n+'.queue-comparison.json'))],{stdio:'inherit'});
  browser=await chromium.launch({executablePath:process.env.CHROME||process.env.TEST_CHROME});
  const context=await browser.newContext({offline:true,serviceWorkers:'block'});
  const errors=[],requests=[];
  context.on('page',p=>p.on('pageerror',e=>errors.push(String(e))));
  context.on('request',r=>requests.push(r.url()));
  const index=await context.newPage();
  const url=path=>pathToFileURL(join(root,path)).href;
  await index.goto(url('index.html'));
  const [direct,hosted]=await index.locator('article').evaluateAll(groups=>
    groups.map(g=>Array.from(g.querySelectorAll('a'),a=>a.getAttribute('href'))));
  assert.equal(new Set(direct).size,6);
  assert.equal(new Set(hosted).size,4);
  for(const name of direct){
    const page=await context.newPage();
    await page.goto(url(name));
    await page.locator('body').waitFor();
    assert((await page.locator('body').innerText()).trim().length>20,name);
    await page.close();
  }
  assert.deepEqual(requests,['index.html','materials/host/edition.css',...direct].map(url));
  const served=await browser.newContext({serviceWorkers:'block'});
  const origin='https://lab.invalid/';
  await served.route('**/*',route=>{
    const target=route.request().url();
    const name=target.slice(origin.length);
    const path=resolve(root,name.endsWith('/')?name+'index.html':name);
    if(!target.startsWith(origin)||!path.startsWith(root+sep)||!existsSync(path)||!statSync(path).isFile()){
      errors.push(target);
      return route.abort();
    }
    return route.fulfill({path,...(path.endsWith('.mjs')?{contentType:'text/javascript'}:{})});
  });
  for(const name of hosted){
    const page=await served.newPage();
    page.on('pageerror',e=>errors.push(String(e)));
    await page.goto(origin+name,{waitUntil:'networkidle'});
    await page.locator('body').waitFor();
    assert((await page.locator('body').innerText()).trim().length>20,name);
    await page.close();
  }
  assert.deepEqual(errors,[]);
  console.log('Extracted lab passed six direct-file launches and four hosted entries.');
} finally {
  await browser?.close();
  rmSync(tmp,{recursive:true,force:true});
}
