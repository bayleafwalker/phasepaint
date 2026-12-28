// Draw consecutive poses from the installed Blood renderer. Output PNG on stdout.
const {execFileSync}=require('node:child_process')
const sharp=require('sharp')
const assert=require('node:assert/strict')
const [exe,id,...args]=process.argv.slice(2)
const [x,y,width,height,start=0,stride=3,columns=3,rows=3]=args.map(Number)
assert([x,y,width,height,start,stride,columns,rows].every(Number.isInteger))
assert(x>=0 && y>=0 && x+width<=1720 && y+height<=720 && start>=0 && stride>0)
const panels=[]
;(async()=>{
 for(let j=0;j<rows;j++)for(let i=0;i<columns;i++){
   const tick=(start+stride*(j*columns+i))%384
   const frame=execFileSync(exe,['--dump',id,String(tick)],{maxBuffer:5000000})
   const input=await sharp(frame,{raw:{width:1720,height:720,channels:4}}).extract({left:x,top:y,width,height}).png().toBuffer()
   panels.push({input,left:i*(width+2),top:j*(height+2)})
 }
 await sharp({create:{width:columns*(width+2)-2,height:rows*(height+2)-2,channels:3,background:'#191520'}})
   .composite(panels).png().pipe(process.stdout)
})()
