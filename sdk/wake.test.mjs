import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {open} from './core.mjs'
import {packMedia} from './media/index.mjs'
import {openProgram} from './program.mjs'
const life=readFileSync(new URL('../experiments/living/lifeblood/life.wasm',import.meta.url))
const w=13,h=7
function fixture(period,step,count){
  const words=[0x3142464c,w,h,60,1,1,0,0xff121212,period,step,period-1,0xffffffff,0,count]
  const at=words.length
  for(let i=0;i<=count;i++)words.push(0)
  for(let i=0;i<count;i++){
    words[at+i]=words.length
    if(i%11===0)continue
    for(let y=0;y<h;y++){
      // Equivalent ink as one long run or several adjacent runs, plus
      // patterns whose differences can fall between destination centres.
      const begin=1720*y
      if(i%5===1)words.push(begin,begin+w)
      else for(let x=0;x<w;x++){
        if(i%5===2||(x*7+y*13+i*11)%17<5)words.push(begin+x,begin+x+1)
      }
    }
  }
  words[at+count]=words.length
  return new Uint8Array(new Uint32Array(words).buffer)
}
test('Blood projected runs agree with source coordinates for every pose and sample grid',async()=>{
  const p=await openProgram(life,fixture(37,1,37))
  for(let cols=1;cols<=16;cols++)for(let rows=1;rows<=9;rows++){
    const x=cols%5,y=rows%4,width=w-x,height=h-y
    const view={x,y,width,height,w:cols,h:rows}
    const grid=[]
    for(let j=0;j<rows;j++)for(let i=0;i<cols;i++){
      const u=x+Math.floor((i+.5)*width/cols)
      const v=y+Math.floor((j+.5)*height/rows)
      grid.push((v*w+u)*4)
    }
    let previous=p.draw(0).slice()
    for(let i=0;i<37;i++){
      const current=p.draw(i+1).slice()
      assert.equal(p.poseDiffers(0,i,view),grid.some(k=>current[k]!==previous[k]),JSON.stringify({view,i}))
      previous=current
    }
  }
})
test('reverse clocks, skipped slots and u64 tail never sleep across changed samples',async()=>{
  for(const [d,step,count] of [[37,36,37],[17,9,23],[7,2,31],[12,6,9],[29,0,8],[97,1,19],[13,12,4096]]){
    const bytes=await packMedia(fixture(d,step,count),{clocks:['motion']})
    const scene=await open(bytes,{life}),r=await scene.createRenderer()
    const max=(1n<<64n)-1n
    for(const outputWidth of [1,5,13,21]){
      const request={outputWidth,outputHeight:4}
      for(const start of [0n,max-BigInt(2*d)]){
        let held,wake=start
        for(let sample=start;sample<=start+BigInt(2*d);sample++){
          const q={...request,sample},image=r.draw(q)
          if(wake===sample){
            held=image.slice()
            wake=r.nextChange(q,false)
            if(wake!==null)assert(wake>sample&&wake<=max)
          }else assert.deepEqual(image,held)
        }
      }
    }
    r.close()
    scene.close()
  }
})
