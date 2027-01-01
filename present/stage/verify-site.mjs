// Compare the deployed response bodies with a local build. Network checks
// never trust remote filenames. The default comparison is byte-for-byte.
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {join} from 'node:path'
import {parseArgs} from 'node:util'
import {edition,digest} from './device/trial.mjs'

// A reviewed block of four Search for Agents meta elements advertised by
// this host on 1 January 2027, immediately before the icon. Treat any
// change in that block as a new observation needing inspection.
const kotona='https://kotona.app/phasepaint/'
export const searchHash='746ac78efb51bd67ca2f319ddac8fec795dc2bd6221f783c4d4395c63828d56e'

export function comparePage(source,response,allowed){
  if(response.equals(source))return null
  assert.ok(allowed,'Response differs from source')
  const start=source.indexOf('<link rel="icon"')
  const n=response.length-source.length
  assert.ok(start>0&&n>0,'Expected a single insertion')
  const extra=response.subarray(start,start+n)
  assert.equal(digest(extra),allowed,'Unrecognized insertion')
  assert.ok(source.equals(Buffer.concat([response.subarray(0,start),response.subarray(start+n)])),
    'Additional HTML changes')
  return {offset:start,bytes:n,sha256:digest(extra)}
}

export async function inspect(folder,url,search=false){
  const origin=new URL(url)
  assert.ok(origin.protocol==='https:'&&origin.href.endsWith('/')&&!origin.search&&!origin.hash)
  if(search)assert.equal(origin.href,kotona,'Exception limited to the measured host and path')
  const {data,hashes}=edition(folder)
  data.set('/edition.json',readFileSync(join(folder,'edition.json')))
  const matches=[],insertions=[]
  for(const [path,bytes] of data){
    const file=path.slice(1)
    const page=file==='index.html'||file==='painting/index.html'
    const address=new URL(page?file.slice(0,-10):file,origin)
    assert.ok(address.href.startsWith(origin.href))
    const result=await fetch(address,{redirect:'error',signal:AbortSignal.timeout(20000)})
    assert.equal(result.status,200,file)
    const received=Buffer.from(await result.arrayBuffer())
    const header=key=>result.headers.get(key)??''
    if(page){
      const extra=comparePage(bytes,received,search?searchHash:null)
      if(extra)insertions.push({file,received:received.length,sha256:digest(received),extra})
      else matches.push(file)
      assert.match(header('content-type'),/^text\/html\b/)
    }else{
      assert.ok(received.equals(bytes),'Asset changed '+file)
      matches.push(file)
    }
    if(file.endsWith('.wasm'))assert.match(header('content-type'),/^application\/wasm\b/)
    if(file.endsWith('.js'))assert.match(header('content-type'),/^(?:text|application)\/javascript\b/)
    if(origin.href===kotona){
      const cache=header('cache-control')
      if(file.startsWith('assets/')){
        assert.match(cache,/\bimmutable\b/,file)
        assert.match(cache,/max-age=31536000/,file)
      }else assert.doesNotMatch(cache,/\bimmutable\b/,file)
      if(page||file.startsWith('assets/figure-')){
        const policy=header('content-security-policy')
        assert.match(policy,/script-src 'self' 'wasm-unsafe-eval'(?:;|$)/,file)
        assert.doesNotMatch(policy,/'unsafe-(?:eval|inline)'/,file)
      }
    }
  }
  return {url:origin.href,hashes,matches,insertions}
}

if(import.meta.main){
  const {values}=parseArgs({options:{folder:{type:'string'},url:{type:'string'},'kotona-search':{type:'boolean'}}})
  console.log(JSON.stringify(await inspect(values.folder,values.url,values['kotona-search']),null,2))
}
