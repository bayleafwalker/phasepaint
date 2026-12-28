const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict')
const unpack=new Function(fs.readFileSync(path.resolve(__dirname,'../../web/runtime.js'),'utf8')+';return unpack')()
const read=name=>unpack(new Blob([fs.readFileSync(name)]))
;(async()=>{
 const data=await read(process.argv[2])
 assert.equal(data[0],0x31504651)
 const first=6+1720*720
 let at=first
 for(let track=0;track<data[4];track++){
   const ramp=at+3+2*data[at],steps=ramp+data[at+1]*data[at+2]
   const original=first+3+2*data[first]
   assert.deepEqual(data.slice(ramp,steps),data.slice(original,original+steps-ramp))
   at=steps+384
 }
 assert.equal(at+384,data.length)
 for(const name of process.argv.slice(3))await assert.rejects(read(name),/Invalid/)
})()
