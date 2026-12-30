// Print locally with network disabled. Poppler checks the resulting PDF,
// including figure text that is distinct from the current on-screen view.
import assert from 'node:assert/strict';
import {writeFileSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {chromium} from 'playwright';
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
    const body=execFileSync('pdftotext',['-layout','-','-'],{input:pdf,encoding:'utf8'});
    const pages=body.split('\f').filter(s=>s.trim()).map(s=>s.replace(/\s+/g,' '));
    assert.equal(pages.length,3,format);
    for(const [index,parts] of [
      ['Hold the sea still.','17.014 s','Lantern room','83 ms'],
      ['What lifts the boat?','2.0 m rise','Upper canal','Drain valve'],
      ['The last millisecond','6.889 s','Delivered','37','13']
    ].entries())for(const part of parts)assert(pages[index].includes(part),format+' page '+(index+1)+' is missing '+part);
    assert.doesNotMatch(body,/Catch the flash|Hold water|Drag either track|Start low/);
    await page.waitForFunction(()=>document.querySelector('#post .value').textContent==='10.000 s');
    assert.deepEqual(await values(),expected);
    if(format==='A4')a4=pdf;
    console.log(format,pdf.length,'bytes, three searchable illustrated pages. Restored all three screen poses.');
  }
  assert.deepEqual(errors,[]);
  assert.deepEqual(requests,[url.href]);
  if(process.argv[2])writeFileSync(process.argv[2],a4,{flag:'wx'});
}finally{await browser.close()}
