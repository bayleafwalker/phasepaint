import {spawnSync} from 'node:child_process'
import {closeSync,mkdirSync,openSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {createHash} from 'node:crypto'
import {editionSource} from './scene.mjs'

const dir=process.argv[2]
if(!process.env.PLAYER||!dir)throw Error('Use PLAYER=... node build.mjs NEW_DIRECTORY')
mkdirSync(dir)
const source=join(dir,'gate.json')
writeFileSync(source,JSON.stringify(editionSource(process.argv[3]??'dusk')))
const fd=openSync(source,'r')
try{
  const result=spawnSync(process.env.PLAYER,['--compile','144'],{stdio:[fd,'pipe','pipe']})
  assertSuccess(result)
  writeFileSync(join(dir,'demo.qfp.gz'),result.stdout)
  const digest=createHash('sha256').update(result.stdout).digest('hex')
  console.log(result.stdout.length+' bytes · '+digest)
}finally{closeSync(fd)}
function assertSuccess(result){
  if(result.error)throw result.error
  if(result.status!==0)throw Error(String(result.stderr))
}
