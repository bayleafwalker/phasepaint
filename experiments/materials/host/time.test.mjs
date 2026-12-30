import {test} from 'node:test';
import assert from 'node:assert/strict';
import {Clock, cueFor, checkScore, timeAt} from './time.mjs';
import {station} from './audio.mjs';
import {readTalk} from '../curate.mjs';

test('a question lasts five minutes while the queue stays pinned',()=>{
  const queue=new Clock(10000,1100),harbour=new Clock(138000,1100,true);
  assert.equal(queue.at(301100),10000);
  assert.equal(harbour.at(301100),438000);
  harbour.play(false,301100);
  queue.play(true,301100);
  assert.equal(queue.at(303100),12000);
  assert.equal(harbour.at(303100),438000);
  queue.seek(10,303100);
  assert.equal(queue.at(303110),20);
  assert.equal(timeAt(250,100,1000),200);
  assert.throws(()=>queue.seek(-5,3000));
});
test('absolute cues survive renaming and reordering, reject dangling references',()=>{
  const s=readTalk(), c=cueFor(s.cues,'interruption');
  c.heading='Kysymys';s.cues.reverse();
  assert.equal(cueFor(checkScore(s).cues,'interruption').run,'retries');
  assert.equal(c.atMs,10000);
  assert.throws(()=>cueFor(s.cues,'other'));
  assert.throws(()=>checkScore({...s,start:'not-a-view'}));
  assert.throws(()=>checkScore({...s,cues:[...s.cues,c]}));
  for(const field of ['focus','drawing','run'])assert.throws(()=>checkScore({...s,cues:s.cues.map(x=>({...x,[field]:'../other'}))}));
});
test('audio is opt-in and separate from user content',()=>{
  const source={name:'Station',origins:['https://radio.example'],home:'https://radio.example/'};
  assert.equal(station(null),null);
  assert.equal(station(source).stream,null);
  assert.equal(station({...source,stream:source.home+'a'}).stream,source.home+'a');
  for(const stream of ['data:audio/wav,','http://radio.example','//radio.example','https://test:pwd@radio.example/',
    'https://radio.example/a?secret=a','https://radio.example.fake','https://radio.example/x#a']){
    assert.throws(()=>station({...source,stream}));
  }
});
