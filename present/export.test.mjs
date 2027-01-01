import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {gzipSync} from 'node:zlib';
import {createHash} from 'node:crypto';
import {standalone,website,illustrated} from './export.mjs';
import {archive} from './archive.mjs';
import {starter} from './timeline.mjs';

const read=file=>readFileSync(new URL(file,import.meta.url));
const gzip=bytes=>gzipSync(bytes,{level:9}).length;
test('portable reader and complete downloads stay small',async()=>{
  const sizes=(name,raw,limit)=>assert.ok(gzip(raw)<=limit,name+' exceeded '+limit+' compressed bytes');
  sizes('reader',read('./show.mjs'),4608);
  assert.throws(()=>sizes('oversized fixture',read('./examples/lock.json'),4608),/oversized fixture exceeded/);
  for(const [name,full,small] of [['lock',33792,27648],['mole',19456,13312],['post',18432,12288],['tick',22016,15360]]){
    const show=JSON.parse(read('./examples/'+name+'.json'));
    sizes(name,await standalone(show),full);
    sizes(name+' figure',await standalone(show,{small:true}),small);
    sizes(name+' illustrated guide',await illustrated(show),small+1024);
    assert.ok((await website(show)).size<=small+2048);
  }
});
test('one reader and one public show serve every illustrated step, including an exact held pose',async()=>{
  const original=JSON.parse(read('./examples/lock.json'));
  assert.equal(await illustrated(original),read('./guide.html').toString());
  const data=JSON.parse(read('./examples/tick.json'));
  data.title='</script><script>window.leak=1</script>';
  data.cues[3].notes='Unpublished phrase';
  const html=await illustrated(data,{ms:14400,air:17,labels:false});
  assert.equal(html.split('</script>').length,4);
  assert.doesNotMatch(html,/Unpublished phrase|<script>window.leak/);
  const code=html.match(/<script type="module">([\s\S]*)<\/script>/)[1];
  assert.equal(code.split('function createShow(').length,2);
  assert.doesNotMatch(code,/fetch\(|\bimport\b|\beval\(|window.leak/);
  const hash=createHash('sha256').update(code).digest('base64');
  assert.ok(html.includes("script-src 'sha256-"+hash+"'"));
  const source=JSON.parse(html.match(/id="show">([^<]+)</)[1]);
  assert.equal(source.title,data.title);
  assert(source.cues.every(c=>!Object.hasOwn(c,'notes')));
  const frames=JSON.parse(html.match(/id="poses">([^<]+)</)[1]);
  assert.equal(frames.length,data.cues.length);
  assert.deepEqual(frames[3],[14400,17,false]);
  for(const [i,[at]] of frames.entries()){
    assert(at>=data.cues[i].at&&at<(data.cues[i+1]?.at??data.duration+1));
  }
  await assert.rejects(illustrated({...data,onfocus:'!'}),/Unexpected/);
});
test('downloads carry only approved code and never put user data in the script',async()=>{
  const data=starter();
  data.title='</script><script>alert("Hi")</script>';
  data.cues[1].notes='Unpublished 017';
  for(const small of [true,false]){
    const html=await standalone(data,{small});
    assert.ok(!html.includes('Unpublished 017'));
    assert.equal(html.split('</script>').length,3);
    const code=html.match(/<script type="module">([\s\S]*)<\/script>/)[1];
    const hash=createHash('sha256').update(code).digest('base64');
    assert.ok(html.includes("script-src 'sha256-"+hash+"'"));
    assert.doesNotMatch(code,/fetch\(|\bimport\b|\beval\(|alert\(/);
    const encoded=html.match(/id="show">([\s\S]*?)<\/script>/)[1];
    assert.equal(JSON.parse(encoded).title,data.title);
    const withNotes=await standalone(data,{small,notes:true});
    assert.equal(withNotes.includes('Unpublished 017'),!small);
  }
  await assert.rejects(standalone({...data,onclick:'1'}),/Unexpected/);
  await assert.rejects(archive({'../reader.js':'!'}),/filename/);
});
test('website generation is repeatable and contains a valid central directory',async()=>{
  const site=async()=>Buffer.from(await (await website(starter())).arrayBuffer());
  const bytes=await site();
  assert.deepEqual(bytes,await site());
  assert.equal(bytes.readUInt32LE(bytes.length-22),0x06054b50);
  let p=bytes.readUInt32LE(bytes.length-6);
  const names=[];
  while(p<bytes.length-22){
    assert.equal(bytes.readUInt32LE(p),0x02014b50);
    const n=bytes.readUInt16LE(p+28);
    assert.equal(bytes.readUInt32LE(bytes.readUInt32LE(p+42)),0x04034b50);
    names.push(bytes.toString('utf8',p+46,p+46+n));
    p+=46+n;
  }
  assert.deepEqual(names,['index.html','start.mjs','show.json','show.mjs','figure.mjs','LICENSE','README.txt']);
});

test('offline workshop binds only its own modules, escapes JSON and covers its code with CSP',async()=>{
  const {workshop}=await import('./offline.mjs');
  const get=async url=>readFileSync(url,'utf8');
  const html=await workshop(get);
  assert.ok(gzip(html)<80*1024);
  const code=html.match(/<script type="module">([\s\S]*)<\/script>/)[1];
  const hash=createHash('sha256').update(code).digest('base64');
  assert.ok(html.includes("script-src 'sha256-"+hash+"'"));
  assert.ok(html.includes("connect-src 'none'"));
  assert.equal(html.split('</script>').length,3);
  assert.doesNotMatch(html.replace(code,''),/<script[^>]*\ssrc=|<link rel="stylesheet"/);
  const data=JSON.parse(html.match(/id="offline-shows">([\s\S]*?)<\/script>/)[1]);
  assert.deepEqual(Object.keys(data).sort(),['lock','mole','post']);
  await assert.rejects(workshop(async url=>url.pathname.endsWith('/app.mjs')?
    "import {foo} from './missing.mjs';\n"+await get(url):get(url)),/Unknown workshop dependency/);
});
