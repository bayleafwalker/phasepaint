// A small portable workshop. Only the public sorting-office drawing and
// the two queue runs used in the exercise are eligible as starter files.
import assert from 'node:assert/strict';
import {readFileSync,mkdirSync,writeFileSync} from 'node:fs';
import {isDeepStrictEqual} from 'node:util';
import {fileURLToPath} from 'node:url';
import {execFileSync} from 'node:child_process';
import {makeCapture} from '../host/capture.mjs';
import {office} from '../host/office.mjs';
import {build} from './bundle.mjs';
import {standaloneDesk} from './desk.mjs';

const read=name=>readFileSync(new URL('../dist/materials/'+name,import.meta.url));
export function starters(){
  const score=JSON.parse(read('runs/views.json'));
  const source=read('studio/drawing.json');
  assert.ok(isDeepStrictEqual(JSON.parse(source),office()),'Build the default edition with node publish.mjs first');
  const files={'Sorting-office.drawing.json':source};
  for(const [id,title] of [['retries','Retries'],['one-try','One-attempt']]){
    const cue=score.cues.find(c=>c.id===id);
    assert.ok(cue.atMs===10000&&cue.run===(id==='retries'?'retries':'once'));
    files[title+'.queue.json']=makeCapture(cue.label,cue.atMs,read('runs/'+cue.run+'.frames'));
  }
  return files;
}

if(process.argv[1]===fileURLToPath(import.meta.url)){
  const kit=new URL('out/Phasepaint-queue-kit/',import.meta.url);
  const files={
    ...starters(),'Letters-after-dark.html':build(),'Drawing-desk.html':standaloneDesk(),
    'README.txt':readFileSync(new URL('exercise.txt',import.meta.url)),
    'LICENSE':read('../LICENSE'),'BLOOD-LICENSE.txt':read('../BLOOD-LICENSE.txt')
  };
  mkdirSync(kit,{recursive:true});
  for(const [path,data] of Object.entries(files))writeFileSync(new URL(path,kit),data);
  execFileSync('python3',[fileURLToPath(new URL('pack.py',import.meta.url)),fileURLToPath(kit),
    ...Object.keys(files)],{stdio:'inherit'});
}
