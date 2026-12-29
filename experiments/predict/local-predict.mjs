import {execFileSync} from 'node:child_process'
import {fileURLToPath} from 'node:url'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {openSync,closeSync,readFileSync,mkdtempSync,writeFileSync,rmSync} from 'node:fs'

// Explicit files also work on restricted hosts where synchronous child pipes fail.
export function invoke(tool,args,{input,...options}){
  const dir=mkdtempSync(join(tmpdir(),'pin-analysis-'))
  const source=join(dir,'in'),dest=join(dir,'out')
  try{
    writeFileSync(source,input)
    const fd=openSync(source,'r'),out=openSync(dest,'w')
    try{execFileSync(tool,args,{...options,stdio:[fd,out,'inherit']})}
    finally{closeSync(fd);closeSync(out)}
    return readFileSync(dest)
  }finally{rmSync(dir,{recursive:true,force:true})}
}

// Fit the simulator once. No original hidden positions are sent to Python.
export function predict(trials,explain=false){
  return JSON.parse(invoke(process.env.PY||'python3',['-c',
  'import json,sys,torch; from repair import repair,models; torch.set_num_threads(1); net=models(); print(json.dumps([repair(path,root,net,explain=sys.argv[1]=="1") for path,root in json.load(sys.stdin)]))',explain?'1':'0'],
  {cwd:fileURLToPath(new URL('.',import.meta.url)),input:JSON.stringify(trials.map(t=>[t.observed,t.root])),timeout:180000}))
}
