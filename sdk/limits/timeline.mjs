// An absent period means one unbounded, held timeline. Zero is reserved
// for that case so both native and JS can use the whole u64 sample range.
const MAX=(1n<<64n)-1n
function check(value,label){if(!value)throw RangeError('Invalid '+label)}
function time(value,max=MAX){
  if(Number.isSafeInteger(value))value=BigInt(value)
  check(typeof value==='bigint'&&value>=0n&&value<=max,'time')
  return value
}
export function timeline(tracks,{groups=tracks.map((_,i)=>i),periods=[],events=[]}){
  check(Array.isArray(groups)&&groups.length===tracks.length,'groups')
  const ids=Array.from(groups)
  const n=new Set(ids).size
  for(const id of ids)check(Number.isInteger(id)&&id>=0&&id<n,'group')
  check(Array.isArray(periods)&&periods.length<=n,'periods')
  const turns=Array.from({length:n},(_,i)=>time(i<periods.length?periods[i]:0,0xffffffffn))
  tracks.forEach((t,i)=>{
    const end=turns[ids[i]]
    if(end)check(t.locate(end-1n).index===t.info.count-1,'unreachable key')
  })
  check(Array.isArray(events)&&events.length<=64,'events')
  const windows=Array.from(events,({group,start,end})=>{
    check(Number.isInteger(group)&&group>=0&&group<n,'event group')
    const a=time(start),b=time(end)
    check(a<b&&(!turns[group]||b<=turns[group]),'event interval')
    return {group,a,b}
  })
  return function resolve(sample,phases=[]){
    const t=time(sample)
    check(Array.isArray(phases)&&phases.length<=n,'phases')
    let next=null,layers=0n,edges=0n,bits=0n
    const local=turns.map((p,i)=>{
      const phase=phases[i]
      if(phase==null)return p?t%p:t
      check(p&&Array.isArray(phase)&&phase.length===2,'phase')
      const a=time(phase[0],0xffffffffn),b=time(phase[1],0xffffffffn)
      check(a<b,'ratio')
      return a*p/b
    })
    function candidate(group,boundary,layer,event){
      if(phases[group]!=null)return
      const when=t+(boundary-local[group])
      if(when>MAX)return
      if(next===null||when<next){next=when;layers=edges=0n}
      if(when===next){layers|=layer;edges|=event}
    }
    const slots=tracks.map((track,i)=>{
      const group=ids[i],at=local[group],slot=track.locate(at)
      const boundary=track.nextChange(at)??(track.info.count>1?turns[group]:0n)
      if(boundary)candidate(group,boundary,1n<<BigInt(i),0n)
      return slot
    })
    windows.forEach(({group,a,b},i)=>{
      const at=local[group],p=turns[group],mask=1n<<BigInt(i)
      if(at>=a&&at<b)bits|=mask
      if(a===0n&&b===p)return
      if(at<b)candidate(group,at<a?a:b,0n,mask)
      else if(p)candidate(group,p+a,0n,mask)
    })
    return {slots,bits,next,layers,edges}
  }
}
