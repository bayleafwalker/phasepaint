// Reopen four independently playable HTML files with no media server.
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs'
import {gunzipSync} from 'node:zlib'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {pathToFileURL} from 'node:url'
import {chromium} from 'playwright'
import {withFirefox} from '../assurance/firefox.mjs'
import {fixtures} from './portable-check.mjs'
import {offline} from './offline.mjs'

const root=mkdtempSync(join(tmpdir(),'pp-compact-'))
const path=name=>join(root,name)
const read=name=>readFileSync(path(name))
const names=['lfb','lfd','qfp1','qfp2']
const url=name=>pathToFileURL(path(name+'.html')).href
const errors=[]
async function witness(){
  const get=id=>document.getElementById(id)
  const until=performance.now()+8000
  while(get('controls').disabled){
    if(get('error').textContent||performance.now()>until)throw Error(get('error').textContent||'Reader unavailable')
    await new Promise(resolve=>setTimeout(resolve,25))
  }
  const canvas=document.querySelector('canvas')
  const rgba=canvas.getContext('2d').getImageData(0,0,canvas.width,canvas.height).data
  let data=''
  for(let i=0;i<rgba.length;i+=8192)data+=String.fromCharCode(...rgba.subarray(i,i+8192))
  return JSON.stringify({sample:get('sample').value,status:get('status').textContent,pixels:btoa(data)})
}
function match(name,view,result){
  const media=path(name+'.pp'),record=path(name+'-'+view)
  const frame=JSON.parse(result)
  const expected=execFileSync('sdk/native/out/mole',[media,'--request',record],{stdio:['ignore','pipe','pipe']})
  assert.ok(expected.equals(Buffer.from(frame.pixels,'base64')),name+' '+view)
  const sample=readFileSync(record).readBigUInt64LE(12).toString()
  assert.equal(frame.sample,sample)
  const events=JSON.parse(read(name+'-'+sample+'.json')).events
  assert.deepEqual(frame.status.split(' · restore and submit ')[0].split(' · ').slice(5),events)
}
let browser
try{
  fixtures(root)
  await assert.rejects(offline(null,null,{compact:true}),/single painting/)
  await assert.rejects(offline(read('pn.pp'),null,{compact:true}),/layered or indexed/)
  await assert.rejects(offline(read('lfb.pp'),read('qfp1-288.pr'),{compact:true}),/request/i)
  browser=await chromium.launch({executablePath:process.env.CHROME})
  const runtimes=new Map()
  for(const name of names){
    const src=read(name+'.pp'),pr=read(name+'-288.pr')
    execFileSync(process.execPath,['sdk/offline.mjs','--compact',path(name+'.html'),path(name+'.pp'),path(name+'-288.pr')])
    const html=read(name+'.html').toString()
    const shell=html.replace(src.toString('base64'),'').replace(pr.toString('base64'),'')
    const profile=name.startsWith('lf')?'layers':'indexed'
    if(runtimes.has(profile))assert.ok(runtimes.get(profile)===shell,'Payload leaked into runtime')
    runtimes.set(profile,shell)
    const general=Buffer.byteLength(await offline(src,pr))-src.toString('base64').length-pr.toString('base64').length
    const fixed=Buffer.byteLength(shell)
    assert.ok(fixed<general/3)
    const decoder=shell.match(/id="decoder" data-profile="\w+">([^<]+)</)[1]
    const graph=shell.match(/startReader\('([^']+)'\)/)[1]
    assert.ok(graph.length+decoder.length<=64000)
    const {sources}=JSON.parse(gunzipSync(Buffer.from(graph,'base64')))
    assert.ok(!sources['pp/graphics']&&!sources['pp/panorama/index'])
    assert.equal(!!sources['pp/indexed'],profile==='indexed')
    const wasm=profile==='layers'?'experiments/living/lifeblood/life.wasm':'web/runtime.wasm'
    assert.ok(gunzipSync(Buffer.from(decoder,'base64')).equals(readFileSync(wasm)))
    console.log(name,{general,fixed,decoder:decoder.length,graph:graph.length,media:src.length,view:pr.length,html:Buffer.byteLength(html)})
    const page=await browser.newPage({offline:true})
    page.setDefaultTimeout(9000)
    page.on('pageerror',err=>errors.push(String(err)))
    page.on('request',req=>{if(/^https?:/.test(req.url()))errors.push(req.url())})
    await page.goto(url(name))
    match(name,'288.pr',await page.evaluate(witness))
    const save=async id=>{
      const download=page.waitForEvent('download')
      await page.click('#'+id)
      return readFileSync(await (await download).path())
    }
    const recovered=await save('recover')
    assert.ok(recovered.equals(src))
    writeFileSync(path('recovered.pp'),recovered)
    assert.ok((await save('save')).equals(pr))
    await page.click('#release')
    await page.click('#release')
    await page.waitForSelector('#controls:enabled')
    match(name,'288.pr',await page.evaluate(witness))
    await page.setInputFiles('#view',path(name+'-18446744073709551615.pr'))
    await page.waitForFunction(()=>document.querySelector('#sample').value==='18446744073709551615')
    match(name,'18446744073709551615.pr',await page.evaluate(witness))
    // A brand new camera must travel in the opposite direction too.
    await page.click('#closer')
    const moved=await save('save')
    assert.ok(!moved.equals(read(name+'-18446744073709551615.pr')))
    writeFileSync(path('moved.pr'),moved)
    const frame=JSON.parse(await page.evaluate(witness))
    const args=[path('recovered.pp'),'--request',path('moved.pr')]
    const readers=[['sdk/native/out/mole']]
    if(process.env.PP_ARM_READER)readers.push(['qemu-aarch64',process.env.PP_ARM_READER])
    for(const [cmd,...prefix] of readers){
      const rgba=execFileSync(cmd,[...prefix,...args],{stdio:['ignore','pipe','pipe']})
      assert.ok(rgba.equals(Buffer.from(frame.pixels,'base64')),name+' return view '+cmd)
    }
    const bad=Buffer.from(pr)
    bad[bad.length-1]^=1
    writeFileSync(path('damaged.html'),html.replace(pr.toString('base64'),bad.toString('base64')))
    await page.goto(url('damaged'))
    await page.waitForSelector('#controls:enabled')
    assert.match(await page.textContent('#error'),/overview/)
    assert.equal(await page.inputValue('#sample'),'0')
    await page.click('#play')
    if(name==='qfp1'){
      const status=await page.textContent('#status')
      await page.waitForTimeout(200)
      await page.click('#play')
      assert.equal(await page.textContent('#status'),status)
      assert.ok(BigInt(await page.inputValue('#sample'))>0n)
    }else await page.waitForFunction(()=>document.querySelector('#sample').value!=='0')
    await page.close()
  }
  assert.deepEqual(errors,[])
  if(process.env.FIREFOX)await withFirefox(async({send,capabilities,requests,context})=>{
    for(const name of names){
      await send('browsingContext.navigate',{context,url:url(name),wait:'complete'})
      const result=await send('script.evaluate',{target:{context},awaitPromise:true,expression:'('+witness+')()'})
      assert.equal(result.type,'success',result.exceptionDetails?.text)
      match(name,'288.pr',result.result.value)
      const restored=await send('script.evaluate',{target:{context},awaitPromise:true,expression:`(async()=>{
        const button=document.getElementById('release')
        button.click()
        if(button.textContent!=='Restore renderer')throw Error('Release failed')
        button.click()
        return (${witness})()
      })()`})
      assert.equal(restored.type,'success',restored.exceptionDetails?.text)
      match(name,'288.pr',restored.result.value)
    }
    assert.deepEqual(requests.filter(u=>/^https?:/.test(u)),[])
    console.log('Firefox',capabilities.browserVersion,'matched all native opening and restored frames')
  })
  console.log('Compact Blood file playback passed')
}finally{
  await browser?.close()
  rmSync(root,{recursive:true,force:true})
}
