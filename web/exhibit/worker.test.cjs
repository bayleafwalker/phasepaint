// Use the host's local Wrangler installation. No account or network deployment.
const {unstable_dev}=require('wrangler')
const fs=require('node:fs'),path=require('node:path'),os=require('node:os')
const assert=require('node:assert/strict')
const root=fs.mkdtempSync(path.join(os.tmpdir(),'pp-assets-'))
process.chdir(root)
const prefix='/paintings/views/'
const dir=path.join(root,'dist',prefix)
require('./build.cjs')(dir)
fs.copyFileSync(path.join(__dirname,'headers.txt'),path.join(root,'dist','_headers'))
const script=path.join(root,'sentinel.mjs')
const config=path.join(root,'wrangler.json')
fs.writeFileSync(script,"export default {fetch(){return new Response('application invoked',{status:418})}}")
fs.writeFileSync(config,JSON.stringify({name:'static-test',compatibility_date:'2026-04-08',
  main:'sentinel.mjs',assets:{directory:'./dist',binding:'ASSETS'}}))
let worker
async function verify(){
  worker=await unstable_dev(script,{config,ip:'127.0.0.1',port:0,experimental:{disableExperimentalWarning:true}})
  const url='http://localhost'+prefix
  const miss=await worker.fetch(url+'missing')
  assert.equal(miss.status,418)
  for(const file of fs.readdirSync(dir)){
    const address=file==='index.html'?'?scene=mail':file
    const response=await worker.fetch(url+address)
    assert.equal(response.status,200,file)
    assert.deepEqual(Buffer.from(await response.arrayBuffer()),fs.readFileSync(path.join(dir,file)))
    if(file==='index.html')assert.match(response.headers.get('content-security-policy')||'',/wasm-unsafe-eval/)
    else if(file!=='license.txt')assert.match(response.headers.get('cache-control')||'',/immutable/,file)
  }
  console.log('Missing asset invoked sentinel. All files served directly with expected headers.')
}
verify().finally(async()=>{await worker?.stop();fs.rmSync(root,{recursive:true})})
