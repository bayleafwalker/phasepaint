// Scheduling may stop while an element is offscreen. Each clock owns its time.
function checkMs(ms) {
  if (!Number.isSafeInteger(ms) || ms < 0) throw RangeError('Expected unsigned milliseconds');
  return ms;
}
export class Clock {
  constructor(ms, now, running = false) {
    this.origin = checkMs(now);
    this.base = checkMs(ms);
    this.running = Boolean(running);
  }
  at(now) { return checkMs(this.base + (this.running ? Math.max(0, checkMs(now) - this.origin) : 0)); }
  seek(ms, now) { this.base = checkMs(ms); this.origin = checkMs(now); }
  play(value, now) {
    this.seek(this.at(now), now);
    this.running = Boolean(value);
  }
}
export function timeAt(time, step, end) {
  checkMs(time); checkMs(end);
  if (!checkMs(step)) throw RangeError('Expected a positive interval');
  return Math.floor(Math.min(time,end) / step) * step;
}
export function cueFor(cues,id) {
  const cue=cues.find(item=>item.id===id);
  if(!cue) throw RangeError('Unknown view');
  return cue;
}
// Stable references survive changes to the caption. Nothing here executes source.
export function checkScore(score) {
  const key=x=>typeof x==='string' && /^[a-z][a-z0-9-]{0,47}$/.test(x);
  const check=x=>{if(!x) throw TypeError('Invalid presentation');};
  const text=x=>typeof x==='string'&&x.length>0&&x.length<=512;
  check(score?.version===1 && Array.isArray(score.cues) && score.cues.length>=1 && score.cues.length<=128);
  const ids=new Set();
  for(const cue of score.cues) {
    check(key(cue.id) && !ids.has(cue.id) && key(cue.run) && checkMs(cue.atMs)>=0);
    check(text(cue.heading) && text(cue.caption) && (!Object.hasOwn(cue,"label")||text(cue.label)));
    check(['waiting','done','dead','busy','delayed'].includes(cue.focus));
    check(['normal','retry','drain'].includes(cue.drawing));
    ids.add(cue.id);
  }
  check(ids.has(score.start));
  return score;
}
