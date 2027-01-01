import { execFileSync, spawnSync } from 'node:child_process'
import { closeSync, mkdtempSync, openSync, readFileSync, writeFileSync, unlinkSync, rmdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { validate } from '../../experiments/living/validate.mjs'

// Only at publication time. The existing transport tool checks a lossless
// round trip before selecting the smaller representation. An edition binds
// its editable projects to the chosen bytes, so opt in before publication.
export function transport(pack,mode='best'){
  const dir=mkdtempSync(join(tmpdir(),'phasepaint-transport-'))
  const src=join(dir,'in.qfp.gz'),dest=join(dir,'out.qfp.gz')
  const converter=fileURLToPath(new URL('../../blood-native/transport/lfd.py',import.meta.url))
  try{
    writeFileSync(src,pack)
    execFileSync('python3',['-B',converter,mode,src,dest],{stdio:'pipe',timeout:60000})
    return readFileSync(dest)
  }finally{rmSync(dir,{recursive:true,force:true})}
}

export function compilePainting(source) {
  if (!process.env.PLAYER) throw Error('Set PLAYER to the native Phasepaint Blood executable')
  validate(source.scene)
  // The compiler reads stdin to EOF. A regular file also works with a
  // synchronous caller when the editable masks exceed a pipe buffer.
  const dir = mkdtempSync(join(tmpdir(),'phasepaint-source-'))
  const name = join(dir,'source.json')
  writeFileSync(name,JSON.stringify(source))
  const fd = openSync(name,'r')
  try {
    const result = spawnSync(process.env.PLAYER,['--compile','144'],{
      stdio:[fd,'pipe','pipe'],timeout:60000,maxBuffer:2**20
    })
    if (result.error) throw result.error
    if (result.status!==0) throw Error(String(result.stderr))
    return result.stdout
  } finally {
    closeSync(fd)
    unlinkSync(name)
    rmdirSync(dir)
  }
}
