// Use node present/delivery-check.mjs [URL]. Every navigation gets a fresh context.
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {gzipSync} from 'node:zlib';
const base=new URL(process.argv[2]||'http://127.0.0.1:8792/present/');
assert(base.pathname.endsWith('/'));
const digest=value=>createHash('sha256').update(value).digest('hex');
const browser=await chromium.launch({executablePath:process.env.CHROME||process.env.TEST_CHROME});
const result={base:base.href,browser:browser.version(),editions:[]};
try{
  const views=['lock','post','mole','tick'].flatMap(id=>[[id,'workshop'],[id,'figure']]);
  for(const [name,kind] of [...views,['read','article'],['tick','article'],['guide','article'],['device','check'],['walk','tour']]){
    const fig=kind==='figure',article=!fig&&kind!=='workshop',url=new URL(article?name+'.html':fig?'figure.html':'./',base);
    if(!article)url.searchParams.set('show',name);
    const expected=fig?['figure.html','embed.mjs','figure.mjs']:['index.html','present.css','app.mjs','player.mjs'];
    if(article)expected.splice(0,expected.length,name+'.html');
    else expected.push('inspect.mjs','show.mjs','examples/'+name+'.json');
    const page=await browser.newPage({reducedMotion:'reduce',viewport:{width:1366,height:768}});
    page.setDefaultTimeout(18000);
    const requests=[],responses=new Map(),errors=[];
    const relative=ref=>{
      const u=new URL(ref);
      if(!u.href.startsWith(base.href))return u.href;
      return u.pathname.slice(base.pathname.length)||'index.html';
    };
    page.on('pageerror',e=>errors.push(String(e)));
    page.on('request',req=>requests.push(relative(req.url())));
    page.on('response',response=>responses.set(relative(response.url()),response));
    const ok=await page.goto(url.href);
    assert.ok(ok.ok(),kind+' '+name+' '+ok.status());
    await page.locator(article?'.plate svg, #plate>svg, #demo .art svg':fig?'.picture svg':'.art svg').first().waitFor();
    await page.waitForLoadState('networkidle');
    assert.deepEqual(errors,[]);
    assert.deepEqual(requests.sort(),expected.sort());
    const timing=await page.evaluate(()=>[...performance.getEntriesByType('navigation'),...performance.getEntriesByType('resource')]
      .map(e=>[e.name,e.encodedBodySize,e.decodedBodySize]));
    const row={name,kind,decoded:0,gzip9:0,responseBytes:0,files:[]};
    for(const file of expected){
      const response=responses.get(file);
      assert(response.ok()&&!response.fromServiceWorker(),file);
      const data=await response.body(),actual=digest(data),local=readFileSync(new URL(file,import.meta.url));
      assert.equal(actual,digest(local),'Mismatched bytes for '+file);
      const [request,bodyBytes,uncompressed]=timing.find(([name])=>relative(name)===file);
      assert.equal(uncompressed,data.length,'Resource timing does not match '+request);
      assert(bodyBytes>0,'Expected cold load');
      const gzip9=gzipSync(data,{level:9}).length;
      const encoding=await response.headerValue('content-encoding')||'identity';
      row.files.push({file,sha256:actual,decoded:data.length,gzip9,responseBytes:bodyBytes,encoding});
      row.decoded+=data.length;row.gzip9+=gzip9;row.responseBytes+=bodyBytes;
    }
    result.editions.push(row);
    console.error(name,kind,'requests',row.files.length,'raw',row.decoded,'gzip9',row.gzip9,'encoded bodies',row.responseBytes);
    await page.close();
  }
  console.log(JSON.stringify(result,null,2));
}finally{await browser.close()}
