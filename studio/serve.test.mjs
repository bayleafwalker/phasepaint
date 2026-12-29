import {test} from 'node:test'
import assert from 'node:assert/strict'
import {request} from 'node:http'
import {once} from 'node:events'
import {studio} from './serve.mjs'

test('editor launcher serves browser assets only on the local origin',async t=>{
  const server=studio(new Map([['/camera/',Buffer.from('test')],['/loops/',Buffer.from('loop')],['/current/',Buffer.from('current')],...['brush','reveal','islands','islands-day'].map(k=>['/'+k+'/',Buffer.from(k)])])).listen(0,'127.0.0.1')
  t.after(()=>server.close())
  await once(server,'listening')
  const port=server.address().port
  const get=(path,options={})=>new Promise((resolve,reject)=>{
    request({host:'127.0.0.1',port,path,...options},res=>{
      res.resume()
      resolve(res)
    }).on('error',reject).end()
  })
  assert.equal((await get('/')).headers.location,'/experiments/living/?scene=last-ferry')
  assert.match((await get('/camera/')).headers['content-security-policy'],/sandbox allow-scripts/)
  assert.match((await get('/loops/')).headers['content-security-policy'],/sandbox allow-scripts allow-downloads;/)
  assert.match((await get('/current/')).headers['content-security-policy'],/sandbox allow-scripts allow-downloads;/)
  for(const name of ['brush','reveal','islands','islands-day'])assert.match((await get('/'+name+'/')).headers['content-security-policy'],/sandbox allow-scripts allow-downloads;/)
  assert.equal((await get('/gallery/')).statusCode,404)
  for(const path of ['/studio/light/','/experiments/applications/tasks/study.html','/experiments/applications/hosts/dashboard.html','/experiments/living/','/experiments/living/rig/',
      '/experiments/living/treetuber/','/experiments/living/programs.json','/blood.wasm'])
    assert.equal((await get(path)).statusCode,200,path)
  for(const path of ['/.git/config','/README.md','/experiments/living/../living/index.html',
      '/experiments/living/direction.test.mjs','/studio/serve.mjs','/studio/light/%2e%2e/serve.mjs'])
    assert.equal((await get(path)).statusCode,404,path)
  assert.equal((await get('/',{headers:{host:'example.org'}})).statusCode,403)
  assert.equal((await get('/',{method:'POST'})).statusCode,405)
})
