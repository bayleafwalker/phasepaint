import {simulate} from './queue/model.mjs';
import {record} from './recording/trace.mjs';
import {checkScore} from './host/time.mjs';
import {readFileSync,writeFileSync,mkdirSync} from 'node:fs';
import {join} from 'node:path';

const policies={
  valid:{bad:0},saturation:{rate:120,bad:0},invalid:{rate:60},
  retries:{},once:{limit:1},outage:{outage:true},classified:{outage:true,classified:true}
};
export function curate(score, path) {
  checkScore(score);
  mkdirSync(path,{recursive:true});
  const runs={};
  for(const cue of score.cues) {
    const id=cue.run;
    if(!Object.hasOwn(policies,id)) throw Error('Unknown run '+id);
    if(!Object.hasOwn(runs,id)) {
      const run=simulate(policies[id]);
      const rows=run.samples;
      const bytes=record(rows.length,8,100,i=>rows[i]);
      runs[id]={kind:'simulation',model:'fifo-v1',rules:run.rules,
        attempts:run.tried,completionTick:run.finish,hz:3600,
        description:'Five workers. Service 50 ms. Failed attempts return to the FIFO tail after 500 ms.',
        columns:['arrived','waiting','busy','delayed','done','dead','ageMs','activity']};
      writeFileSync(join(path,id+'.frames'),bytes);
    }
  }
  writeFileSync(join(path,'views.json'),JSON.stringify({...score,runs})+'\n');
}
export function readTalk() {return JSON.parse(readFileSync(new URL('./talk.json',import.meta.url)));}
