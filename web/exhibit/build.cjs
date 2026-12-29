// Produce a self-contained directory at any depth. Only reviewed inputs enter the build.
const fs=require('node:fs'),path=require('node:path'),{createHash}=require('node:crypto')
function build(out){
  const read=file=>fs.readFileSync(path.resolve(__dirname,file))
  fs.mkdirSync(out,{recursive:true})
  const write=(name,data)=>fs.writeFileSync(path.join(out,name),data)
  function asset(name,ext,data){
    const hash=createHash('sha256').update(data).digest('hex').slice(0,20)
    const file=name+'-'+hash+'.'+ext
    write(file,data)
    return file
  }
  const assets={
    plate:asset('night','txt',read('../../experiments/giga/plate.frag')),
    light:asset('light','qfp',read('../../experiments/longform/demo.qfp.gz')),
    blood:asset('cycle','wasm',read('../../blood.wasm')),
    runtime:asset('pack','wasm',read('../runtime.wasm'))
  }
  const js=['../../wasm.js','../runtime.js','../night.js','../device.js','player.js'].map(read).join('\n')
  const player=asset('player','js','const assets='+JSON.stringify(assets)+'\n'+js)
  const style=asset('style','css',read('style.css'))
  write('license.txt',Buffer.concat([read('../../LICENSE'),read('../../BLOOD-LICENSE.txt')]))
  write('index.html',read('index.html').toString().replace('STYLE',style).replace('PLAYER',player))
  return {assets,player,style}
}
module.exports=build
if(require.main===module){
  if(!process.argv[2])throw Error('Supply the output directory')
  console.log(build(process.argv[2]))
}
