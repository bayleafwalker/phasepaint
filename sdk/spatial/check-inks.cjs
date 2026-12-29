const assert=require('node:assert/strict')
const fs=require('node:fs')
const path=require('node:path')
const vm=require('node:vm')
const root=path.resolve(__dirname,'../..')
const source=file=>fs.readFileSync(path.join(root,file),'utf8')
const ctx={ImageData:class {
  constructor(data,width){this.data=data;this.width=width;this.height=data.length/4/width}
}}
vm.runInNewContext(source('wasm.js')+'\n'+source('web/night.js'),ctx)
const rotated=ctx.inks({})
const native=fs.readFileSync(0)
assert.equal(native.length,5760*1024)
for(let t=0;t<5760;t++){
  const ink=rotated(t)
  for(let i=0;i<1024;i++)if(native[t*1024+i]!==ink[i])
    assert.fail('native ink mismatch at tick '+t+', byte '+i+' ('+native[t*1024+i]+' vs '+ink[i]+')')
}
console.log('All 5,898,240 bytes of the cycling palette match web/night.js')
