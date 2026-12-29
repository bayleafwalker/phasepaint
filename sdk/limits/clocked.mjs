// The small control painting preserves authored clocks and event records.
// SPG1 addresses poses directly, including those unreachable by sample time.
import {openProgram,encodePhases} from '../program.mjs'
import {packGroup,openGroup} from './group.mjs'
import {encodeTrack} from './schedule.mjs'
const cap=64*1024**2, max=(1n<<64n)-1n
function check(v){if(!v)throw RangeError('Invalid clocked plate')}
function copy(bytes,limit){
  check(bytes instanceof Uint8Array&&bytes.length<=limit&&bytes.length%4===0)
  return new Uint32Array(new Uint8Array(bytes).buffer)
}
export async function splitClocked(bytes,life){
  // Blood expands LFD1 in its private instance. Read the validated snapshot
  // after expansion so the offsets always address ordinary LFB1 span pairs.
  const p=await openProgram(life,bytes)
  const w=new Uint32Array(p.copyProgram().buffer)
  const {width,height,hz,layers}=p
  const head=8+3*w[4]+54*w[6]
  const c=new Uint32Array(head+layers.reduce((v,l)=>v+4+l.poses,0))
  c.set(w.subarray(0,head))
  c[1]=c[2]=1
  let src=head,dst=head
  const tracks=layers.map(({poses})=>{
    const ink=w[src]
    c.set(w.subarray(src,src+3),dst)
    c.fill(dst+4+poses,dst+3,dst+4+poses)
    dst+=4+poses
    const keys=Array.from({length:poses},(_,i)=>[i,w.subarray(w[src+3+i],w[src+4+i])])
    src=w[src+3+poses]
    return encodeTrack({width,height,hz,background:w[7],ink},keys)
  })
  const group=packGroup(tracks,{periods:layers.map(l=>l.poses)})
  check(group.length+c.byteLength<=cap)
  return {control:new Uint8Array(c.buffer),group}
}

export async function openClocked({control,group},life,limits={}){
  const budget=limits.maxBytes??cap
  check(Number.isSafeInteger(budget)&&budget<=cap&&control instanceof Uint8Array&&
    group instanceof Uint8Array&&control.length+group.length<=budget)
  const c=copy(control,4*(8+3*64+54*64+64*(4+4096)))
  const w=copy(group,cap)
  check(c[0]===0x3142464c&&c[1]===1&&c[2]===1)
  const p=await openProgram(life,new Uint8Array(c.buffer))
  const n=p.layers.length
  check(w[1]===n&&w[2]===n&&!w[3])
  let at=4+3*n,header=8+3*c[4]+54*c[6]
  const width=w[at+1],height=w[at+2]
  for(const [i,{poses}] of p.layers.entries()){
    check(c[header+3+poses]===header+4+poses)
    header+=4+poses
    const dir=4+n+2*i
    check(w[4+i]===poses&&w[dir]===i&&w[at+3]===p.hz&&w[at+4]===c[7]&&
      w[at+5]===p.palette[i+1]&&w[at+6]===poses)
    for(let j=0;j<poses;j++)check(w[at+8+3*j]===j&&w[at+9+3*j]===0)
    at=w[dir+1]/4
  }
  const scene=openGroup(new Uint8Array(w.buffer),limits)
  const clocks=Object.freeze(p.schedule.map((_,i)=>'clock-'+i))
  const events=p.eventNames.map((_,i)=>{
    const a=8+3*c[4]+54*i
    return Array.from(c.subarray(a,a+5),BigInt)
  })
  function resolve({sample=0n,phases={}}={}){
    const t=Number.isSafeInteger(sample)?BigInt(sample):sample
    check(typeof t==='bigint'&&t>=0n&&t<=max&&phases&&typeof phases==='object'&&
      !Array.isArray(phases)&&Object.keys(phases).every(k=>clocks.includes(k)))
    const raw=p.schedule.map(([d,s,o],i)=>Object.hasOwn(phases,clocks[i])?
      phases[clocks[i]]:[(t*BigInt(s)+BigInt(o))%BigInt(d),d])
    const encoded=encodePhases(raw,clocks.length)
    const turns=clocks.map((_,i)=>[encoded[2*i],encoded[2*i+1]])
    const inputs=p.layers.map(l=>l.clock===null?[0,1]:turns[l.clock])
    return {t,turns,inputs,phases}
  }
  function inspect(request){
    const {t,turns,inputs,phases}=resolve(request)
    let next=null,layers=0n,edges=0n
    function edge(i,num,den,layer,event){
      const step=BigInt(p.schedule[i][1])
      if(!step||Object.hasOwn(phases,clocks[i]))return
      const [now,d]=turns[i].map(BigInt)
      const boundary=(num*d+den-1n)/den
      const delta=boundary>now?boundary-now:boundary+d-now
      const when=t+(delta+step-1n)/step
      if(when>max)return
      if(next===null||when<next){next=when;layers=edges=0n}
      if(when===next){layers|=layer;edges|=event}
    }
    p.layers.forEach(({clock,poses},i)=>{
      if(poses===1)return
      const [a,b]=turns[clock].map(BigInt),n=BigInt(poses)
      edge(clock,a*n/b+1n,n,1n<<BigInt(i),0n)
    })
    events.forEach(([clock,a,b,x,y],i)=>{
      const mask=1n<<BigInt(i)
      edge(Number(clock),a,b,0n,mask)
      edge(Number(clock),x,y,0n,mask)
    })
    return {events:p.eventsAtPhases(turns),next,layers,edges,slots:scene.inspect(t,inputs).slots}
  }
  return Object.freeze({width,height,hz:p.hz,clocks,eventNames:p.eventNames,inspect,
    renderer(options){
      const r=scene.renderer(life,options)
      return {get stats(){return r.stats},close:r.close,async draw(request,target){
        const {t,inputs}=resolve(request)
        return r.draw(t,target,inputs)
      }}
    }})
}
