import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {mkdtempSync,readFileSync,writeFileSync,mkdirSync,rmSync,copyFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join,resolve} from 'node:path'
import {fileURLToPath,pathToFileURL} from 'node:url'
import {chromium} from 'playwright'
import {makeDesk} from './current-desk.mjs'
import {openProgram} from '../living/lifeblood/program.mjs'
import {gunzipSync} from 'node:zlib'

const [input,player,keep]=process.argv.slice(2)
if(!input||!player)throw Error('node check-current-desk.mjs MAPPED-WATERFALL PLAYER [OUTPUT]')
const work=mkdtempSync(join(tmpdir(),'current-brush-'))
const folder=resolve(input),file=name=>join(work,name),html=file('brush.html')
const native=(directory,args)=>execFileSync(player,args,{maxBuffer:128<<20,
  env:{...process.env,PP_PACK_DIR:directory,PP_EVENT_LOG:''}})
const bytes=path=>readFileSync(path)
async function run(){
  execFileSync(process.execPath,[fileURLToPath(new URL('current-desk.mjs',import.meta.url)),folder,html])
  const {edit,life,program}=await makeDesk(folder)
  const {w,h,periods}=edit
  assert.deepEqual([w,h,periods.length],[320,180,5])
  // An unrelated map or metadata edit must be caught before a desk is created.
  const bad=file('bad');mkdirSync(bad)
  for(const name of ['demo.qfp.gz','binding.json','report.json','hold.png','owners.png'])copyFileSync(join(folder,name),join(bad,name))
  writeFileSync(join(bad,'owners.png'),'damaged')
  await assert.rejects(makeDesk(bad),/original owners.png/)
  const clean=edit.save(edit.blank())
  assert.throws(()=>edit.load({...clean,identity:'other'}),/different painting/)
  for(const spans of [[[-1,1,1]],[[0,1,1],[0,2,1]],[[0,1,128]],[[0,1,256]],[[0,1.5,0]],[[0,w*h+1,0]]])
    assert.throws(()=>edit.load({...clean,spans}),/stroke|motion/i)
  assert.throws(()=>edit.load({...clean,spans:[[edit.active.indexOf(0),1,0]]}),/outside/)
  const browser=await chromium.launch({executablePath:process.env.CHROME,args:['--disable-gpu']})
  try{
    const page=await browser.newPage({offline:true,viewport:{width:1280,height:890}})
    const errors=[]
    page.on('pageerror',err=>errors.push(err.message))
    const open=async()=>{await page.goto(pathToFileURL(html).href);await page.waitForSelector('main')}
    const click=id=>page.click('#'+id)
    const image=()=>page.locator('#canvas').evaluate(canvas=>canvas.toDataURL())
    const slider=async(id,value)=>page.locator('#'+id).evaluate((el,n)=>{
      el.value=n;el.dispatchEvent(new Event('input'))},value)
    const download=async(id,path)=>{
      const result=page.waitForEvent('download')
      await click(id);await (await result).saveAs(path)
    }
    const stroke=async(x,y,x2=x,y2=y)=>{
      const rect=await page.locator('#canvas').boundingBox()
      const move=(u,v)=>page.mouse.move(rect.x+(u+.5)*rect.width/w,rect.y+(v+.5)*rect.height/h)
      await move(x,y);await page.mouse.down();await move(x2,y2);await page.mouse.up()
    }
    await open()
    const original=await image()
    await download('export',file('untouched.gz'))
    assert.ok(bytes(file('untouched.gz')).equals(bytes(join(folder,'demo.qfp.gz'))))
    // Deliberately cross three streams with owner 3 selected.
    await page.locator('#clocks button').nth(3).click()
    await slider('offset',3)
    await stroke(91,121,231,124)
    await download('save',file('locked.json'))
    const locked=edit.load(JSON.parse(bytes(file('locked.json'))))
    assert.ok(locked.includes(131))
    assert.ok(locked.every((code,k)=>code===128||edit.owners[k]===2))
    await page.locator('#clocks button').first().click()
    await slider('offset',-4)
    await stroke(115,134,116,146)
    await click('hold')
    await stroke(192,111,200,112)
    const edited=await image()
    await click('review');await page.waitForSelector('#witness:not([hidden])',{timeout:10000})
    console.log(await page.locator('#seams').textContent())
    await click('locate');assert.equal(await page.evaluate(()=>document.activeElement.id),'canvas')
    assert.notEqual(edited,original)
    await click('undo');assert.notEqual(await image(),edited)
    assert.ok(await page.locator('#witness').isHidden())
    await click('redo');assert.equal(await image(),edited)
    await click('original');assert.equal(await image(),original)
    await click('original');assert.equal(await image(),edited)
    await click('ownership');assert.notEqual(await image(),edited);await click('ownership')
    await click('mask');assert.notEqual(await image(),edited);await click('mask')
    await download('save',file('currents.json'))
    await click('reset');assert.equal(await image(),original)
    await open()
    const load=path=>page.setInputFiles('#file',path)
    await load(file('currents.json'))
    await page.waitForFunction(()=>document.querySelector('#status').textContent.includes('restored'))
    assert.equal(await image(),edited)
    writeFileSync(file('wrong.json'),JSON.stringify({...clean,identity:'wrong'}))
    await load(file('wrong.json'))
    await page.waitForFunction(()=>document.querySelector('#status').textContent.includes('different painting'))
    assert.equal(await image(),edited)
    await download('export',file('demo.qfp.gz'))
    await click('play');await page.waitForFunction(()=>Number(document.querySelector('#time').value)>2)
    await click('play')
    await page.setViewportSize({width:390,height:844})
    await page.waitForTimeout(70)
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth))
    assert.deepEqual(errors,[])
  }finally{await browser.close()}

  const map=edit.load(JSON.parse(bytes(file('currents.json'))))
  const ids=edit.groups(map)
  assert.deepEqual([...ids.keys()].sort((a,b)=>a-b),[0,124,131])
  const exported=bytes(file('demo.qfp.gz'))
  assert.equal(gunzipSync(exported).toString('ascii',0,4),'LFD1')
  const proof=await openProgram(life,gunzipSync(exported))
  assert.deepEqual(proof.copyProgram(),edit.rewrite(map))
  assert.deepEqual(proof.palette,program.palette)
  const count=Math.max(...periods)
  function frames(path){
    const rgba=native(path,['--crop-stream','demo',String(count)])
    assert.equal(rgba.length,count*w*h*4)
    return new Uint32Array(rgba.buffer,rgba.byteOffset,rgba.length/4)
  }
  const base=frames(folder),result=frames(work)
  let changed=0
  for(let t=0;t<count;t++){
    const preview=new Uint32Array(w*h)
    edit.preview(t,ids,preview)
    const actual=result.subarray(t*w*h,(t+1)*w*h)
    assert.ok(actual.every((rgb,i)=>rgb===preview[i]),'Blood preview mismatch '+t)
    for(let i=0;i<map.length;i++){
      const n=periods[edit.owners[i]],code=map[i]
      const expected=code===0?result[i]:base[((t+code-128+n)%n)*w*h+i]
      if(actual[i]!==expected)throw Error('Pose mismatch at '+[i,t])
      if(actual[i]!==base[t*w*h+i])changed++
    }
  }
  assert.ok(changed>0)
  for(const t of [0,135,1000000007]){
    const independent=(dir,shift)=> {
      const pairs=periods.flatMap((p,i)=>[String(((t*(i+3)+i+shift)%p+p)%p),String(p)])
      const pixels=native(dir,['--draw-phases','demo',...pairs])
      return new Uint32Array(pixels.buffer,pixels.byteOffset,w*h)
    }
    const actual=independent(work,0)
    for(const code of [128,...ids.keys()]){
      const expected=code===0?result:independent(folder,code-128)
      assert.ok(actual.every((rgb,i)=>map[i]!==code||expected[i]===rgb))
    }
  }
  const stats={poses:count,changed,selected:Object.fromEntries([...ids].map(([k,v])=>[k,v.length])),
      exterior:(w*h-map.filter(c=>c!==128).length)*count,html:bytes(html).length,
      edits:bytes(file('currents.json')).length,pack:exported.length}
  if(keep){
    mkdirSync(keep)
    for(const name of ['demo.qfp.gz','currents.json','brush.html'])copyFileSync(file(name),join(keep,name))
    writeFileSync(join(keep,'test.json'),JSON.stringify(stats,null,2))
  }
  console.log(stats)
}
try{await run()}finally{rmSync(work,{force:true,recursive:true})}
