// Check a local report against this edition and recount its raw observations.
// This verifies internal consistency. A JSON file cannot authenticate a device.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
import {device} from './device.mjs';

const {show,build,samples}=JSON.parse(device().match(/id="payload">([^<]+)<\/script>/)[1]);
export function verifyReport(report){
  assert.equal(report.build,build,'Use the same edition to verify playback');
  assert.equal(report.durationMs,show.duration);
  assert.deepEqual(report.cues,show.cues.map(c=>c.id));
  assert.deepEqual(report.columns,['elapsedMs','positionMs','cueIndex']);
  assert.deepEqual(report.labels.map(item=>item.id),samples.map(([id])=>id));
  assert.equal(report.binsPerSecond,24);
  assert.ok([1,18].includes(report.requested));
  assert.ok(Number.isFinite(report.elapsedMs)&&report.elapsedMs>=0);
  assert.ok(report.passes.length>0&&report.passes.length<=report.requested);
  const stopped=report.interrupted!==null;
  if(stopped)assert.ok(typeof report.interrupted==='string'&&report.interrupted.length);
  else assert.equal(report.passes.length,report.requested,'Missing passes');
  assert.equal(report.completed,report.passes.length-Number(stopped),'Completion count');
  let updates=0,positions=0,reached=0,wall=0;
  const seconds=Array(show.duration/1000).fill(0),gaps=[];
  for(const [index,pass] of report.passes.entries()){
    const cues=new Set(),bins=new Set();
    assert.equal(pass.completed,index<report.completed);
    assert.ok(pass.updates.length>0);
    assert.equal(pass.updates[0][1],0,'Missing opening pose');
    let position=-1;
    for(const row of pass.updates){
      const [stamp,at,cue]=row;
      assert.equal(row.length,3);
      assert.ok(Number.isFinite(stamp)&&stamp>=wall&&stamp<=report.elapsedMs,'Wall clock out of order');
      assert.ok(Number.isFinite(at)&&at>position&&at<=show.duration,'Invalid playhead');
      assert.equal(cue,show.cues.findLastIndex(c=>c.at<=at),'Cue disagrees with timeline');
      if(position>=0)gaps.push(stamp-wall);
      if(at<show.duration)bins.add(Math.floor(at*24/1000));
      cues.add(cue);
      wall=stamp;position=at;updates++;
    }
    assert.equal(pass.completed,position===show.duration,'Missing or unexpected last pose');
    for(const bin of bins)seconds[Math.floor(bin/24)]++;
    positions+=bins.size;reached+=cues.size;
  }
  gaps.sort((a,b)=>a-b);
  const rounded=x=>x===undefined?null:Math.round(x*10)/10;
  const s={updates,reached,positions,positionsBySecond:seconds,
    p95GapMs:rounded(gaps[Math.ceil(gaps.length*.95)-1]),maxGapMs:rounded(gaps.at(-1))};
  assert.deepEqual(report.summary,s,'Reported totals disagree with observations');
  return s;
}

if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
  if(process.argv.length<3)throw Error('Supply one or more local playback reports');
  for(const file of process.argv.slice(2)){
    const report=JSON.parse(readFileSync(file,'utf8'));
    const s=verifyReport(report);
    console.log(file,report.interrupted?'interrupted':'finished',report.completed+'/'+report.requested,
      'passes,',s.reached,'cues,',s.positions,'positions,',s.maxGapMs,'ms longest gap');
    if(report.interrupted||s.reached!==show.cues.length*report.requested)process.exitCode=1;
  }
}
