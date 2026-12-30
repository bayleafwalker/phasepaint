import test from 'node:test';
import assert from 'node:assert/strict';
import {gzipSync} from 'node:zlib';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {article} from './read.mjs';

test('one self-contained article shares one reader across three audience scenes',()=>{
  const html=article();
  assert.ok(html===readFileSync(new URL('read.html',import.meta.url),'utf8'),'Rebuild with node present/read.mjs');
  assert(gzipSync(html,{level:9}).length<40*1024);
  const code=html.match(/<script type="module">([\s\S]+?)<\/script>/)[1];
  assert.equal(code.split('function createShow(').length,2);
  assert.doesNotMatch(code,/\bfetch\(|\bimport\b|\beval\(/);
  const hash=createHash('sha256').update(code).digest('base64');
  assert(html.includes("script-src 'sha256-"+hash+"'"));
  assert(!html.includes('<!--DRAWINGS-->')&&!html.includes('<!--READER-->'));
  const all=JSON.parse(html.match(/id="drawings">([\s\S]+?)<\/script>/)[1]);
  assert.deepEqual(Object.keys(all),['mole','lock','post']);
  for(const [id,data] of Object.entries(all)){
    const source=JSON.parse(readFileSync(new URL('examples/'+id+'.json',import.meta.url),'utf8'));
    for(const cue of source.cues){
      assert(!html.includes(cue.notes));
      delete cue.notes;
    }
    assert.deepEqual(data,source);
  }
});
