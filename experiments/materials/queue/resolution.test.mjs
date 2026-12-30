import test from 'node:test';
import assert from 'node:assert/strict';
import {sweepRecovery} from './resolution.mjs';
import {simulate,branch,SAMPLE_TICKS} from './model.mjs';

const expected=[
  [60,178,120,115,78,25,19,300,[[78,19,1],[1121,253,1],[5880,2041,2]]],
  [90,194,194,181,168,13,13,340,[[232,18,1],[1825,137,1],[6240,1120,2]]],
  [120,200,200,182,119,0,0,330,[[119,0,0],[1618,0,0],[6000,0,0]]],
];
for(const [rate,completions,boundaries,changed,sameMs,terminalChanges,sameMsTerminal,maxLagTicks,grids] of expected){
  test(rate+'/s recovery boundaries and loss when a decision pin is rounded',()=>{
    const result=sweepRecovery(rate);
    assert.deepEqual(result.summary,{rate,completions,boundaries,changed,sameMs,terminalChanges,
      sameMsTerminal,minLagTicks:0,maxLagTicks});
    assert.deepEqual(result.rounding,grids.map(([changed,terminalChanges,maxDelta],i)=>
      ({gridMs:10**i,changed,terminalChanges,maxDelta})));
    for(const p of result.pairs){
      const first=p.transient?Math.ceil(p.tick/SAMPLE_TICKS)*SAMPLE_TICKS:null;
      assert.equal(p.event,p.transient?p.tick:null);
      assert.equal(p.sample,first,'first change in the eight-field recording');
      assert.equal(p.counterTick,first,'first change in the six visible signals');
      assert.equal(p.attemptsAdded,p.transient-p.lastTry);
      assert.equal(p.lateDead-p.earlyDead,p.lastTry);
    }
    if(rate===60){
      assert.equal(result.pairs.filter(p=>p.transient===2).length,53);
      assert.equal(result.pairs.find(p=>p.tick===16380).attemptsAdded,2);
    }
    if(rate===90){
      const attempts=result.pairs.filter(p=>p.id===357);
      assert.deepEqual(attempts.map(p=>[p.tick,p.lastTry,p.attemptsAdded]),[
        [14420,0,1],[16400,0,1],[19820,1,0]]);
    }
  });
}

test('same rounded recovery, same terminal counts, same drain tick, 432 later deliveries or failures',()=>{
  const root=simulate({outage:true,classified:true});
  const [a,b]=[16760,16761].map(t=>branch(root,{outage:false},t));
  assert.deepEqual([a.finish,b.finish,a.tried,b.tried],[36140,36140,954,955]);
  const final=run=>run.samples.at(-1).slice(4,6);
  assert.deepEqual([final(a),final(b)],[[810,90],[810,90]]);
  assert.deepEqual([a,b].map(r=>r.samples[47].slice(3,5)),[[38,326],[39,325]]);
  assert.deepEqual([a,b].map(r=>r.trail(412).at(-1).tick),[16760,20480]);
  let later=0;
  for(let id=1;id<=900;id++){
    const left=a.trail(id).at(-1),right=b.trail(id).at(-1);
    assert.equal(right.kind,left.kind);
    assert.ok(right.tick>=left.tick);
    if(right.tick>left.tick)later++;
  }
  assert.equal(later,432);
});

test('one policy tick can affect two workers with a dispatch in between',()=>{
  const root=simulate({rate:60,outage:true,classified:true});
  const at=t=>branch(root,{outage:false},t).events.filter(e=>e.tick===18780).map(e=>[e.id,e.kind]);
  assert.deepEqual(at(18780),[[239,'ack'],[241,'start'],[306,'ack'],[308,'start'],[314,'arrive'],[247,'rejoin']]);
  assert.deepEqual(at(18781),[[239,'dead'],[241,'start'],[306,'delay'],[308,'start'],[314,'arrive'],[247,'rejoin']]);
});
