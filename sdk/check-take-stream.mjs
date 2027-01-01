// Feed a single resident process disordered timestamps and rebuild its
// retained framebuffer without using any of the player's patch helpers.
import {spawnSync} from 'node:child_process'
import assert from 'node:assert/strict'
import {crc32} from 'node:zlib'

export function checkStream(native,path,side,take,render,times){
  const samples=[...times,times.at(-1),0n,0n]
  const input=Buffer.alloc(samples.length*8)
  samples.forEach((us,i)=>input.writeBigUInt64LE(us,i*8))
  const run=(limit,bytes)=>spawnSync(native,[path,'--take-stream',side,String(limit)],
    {input:bytes,maxBuffer:16<<20})
  const limit=Math.max(...samples.map(us=>{
    const q=take.at(us)
    return q.outputWidth*q.outputHeight
  }))
  const {status,stdout,stderr}=run(limit,input)
  assert.equal(status,0,stderr.toString())
  const legacy=[],records=[]
  let pos=0,previous,rgba
  for(const us of samples){
    const end=stdout.indexOf(10,pos)
    assert.ok(end>=pos)
    const [w,h,size,wake,...events]=stdout.toString('ascii',pos,end).split(' ')
    const q=take.at(us)
    const length=Buffer.alloc(4),record=take.recordAt(us)
    length.writeUInt32LE(record.length)
    records.push(length,record)
    legacy.push(Buffer.from([w,h,size,...events].join(' ')+'\n'),stdout.subarray(end+1,end+1+Number(size)))
    assert.equal(+w,q.outputWidth)
    assert.equal(+h,q.outputHeight)
    assert.equal(BigInt(wake),take.nextChange(render,us)??0n)
    assert.deepEqual(events,render.events(q))
    pos=end+1
    const n=Number(size),stop=pos+n
    assert.ok(stop<=stdout.length&&n>=0&&n<=4*w*h)
    if(previous===us)assert.equal(n,0)
    previous=us
    if(n===4*w*h){
      rgba=Buffer.from(stdout.subarray(pos,stop))
      pos=stop
    }else{
      assert.equal(rgba?.length,4*w*h)
      while(pos<stop){
        const [x,y,width,height]=[0,2,4,6].map(i=>stdout.readUInt16LE(pos+i))
        assert.ok(width&&height&&x+width<=+w&&y+height<=+h)
        pos+=8
        for(let row=y;row<y+height;row++){
          stdout.copy(rgba,4*(row*w+x),pos,pos+4*width)
          pos+=4*width
        }
      }
      assert.equal(pos,stop)
    }
    assert.ok(rgba.equals(Buffer.from(render.draw(q))),path+' at '+us)
  }
  assert.equal(pos,stdout.length)
  const base=spawnSync(native,[path,'--stream-delta',String(limit)],{
    input:Buffer.concat(records),maxBuffer:16<<20})
  assert.equal(base.status,0,base.stderr.toString())
  assert.ok(base.stdout.equals(Buffer.concat(legacy)),'PR01 and timed responses differ')
  for(const [budget,data] of [[limit,input.subarray(0,7)],[limit-1,input],[0,input]]){
    assert.equal(run(budget,data).status,2)
  }
}

// A second host follows the native deadlines, with no precomputed input
// timestamps. The JS oracle checks every sample of the one-second free run.
export function checkFollower(native,path,side,take,render,held){
  const end=held?3600000000n:1000000n
  const p=spawnSync('python3',['-B','sdk/corpus/take_stream.py',native,path,side,String(end)],{timeout:30000})
  assert.equal(p.status,0,p.error?.message??p.stderr.toString())
  const rows=p.stdout.toString().trim().split('\n')
  let us=0n,bytes=0
  for(const line of rows){
    const [at,w,h,sum,wake,size,...events]=line.split(' ')
    assert.equal(BigInt(at),us)
    const q=take.at(us)
    assert.equal(+w,q.outputWidth)
    assert.equal(+h,q.outputHeight)
    const next=take.nextChange(render,us)
    assert.equal(BigInt(wake),next??0n)
    bytes+=Number(size)
    const stop=next===null||next>end?end:next
    for(let t=us;t<stop;){
      const witness=take.at(t)
      assert.equal(crc32(render.draw(witness)),+sum)
      assert.deepEqual(render.events(witness),events)
      if(held)break
      const hz=BigInt(take.hz)
      t=((t*hz/1000000n+1n)*1000000n+hz-1n)/hz
    }
    us=stop
  }
  assert.equal(us,end)
  if(held)assert.equal(rows.length,3)
  console.log(held?'held hour':'free second',rows.length,'requests',bytes,'reply bytes')
}
