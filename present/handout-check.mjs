// Check the article's saved handout or print both paper sizes offline.
import assert from 'node:assert/strict';
import {writeFileSync} from 'node:fs';
import {check} from './print-proof.mjs';
import {chromium} from 'playwright';
if(process.argv[2]==='--verify'){
  const {readFileSync}=await import('node:fs');
  check(readFileSync(0),'Saved handout');
  process.exit(0);
}
const browser=await chromium.launch({executablePath:process.env.CHROME||process.env.TEST_CHROME});
try{
  const page=await browser.newPage({offline:true,reducedMotion:'reduce'});
  const url=new URL('read.html',import.meta.url),requests=[],errors=[];
  page.on('request',req=>requests.push(req.url()));
  page.on('pageerror',e=>errors.push(String(e)));
  await page.goto(url.href);
  await page.locator('#lock [data-at="9400"]').click();
  await page.locator('#post [data-at="10000"]').click();
  const values=()=>page.locator('.value').allTextContents();
  const expected=['North Mole','0.0 m rise','10.000 s'];
  assert.deepEqual(await values(),expected);
  let a4;
  for(const format of ['A4','Letter']){
    const pdf=await page.pdf({format,tagged:true,printBackground:true});
    check(pdf,format);
    await page.waitForFunction(()=>document.querySelector('#post .value').textContent==='10.000 s');
    assert.deepEqual(await values(),expected);
    if(format==='A4')a4=pdf;
    console.log(format,pdf.length,'bytes, three searchable illustrated pages. Restored all three screen poses.');
  }
  assert.deepEqual(errors,[]);
  assert.deepEqual(requests,[url.href]);
  if(process.argv[2])writeFileSync(process.argv[2],a4,{flag:'wx'});
}finally{await browser.close()}
