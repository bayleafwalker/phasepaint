import {test} from 'node:test'
import assert from 'node:assert/strict'
import {spawnSync} from 'node:child_process'
import {appendFileSync,mkdtempSync,readFileSync,rmSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {copyInputs} from '../acceptance/workspace.mjs'

test('the offline publisher accepts the current reader and protects the last good edition',t=>{
  const tmp=mkdtempSync(join(tmpdir(),'phasepaint-publication-'))
  t.after(()=>rmSync(tmp,{recursive:true,force:true}))
  copyInputs(tmp)
  const cwd=join(tmp,'experiments/materials')
  const file=join(cwd,'dist/materials/Letters-after-dark.html')
  const publish=()=>spawnSync(process.execPath,['publish.mjs'],{cwd,encoding:'utf8',timeout:30000})
  const good=publish()
  assert.ifError(good.error)
  assert.equal(good.status,0,good.stderr)
  const saved=readFileSync(file)
  assert.ok(saved.includes('openProgram'))
  appendFileSync(join(tmp,'experiments/living/lifeblood/program.mjs'),'\nexport function unexpected(){}\n')
  const bad=publish()
  assert.ifError(bad.error)
  assert.notEqual(bad.status,0)
  assert.match(bad.stderr,/Review exports in program/)
  assert.deepEqual(readFileSync(file),saved)
})
