import assert from 'node:assert/strict'
import {spawnSync} from 'node:child_process'
import {writeFileSync,mkdtempSync,rmSync} from 'node:fs'
import {join,resolve} from 'node:path'
import {tmpdir} from 'node:os'
import {fileURLToPath} from 'node:url'

// Every ordered pair of nonzero, non-opaque alphas. Use three different
// underlying colours in each span. Compute the reference per channel,
// independently of the scene decoder, with two explicit rounding steps.
export function checkBlends(render){
  const mix=(a,b,t)=>Math.floor((a*(255-t)+b*t+127)/255)
  const base=[0,0x7183b2,0xffffff],lo=0x5d30f9,hi=0xeebb11,w=254*3
  const paints=base.map(c=>[c,c,0,0,255,-1,0])
  for(const color of [lo,hi])
    for(let i=1;i<255;i++)paints.push([color,color,0,0,i,-1,0])
  for(let start=1;start<255;start+=36){
    const h=Math.min(36,255-start),shapes=[]
    for(let x=0;x<w;x++)shapes.push([x%3,0,x,0,x+1,h])
    for(let y=0;y<h;y++)for(let x=0;x<w;x+=3){
      shapes.push([3+start+y-1,0,x,y,x+3,y+1],[257+x/3,0,x,y,x+3,y+1])
    }
    const wire=Buffer.from('PN01'+JSON.stringify(['Alpha pairs',w,h,1,[],paints,[[-1,0,[0,0],shapes]],null,[]]))
    const frame=render(wire,w,h)
    assert.equal(frame.length,w*h*4)
    if(process.env.PP_BAD_BLEND&&start===1)frame[5]^=1
    for(let y=0;y<h;y++)for(let x=0;x<w;x++){
      const a=start+y,b=1+Math.floor(x/3),at=4*(y*w+x)
      for(let j=0;j<3;j++){
        const channel=c=>(c>>>(16-8*j))&255
        const first=mix(channel(base[x%3]),channel(lo),a)
        if(frame[at+j]!==mix(first,channel(hi),b))
          throw Error('incorrect rounded blend '+[a,b,x%3,j])
      }
      assert.equal(frame[at+3],255)
    }
  }
}

if(process.argv[1] && resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  const [reader,...args]=process.argv.slice(2)
  const dir=mkdtempSync(join(tmpdir(),'alpha-')),file=join(dir,'alpha.pn')
  try{
    checkBlends(wire=>{
      writeFileSync(file,wire)
      const result=spawnSync(reader,[...args,file,'0'],{timeout:30000})
      if(result.error)throw result.error
      assert.equal(result.status,0,result.stderr.toString())
      return result.stdout
    })
    console.log('64,516 ordered translucent pairs matched on three source colours')
  }finally{rmSync(dir,{recursive:true,force:true})}
}
