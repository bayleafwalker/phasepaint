import assert from 'node:assert/strict'
import {execFileSync,spawnSync} from 'node:child_process'
import {mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {pathToFileURL} from 'node:url'
import {chromium} from 'playwright'
import {fixtures} from './portable-check.mjs'
import {offline} from './offline.mjs'

const root=mkdtempSync(join(tmpdir(),'pp-book-'))
const path=name=>join(root,name)
const names=['lfb','lfd','pn','qfp1','qfp2']
const entries=names.map(key=>({key:key+' 🪶\n\0',src:key+'.pp',view:key+'-97.resume'}))
const errors=[]
async function fresh(file,visit){
  const browser=await chromium.launch({executablePath:process.env.CHROME})
  try{
    const page=await browser.newPage({offline:true,viewport:{width:390,height:844},reducedMotion:'reduce'})
    page.setDefaultTimeout(5000)
    page.on('pageerror',err=>errors.push(String(err)))
    page.on('request',req=>{if(!req.url().startsWith('data:')&&req.url()!==pathToFileURL(path(file)).href)errors.push(req.url())})
    await page.goto(pathToFileURL(path(file)).href)
    await page.waitForSelector('#collection:enabled')
    const select=async i=>{
      await page.selectOption('#collection',String(i))
      await page.waitForSelector('#collection:enabled')
    }
    const match=async i=>{
      const key=names[i]
      const expected=execFileSync('sdk/native/out/mole',[path(key+'.pp'),'--request',path(key+'-97.resume')])
      const actual=await page.evaluate(()=>{
        const c=document.querySelector('canvas')
        return Array.from(c.getContext('2d').getImageData(0,0,c.width,c.height).data)
      })
      assert.ok(expected.equals(Buffer.from(actual)),key)
    }
    await visit(page,select,match)
    assert.deepEqual(errors,[])
  }finally{await browser.close()}
}
try{
  fixtures(root)
  writeFileSync(path('list.json'),JSON.stringify(entries))
  execFileSync(process.execPath,['sdk/offline.mjs','--collection',path('list.json'),path('book.html'),path('data')])
  const html=readFileSync(path('book.html'),'utf8')
  await fresh('book.html',async(page,select,match)=>{
    await match(0)
    await page.click('#step')
    for(let i=1;i<names.length;i++){await select(i);await match(i)}
    await select(0)
    assert.equal(await page.inputValue('#sample'),'288')
    const got=page.waitForEvent('download')
    await page.click('#positions')
    await (await got).saveAs(path('positions.json'))
  })
  const saved=JSON.parse(readFileSync(path('positions.json')))
  assert.equal(saved.views.length,5)
  assert.equal(saved.current,0)
  writeFileSync(path('wrong.json'),JSON.stringify({...saved,id:'wrong'}))
  writeFileSync(path('invalid.json'),JSON.stringify({...saved,views:[...saved.views,saved.views[0]]}))
  function run(native, file, ...options){
    const args=['-B','sdk/independent/collection.py',path(file.startsWith('overview/')?'overview':'data'),path(file),...options]
    if(native)args.push('--native','sdk/native/out/mole')
    return spawnSync('python3',args)
  }
  function success(result){
    assert.equal(result.status,0,result.stderr.toString())
    return result.stdout
  }
  function reject(result,pattern){
    assert.equal(result.status,2)
    assert.equal(result.stdout.length,0)
    assert.match(result.stderr.toString(),pattern)
  }
  const edited=execFileSync('sdk/native/out/mole',[path('pn.pp'),'--save','--from',path('pn-97.resume'),'--sample','4097'])
  writeFileSync(path('edit.pr'),edited)
  const clients=[['sdk/native/out/mole']]
  if(process.env.PP_COLLECTION_LINUX)clients.push([process.env.PP_COLLECTION_LINUX])
  if(process.env.PP_COLLECTION_ARM)clients.push(['qemu-aarch64',process.env.PP_COLLECTION_ARM])
  for(const [cmd,...args] of clients){
    const read=(file,...options)=>spawnSync(cmd,[...args,'--collection',path('data'),path(file),...options])
    for(const [i,record] of saved.views){
      writeFileSync(path('exact.pr'),Buffer.from(record,'base64'))
      const expected=spawnSync('sdk/native/out/mole',[path(names[i]+'.pp'),'--play',path('exact.pr'),'3','97'])
      const result=read('positions.json','--member',String(i),'--play','3','97')
      assert.deepEqual(success(result),success(expected))
      assert.deepEqual(result.stderr,expected.stderr)
    }
    const changed=success(read('positions.json','--member','2','--save','--sample','4097'))
    const expectedState=structuredClone(saved)
    expectedState.current=2
    expectedState.views[2][1]=edited.toString('base64')
    assert.deepEqual(JSON.parse(changed),expectedState)
    writeFileSync(path('linux.json'),changed)
    const options=['--sample','18446744073709551615','--view','3','2','60','25','90','40','--hold','turn','1','7','--release','swell']
    const held=success(read('positions.json','--save',...options))
    writeFileSync(path('held.json'),held)
    const expectedRecord=success(spawnSync('sdk/native/out/mole',[path('lfb.pp'),'--save','--from',path('lfb-97.resume'),...options]))
    assert.equal(JSON.parse(held).views[0][1],expectedRecord.toString('base64'))
    reject(read('positions.json','--save','--hold','turn','1','0'),/collection/)
    reject(read('positions.json','--save','--view','0','0','99','48','1','1'),/collection/)
    const inputs=[],replies=[]
    for(const [i,record] of saved.views){
      const exact=Buffer.from(record,'base64')
      writeFileSync(path('exact.pr'),exact)
      const oracle=spawnSync('sdk/native/out/mole',[path(names[i]+'.pp'),'--play',path('exact.pr'),'2','97'])
      const rgba=success(oracle)
      for(let j=0;j<2;j++){
        const q=Buffer.alloc(9)
        q[0]=i
        const sample=exact.readBigUInt64LE(12)+BigInt(j*97)
        q.writeBigUInt64LE(sample,1)
        const events=oracle.stderr.toString().trim().split('\n').filter(line=>line.startsWith(sample+'\t')).map(line=>line.split('\t')[1])
        inputs.push(q)
        replies.push(Buffer.from([137,55,...events].join(' ')+'\n'),rgba.subarray(j*rgba.length/2,(j+1)*rgba.length/2))
      }
    }
    const bounded=cmd===process.env.PP_COLLECTION_LINUX
    const rounds=bounded?20:1
    const stream=(input,limit=137*55,save=false)=>spawnSync(bounded?'prlimit':cmd,[
      ...(bounded?['--as='+96*1048576,'--',cmd]:[]),...args,'--collection',path('data'),path('positions.json'),'--stream',String(limit),...(save?['--save']:[])
    ],{input,maxBuffer:8<<20})
    const control=n=>{const b=Buffer.alloc(9);b[0]=255;b.writeBigUInt64LE(BigInt(n),1);return b}
    reject(stream(control(2)),/collection/)
    reject(stream(control(3)),/collection/)
    reject(stream(control(1n<<63n)),/collection/)
    const pressure=spawnSync(cmd,[...args,'--collection',path('data'),path('positions.json'),'--stream','7535','--keep-pair','--save'],
      {input:Buffer.concat([inputs[0],inputs[4],control(2),control(1),inputs[5],control(0),control(2),inputs[0],inputs[5],control(0)])})
    const output=success(pressure)
    const frame=i=>Buffer.concat(replies.slice(i*2,i*2+2))
    const prefix=Buffer.concat([frame(0),frame(4),Buffer.from('cache 2 2 30140\ncache 1 1 0\n'),frame(5),
      Buffer.from('cache 1 0 0\ncache 2 0 0\n'),frame(0),frame(5),Buffer.from('cache 1 0 0\n')])
    assert.ok(output.subarray(0,prefix.length).equals(prefix))
    const afterTrim=JSON.parse(output.subarray(prefix.length))
    assert.equal(afterTrim.current,2)
    assert.equal(Buffer.from(afterTrim.views[2][1],'base64').readBigUInt64LE(12),384n)
    assert.equal(afterTrim.views[0][1],saved.views[0][1])
    const order=[0,2,1,4,0,6,8,7,9,0]
    const paired=spawnSync(cmd,[...args,'--collection',path('data'),path('held.json'),'--stream','7535','--keep-pair','--save'],
      {input:Buffer.concat(order.map(i=>inputs[i]))})
    const mixedFrames=success(paired)
    let offset=0
    for(const i of order){
      const idx=inputs[i][0]
      const sample=inputs[i].readBigUInt64LE(1)
      const view=JSON.parse(held).views[idx][1]
      writeFileSync(path('held.pr'),Buffer.from(view,'base64'))
      const source=path(names[idx]+'.pp')
      const exact=success(spawnSync('sdk/native/out/mole',[source,'--save','--from',path('held.pr'),'--sample',String(sample)]))
      writeFileSync(path('exact.pr'),exact)
      const oracle=spawnSync('sdk/native/out/mole',[source,'--request',path('exact.pr')])
      const pixels=success(oracle)
      const header=[idx===0?'90 40':'137 55',...oracle.stderr.toString().trim().split('\n').filter(Boolean)].join(' ')+'\n'
      const payload=Buffer.concat([Buffer.from(header),pixels])
      assert.ok(mixedFrames.subarray(offset,offset+payload.length).equals(payload))
      offset+=payload.length
    }
    const last=JSON.parse(mixedFrames.subarray(offset))
    assert.equal(last.current,0)
    assert.equal(last.views.length,5)
    assert.ok(Buffer.from(last.views[0][1],'base64').subarray(20).subarray(0,-4).equals(expectedRecord.subarray(20,-4)))
    reject(read('positions.json','--stream','7535','--keep-pair','--keep-pair'),/^$/)
    const frames=success(stream(Buffer.concat(Array(rounds).fill(inputs).flat())))
    assert.ok(frames.equals(Buffer.concat(Array(rounds).fill(replies).flat())))
    const end=success(stream(Buffer.concat(inputs),137*55,true))
    const rendered=Buffer.concat(replies)
    assert.ok(end.subarray(0,rendered.length).equals(rendered))
    const checkpoint=end.subarray(rendered.length)
    const state=JSON.parse(checkpoint)
    assert.equal(state.current,4)
    for(const [index,pr] of state.views){
      const request=Buffer.from(pr,'base64')
      assert.equal(request.readBigUInt64LE(12),inputs[2*index+1].readBigUInt64LE(1))
      assert.ok(request.subarray(20,-4).equals(Buffer.from(saved.views[index][1],'base64').subarray(20,-4)))
    }
    writeFileSync(path('checkpoint.json'),checkpoint)
    assert.ok(success(read('checkpoint.json')).equals(replies.at(-1)))
    const broken=stream(Buffer.concat([inputs[0],inputs[1].subarray(1)]),137*55,true)
    assert.equal(broken.status,2)
    assert.ok(broken.stdout.equals(Buffer.concat(replies.slice(0,2))))
    reject(stream(inputs[0],100),/collection/)
    reject(stream(inputs[0].subarray(1)),/collection/)
    reject(stream(Buffer.alloc(9,128)),/collection/)
    console.log(rounds*10,'resident frames verified',bounded?'at 96 MiB':'')
    const original=readFileSync(path('data/collection.json'),'utf8')
    writeFileSync(path('data/collection.json'),original.replace('lfb','bad'))
    reject(read('positions.json'),/collection/)
    writeFileSync(path('data/collection.json'),original)
    writeFileSync(path('data/0.pp'),Buffer.from('damaged'))
    assert.deepEqual(success(read('positions.json')),success(read('positions.json','--member','1')))
    reject(read('positions.json','--member','0'),/collection/)
    const recovered=JSON.parse(success(read('positions.json','--save')))
    assert.equal(recovered.current,1)
    assert.deepEqual(recovered.views,saved.views.slice(1))
    writeFileSync(path('data/0.pp'),readFileSync(path('lfb.pp')))
    reject(read('wrong.json'),/collection/)
    reject(read('invalid.json'),/collection/)
    const mixed=structuredClone(saved)
    mixed.views[4][1]=mixed.views[0][1]
    writeFileSync(path('mixed.json'),JSON.stringify(mixed))
    reject(read('mixed.json'),/collection/)
    console.log('Collection replay and corruption checks passed',cmd,...args)
  }
  if(process.env.PP_COLLECTION_LINUX){
    const exe=process.env.PP_COLLECTION_LINUX
    const limited=(mib,i)=>spawnSync('prlimit',['--as='+mib*1048576,'--',exe,'--collection',path('data'),path('positions.json'),'--member',String(i)])
    const denied=limited(4,4)
    assert.equal(denied.status,1)
    assert.equal(denied.stdout.length,0)
    for(let i=0;i<30;i++){
      const index=i%5
      writeFileSync(path('exact.pr'),Buffer.from(saved.views[index][1],'base64'))
      const expected=success(spawnSync('sdk/native/out/mole',[path(names[index]+'.pp'),'--request',path('exact.pr')]))
      assert.deepEqual(success(limited(96,index)),expected)
    }
    console.log('30 fresh Linux selections at 96 MiB and low-memory failure passed')
  }
  for(const native of [false,true]){
    assert.deepEqual(success(run(native,'data/start.json')),execFileSync('sdk/native/out/mole',[path('lfb.pp'),'--request',path('lfb-97.resume')]))
    for(const [i,record] of saved.views){
      writeFileSync(path('exact.pr'),Buffer.from(record,'base64'))
      const oracle=spawnSync('sdk/native/out/mole',[path(names[i]+'.pp'),'--request',path('exact.pr')])
      const result=run(native,'positions.json','--member',String(i))
      assert.deepEqual(success(result),success(oracle))
      assert.deepEqual(result.stderr,oracle.stderr)
    }
    reject(run(native,'wrong.json'),/wrong collection/)
    reject(run(native,'invalid.json'),/invalid position/)
    reject(run(native,'positions.json','--replace',path('edit.pr')),/edition|rejected/)
    const update=success(run(native,'positions.json','--member','2','--replace',path('edit.pr'),'--save'))
    if(native)assert.deepEqual(update,readFileSync(path('return.json')))
    writeFileSync(path('return.json'),update)
    writeFileSync(path('data/0.pp'),Buffer.from('damaged'))
    const recovered=JSON.parse(success(run(native,'positions.json','--save')))
    assert.equal(recovered.current,1)
    assert.deepEqual(recovered.views,saved.views.slice(1))
    reject(run(native,'positions.json','--member','0'),/damaged/)
    writeFileSync(path('data/0.pp'),readFileSync(path('lfb.pp')))
  }
  await fresh('book.html',async(page,select,match)=>{
    await match(0)
    for(const file of ['wrong.json','invalid.json']){
      await page.setInputFiles('#resumeCollection',path(file))
      await page.waitForFunction(()=>!document.querySelector('#resumeCollection').value)
      assert.match(await page.textContent('#collectionStatus'),/match|Invalid/i)
      await match(0)
      assert.equal(await page.inputValue('#sample'),'287')
    }
    await page.setInputFiles('#resumeCollection',path('positions.json'))
    await page.waitForFunction(()=>document.querySelector('#sample').value==='288')
    await select(4)
    await match(4)
    assert.deepEqual(JSON.parse(readFileSync(path('linux.json'))),JSON.parse(readFileSync(path('return.json'))))
    await page.setInputFiles('#resumeCollection',path('checkpoint.json'))
    await page.waitForFunction(()=>document.querySelector('#sample').value==='384')
    assert.equal(await page.inputValue('#collection'),'4')
    await select(0)
    assert.equal(await page.inputValue('#sample'),'385')
    await page.setInputFiles('#resumeCollection',path('linux.json'))
    await page.waitForFunction(()=>document.querySelector('#sample').value==='4097')
    assert.equal(await page.inputValue('#collection'),'2')
    await select(0)
    assert.equal(await page.inputValue('#sample'),'288')
  })
  function corrupt(name){
    const value=readFileSync(path(name),'base64')
    assert.ok(html.includes(value))
    return html.replace(value,(value[0]==='A'?'B':'A')+value.slice(1))
  }
  writeFileSync(path('bad.html'),corrupt('lfb.pp'))
  await fresh('bad.html',async(page,select,match)=>{
    await match(1)
    assert.equal(await page.inputValue('#collection'),'1')
    assert.ok(await page.evaluate(()=>document.querySelector('#collection').options[0].disabled))
    await select(2)
    await match(2)
    await page.setInputFiles('#resumeCollection',path('positions.json'))
    await page.waitForFunction(()=>!document.querySelector('#resumeCollection').value)
    assert.equal(await page.inputValue('#collection'),'1')
    await match(1)
  })
  writeFileSync(path('camera.html'),corrupt('pn-97.resume'))
  await fresh('camera.html',async(page,select,match)=>{
    await match(0)
    await select(2)
    assert.match(await page.textContent('#collectionStatus'),/camera/i)
    assert.equal(await page.inputValue('#sample'),'0')
    await select(1)
    await match(1)
  })
  const data=entries.map(({key,src,view})=>({key,src:readFileSync(path(src)),view:readFileSync(path(view))}))
  await assert.rejects(offline(null,null,{collection:[data[0],data[0]]}),/key/)
  await assert.rejects(offline(null,null,{collection:[{...data[0],view:data[1].view}]}),/request/)
  await offline(null,null,{collection:data.map(({key,src})=>({key,src})),directory:path('overview')})
  const start=JSON.parse(readFileSync(path('overview/start.json')))
  assert.equal(start.views.length,5)
  assert.equal(success(run(true,'overview/start.json')).length,96*48*4)
  const key='</script><img src=x>🪶'
  const escaped=await offline(null,null,{collection:[{...data[0],key}]})
  assert.ok(!escaped.includes(key))
  console.log('Offline collection survived fresh browsers, position replay, damaged scene and damaged camera')
}finally{rmSync(root,{recursive:true,force:true})}
