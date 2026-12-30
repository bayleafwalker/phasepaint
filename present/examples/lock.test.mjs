import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {lock} from './lock.mjs';
import {createShow} from '../show.mjs';

const file=readFileSync(new URL('./lock.json',import.meta.url),'utf8');
test('the published illustration matches the source',()=>{
  assert.equal(file,JSON.stringify(lock)+'\n');
});
test('a gate moves only at equal water level and never through the hull',()=>{
  const {sample}=createShow(lock);
  const boat=lock.art.find(o=>o.id==='boat');
  // The annotated waterline is 394 at 0 m and 282 at 4 m.
  for(let t=34000;t>=0;t--){
    const x=sample(boat.x,t),y=sample(boat.y,t),level=sample('level',t);
    const lower=sample('lower-gate',t),upper=sample('upper-gate',t);
    const inlet=sample('inlet',t),outlet=sample('outlet',t);
    assert.ok(level>=0 && level<=4);
    if(lower<1)assert.equal(level,0);
    if(upper<1)assert.equal(level,4);
    if(inlet||outlet)assert.ok(lower===1 && upper===1 && inlet*outlet===0);
    if(t>0){
      const diff=level-sample('level',t-1);
      if(diff>0)assert.equal(inlet,1);
      if(diff<0)assert.equal(outlet,1);
    }
    // Bow and stern distances from the registration point are 123 and 117.
    if(x+123>=306 && x-117<=334)assert.equal(lower,0);
    if(x+123>=866 && x-117<=894)assert.equal(upper,0);
    const surface=x>880?282:x<320?394:394-28*level;
    assert.ok(Math.abs(y-surface)<1e-8,'Hull left the surface at '+t);
  }
  assert.equal(sample(boat.y,34000),282,'Departed boat remains in upper canal while chamber drains');
});
