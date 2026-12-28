import {readFileSync,statSync} from 'node:fs'
import {join,resolve} from 'node:path'
import {fileURLToPath} from 'node:url'
import {briefs} from './briefs.mjs'
import {score} from './score.mjs'

// A missing response counts as an attempt. Never silently narrow the denominator.
export function cohort(dirs){
  if(dirs.length!==3||new Set(dirs.map(d=>resolve(d))).size!==3)
    throw Error('Supply three distinct response directories')
  return dirs.map((directory,i)=>{
    if(!statSync(directory).isDirectory())throw Error('Expected response directory')
    const results=briefs.map(({id})=>{
      const file=join(directory,id+'.json')
      try{
        return score(id,statSync(file).size>2048?Buffer.alloc(2049):readFileSync(file))
      }catch(e){
        if(e.code!=='ENOENT')throw e
        return {id,pass:false,points:0,error:'Missing response'}
      }
    })
    const passed=results.filter(r=>r.pass).length
    return {entry:'ABC'[i],passed,attempts:results.length,passRate:passed/results.length,results}
  })
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url))
  console.log(JSON.stringify(cohort(process.argv.slice(2)),null,2))
