import {execFileSync} from 'node:child_process'
import {createHash} from 'node:crypto'
import {readFile,mkdtemp,writeFile,rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {fileURLToPath} from 'node:url'
import assert from 'node:assert/strict'

const root=fileURLToPath(new URL('.',import.meta.url))
const pack=await readFile(new URL('../../living/lifeblood/programs/north-mole.qfp.gz',import.meta.url))
assert.deepEqual(pack,await readFile(join(root,'north-mole.qfp.gz')))
const dir=await mkdtemp(join(tmpdir(),'phasepaint-godot-'))
try{
  await writeFile(join(dir,'demo.qfp.gz'),pack)
  const output=execFileSync(process.env.GODOT||'godot',['--headless','--path',root,'--script','check.gd'],{
    encoding:'utf8',timeout:30000})
  console.log(output.split('\n').find(line=>line.startsWith('loop ')))
  const lines=output.split('\n').filter(line=>line.startsWith('sample '))
  assert.match(output,/^verified$/m)
  assert.equal(lines.length,15)
  const run=(command,tick)=>execFileSync(process.env.PLAYER||'phasepaint',[command,'demo',tick],{
    env:{...process.env,PP_PACK_DIR:dir},maxBuffer:6000000,timeout:30000})
  for(const line of lines){
    const [,tick,hash,events]=line.split(' ')
    const pixels=run('--seek',tick)
    const native=createHash('sha256')
    for(let y=0;y<48;y++)native.update(pixels.subarray(y*1720*4,(y*1720+96)*4))
    assert.equal(hash,native.digest('hex'),'native frame '+tick)
    assert.equal(events,run('--events',tick).toString().trim().split('\n').join(','),'active events '+tick)
  }
  console.log('Godot and Blood matched 15 RGBA crops and marker sets, including wrap, late seeks and replay.')
}finally{
  await rm(dir,{recursive:true,force:true})
}
