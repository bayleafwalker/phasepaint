// Exercise actual file: navigation, including a fresh document at a saved time.
import {withFirefox} from '../assurance/firefox.mjs'
import {chromium} from 'playwright'
import {spawnSync} from 'node:child_process'
import {mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {pathToFileURL} from 'node:url'
import assert from 'node:assert/strict'
import {fixtures} from './portable-check.mjs'
import {openEdition} from './request.mjs'
import {compileTake,compilePerformance,saveTakeMark,restoreTakeMark} from './take.mjs'
import {offline} from './offline.mjs'

const root=mkdtempSync(join(tmpdir(),'pp-offline-take-'))
const file=name=>join(root,name)
const max=2n**64n-1n
const witnesses=[]
let browser,count=0
try{
  fixtures(root)
  browser=await chromium.launch({executablePath:process.env.CHROME})
  const page=await browser.newPage({offline:true,reducedMotion:'reduce'})
  const errors=[]
  page.on('pageerror',e=>errors.push(String(e)))
  page.on('request',r=>{if(/^https?:/.test(r.url()))errors.push(r.url())})
  const loaded=async url=>{
    await page.goto(url)
    await page.waitForFunction(()=>!document.querySelector('#controls').disabled||document.querySelector('#error').textContent)
    assert.equal(await page.innerText('#error'),'')
    assert.equal(await page.innerText('#toggle'),'Play')
  }
  for(const name of ['lfb','lfd','pn','qfp1','qfp2']){
    const path=file(name+'.pp'),painting=readFileSync(path)
    const scene=await openEdition(painting,{life:readFileSync('experiments/living/lifeblood/life.wasm'),indexed:readFileSync('web/runtime.wasm')})
    const {clocks}=scene.info
    const base={outputWidth:63,outputHeight:32}
    const cut={outputWidth:39,outputHeight:21,phases:clocks.length?{[clocks[0]]:[2,5]}:{}}
    const wires=[compileTake(scene,[{us:0,request:base},{us:60000,request:cut},{us:140000,request:base}])]
    if(name==='lfb')for(const format of ['TD01','TC01']){
      const frames=[0,60,140].map((ms,i)=>({ms,value:()=>[i*2,5]}))
      wires.push(compilePerformance(scene,{channels:['turn'],frames},{[clocks[0]]:'turn'},base,format))
    }
    // Changing only a future edit must invalidate a position, even
    // when the current request and the recording length stay identical.
    const other=compileTake(scene,[{us:0,request:base},{us:60000,request:cut},{us:140000,request:{...base,sample:10n}}])
    scene.close()
    for(const take of wires){
      const side=file('take.tk'),html=file('reader.html')
      writeFileSync(side,take)
      const corrupt=Uint8Array.from(take)
      corrupt[corrupt.length-1]^=1
      await assert.rejects(offline(painting,null,{take:corrupt}))
      await assert.rejects(offline(painting,null,{take,timeUs:max+1n}))
      await assert.rejects(offline(painting,new Uint8Array(),{take}))
      if(name==='lfb')await assert.rejects(offline(readFileSync(file('lfd.pp')),null,{take}))
      const source=await offline(painting,null,{take,timeUs:60000n})
      writeFileSync(html,source)
      const url=pathToFileURL(html).href
      await loaded(url)
      const bookmarks=new Set([59999,60000])
      async function verify(us){
        const result=spawnSync(process.env.PLAYER??'sdk/native/out/mole',[path,'--take',side,String(us)])
        assert.equal(result.status,0,result.stderr.toString())
        const canvas=await page.evaluate(()=>{
          const c=document.querySelector('canvas')
          return Array.from(c.getContext('2d').getImageData(0,0,c.width,c.height).data)
        })
        assert.ok(Buffer.from(canvas).equals(result.stdout),name+' pixels at '+us)
        assert.equal(await page.innerText('#status'),[us+' µs',...result.stderr.toString().split('\n').filter(Boolean)].join(' · '))
        if(bookmarks.delete(us)){
          const copy=file('test-'+count+'.html')
          writeFileSync(copy,source)
          witnesses.push({url:pathToFileURL(copy).href+'#us='+us,pixels:result.stdout,status:await page.innerText('#status')})
        }
        count++
        return result.stdout
      }
      const initial=await verify(60000)
      const native=process.env.PLAYER??'sdk/native/out/mole'
      const mark=file('position.tm')
      const pending=page.waitForEvent('download')
      await page.click('#savePosition')
      await (await pending).saveAs(mark)
      const savedMark=readFileSync(mark)
      assert.equal(savedMark.length,48)
      assert.equal(await restoreTakeMark(take,savedMark),60000n)
      const resumed=spawnSync(native,[path,'--resume-take',side,mark])
      assert.equal(resumed.status,0)
      assert.ok(initial.equals(resumed.stdout))
      const future=spawnSync(native,[path,'--resume-take',side,mark,'80000'])
      assert.equal(future.status,0)
      const created=spawnSync(native,[path,'--mark-take',side,'60000'])
      assert.equal(created.status,0)
      assert.ok(created.stdout.equals(savedMark))
      const py=spawnSync('python3',['-B','sdk/independent/take.py',path,side,'60000','--mark'])
      assert.equal(py.status,0,py.stderr.toString())
      assert.ok(py.stdout.equals(savedMark))
      const pyResume=spawnSync('python3',['-B','sdk/independent/take.py',path,side,'--resume',mark])
      assert.equal(pyResume.status,0,pyResume.stderr.toString())
      assert.ok(pyResume.stdout.equals(initial))
      const before=spawnSync(native,[path,'--mark-take',side,'59999'])
      assert.equal(before.status,0)
      writeFileSync(mark,before.stdout)
      await page.setInputFiles('#position',mark)
      await page.waitForFunction(()=>document.querySelector('#time').value==='59999')
      await verify(59999)
      const damaged=Buffer.from(savedMark)
      damaged[6]^=1
      writeFileSync(mark,damaged)
      await page.setInputFiles('#position',mark)
      await page.waitForSelector('#error:not(:empty)')
      await verify(59999)
      assert.equal(spawnSync(native,[path,'--resume-take',side,mark]).status,2)
      if(take===wires[0]){
        assert.equal(other.length,take.length)
        writeFileSync(mark,await saveTakeMark(other,59999))
        await assert.rejects(restoreTakeMark(take,readFileSync(mark)),/different recording/)
        assert.equal(spawnSync(native,[path,'--resume-take',side,mark]).status,2)
      }
      const finalMark=await saveTakeMark(take,max)
      writeFileSync(mark,finalMark)
      assert.equal(spawnSync(native,[path,'--resume-take',side,mark,'1']).status,2)
      for(const us of [max,59999,140000,60001]){
        await page.fill('#time',String(us))
        await page.press('#time','Enter')
        const output=await verify(us)
        if(us===140000)assert.ok(future.stdout.equals(output))
      }
      await page.click('#mark')
      await page.waitForURL(url+'#us=60001')
      const saved=page.url()
      assert.equal(saved,url+'#us=60001')
      await page.goto('about:blank')
      await loaded(saved)
      await verify(60001)
      await page.click('#toggle')
      await page.waitForTimeout(120)
      await page.click('#toggle')
      const at=BigInt(await page.inputValue('#time'))
      assert.ok(at>140000n)
      const paused=await verify(at)
      await page.click('details:first-of-type summary')
      for(const [id,bytes] of [['media',painting],['wire',take]]){
        const next=page.waitForEvent('download')
        await page.click('#'+id)
        assert.ok(readFileSync(await (await next).path()).equals(bytes))
      }
      const view=page.waitForEvent('download')
      await page.click('#view')
      const restored=spawnSync(process.env.PLAYER??'sdk/native/out/mole',[path,'--request',await (await view).path()])
      assert.equal(restored.status,0)
      assert.ok(restored.stdout.equals(paused))
      writeFileSync(html,source.replace(Buffer.from(take).toString('base64'),Buffer.from(corrupt).toString('base64')))
      await page.goto('about:blank')
      await page.goto(url)
      await page.waitForSelector('#error:not(:empty)')
      assert.ok(await page.isDisabled('#toggle'))
      assert.deepEqual(errors,[])
    }
  }
  console.log(count+' offline timed frames and event sets matched native')
  if(process.env.FIREFOX)await withFirefox(async({send,context,requests})=>{
    async function read(){
      const end=performance.now()+10000
      while(document.querySelector('#controls').disabled){
        const error=document.querySelector('#error').textContent
        if(error||performance.now()>end)throw Error(error||'Timed out')
        await new Promise(resolve=>setTimeout(resolve,20))
      }
      const c=document.querySelector('canvas')
      return JSON.stringify([document.querySelector('#status').textContent,
        Array.from(c.getContext('2d').getImageData(0,0,c.width,c.height).data)])
    }
    for(const {url,pixels,status} of witnesses){
      await send('browsingContext.navigate',{context,url,wait:'complete'})
      const reply=await send('script.evaluate',{target:{context},awaitPromise:true,expression:'('+read+')()'})
      assert.equal(reply.type,'success',reply.exceptionDetails?.text)
      const [text,canvas]=JSON.parse(reply.result.value)
      assert.equal(text,status)
      assert.ok(Buffer.from(canvas).equals(pixels))
    }
    assert.deepEqual(requests.filter(url=>/^https?:/.test(url)),[])
    console.log(witnesses.length+' Firefox bookmarks matched native')
  },60000)
}finally{
  await browser?.close()
  rmSync(root,{recursive:true,force:true})
}
