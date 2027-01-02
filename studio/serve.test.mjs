import {test} from 'node:test'
import assert from 'node:assert/strict'
import {request} from 'node:http'
import {once} from 'node:events'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {mkdtemp,rm,writeFile,mkdir} from 'node:fs/promises'
import {studio,localExports} from './serve.mjs'

test('editor launcher serves browser assets only on the local origin',async t=>{
  const server=studio(new Map([['/camera/',Buffer.from('test')],['/loops/',Buffer.from('loop')],['/current/',Buffer.from('current')],...['brush','reveal','islands','islands-day','island-brush','compare','revised-brush'].map(k=>['/'+k+'/',Buffer.from(k)])])).listen(0,'127.0.0.1')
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
  for(const name of ['brush','reveal','islands','islands-day','island-brush','compare','revised-brush'])assert.match((await get('/'+name+'/')).headers['content-security-policy'],/sandbox allow-scripts allow-downloads;/)
  assert.equal((await get('/gallery/')).statusCode,404)
  for(const path of ['/studio/remix/','/studio/ambient/','/web/','/web/runtime.js','/blood-native/packs/demo.qfp.gz','/experiments/applications/game/gate/','/studio/light/','/experiments/applications/tasks/study.html','/experiments/applications/hosts/dashboard.html','/experiments/living/','/experiments/living/rig/',
      '/experiments/living/treetuber/','/experiments/living/programs.json','/blood.wasm'])
    assert.equal((await get(path)).statusCode,200,path)
  for(const path of ['/.git/config','/README.md','/experiments/living/../living/index.html',
      '/experiments/living/direction.test.mjs','/studio/serve.mjs','/studio/remix/studio.test.mjs','/web/build.sh','/studio/light/%2e%2e/serve.mjs'])
    assert.equal((await get(path)).statusCode,404,path)
  assert.equal((await get('/',{headers:{host:'example.org'}})).statusCode,403)
  assert.equal((await get('/',{method:'POST'})).statusCode,405)
})


test('a workshop contributes four public views and keeps the archive and take private',async t=>{
  const root=await mkdtemp(join(tmpdir(),'phasepaint-serve-'))
  t.after(()=>rm(root,{recursive:true,force:true}))
  const env={PP_WORKSHOP:root}
  await assert.rejects(localExports(env),/ENOENT/)
  for(const name of ['edition','camera'])await mkdir(join(root,name))
  for(const name of ['camera/index.html','edition/index.html','loop.html','glasswater.html',
    'artist.ppa','last-ferry.take.json','extra.html'])await writeFile(join(root,name),name)
  const guide=await localExports({...env,PP_PIN_HTML:join(root,'extra.html')})
  assert.equal(guide.get('/pin-guide/').toString(),'extra.html')
  const pages=await localExports(env)
  assert.deepEqual([...pages.keys()],['/camera/','/gallery/','/loops/','/reveal/'])
  assert.equal(pages.get('/gallery/').toString(),'edition/index.html')
  await assert.rejects(localExports({...env,PP_CAMERA_HTML:join(root,'artist.ppa')}),/Expected local HTML/)
  const override=await localExports({...env,PP_CAMERA_HTML:join(root,'extra.html')})
  assert.equal(override.get('/camera/').toString(),'extra.html')
})
