// Rehearse a small, editable project against an extracted offline editor.
// This is an author's check. Nothing here is loaded by a reader.
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {createHash} from 'node:crypto'
import {mkdir,mkdtemp,readFile,rm,writeFile} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {basename,dirname,join,resolve} from 'node:path'
import {fileURLToPath,pathToFileURL} from 'node:url'
import {chromium} from 'playwright'
import sharp from 'sharp'

import {firefox,webkit} from './drivers.mjs'
import {embeddedFonts,measureText,pictures,visit} from './field-views.mjs'

const [editor,out,engine='chromium',study='harbour']=process.argv.slice(2)
assert.ok(['chromium','firefox','webkit','webkit-embed'].includes(engine),'Use chromium, firefox, webkit or webkit-embed')
assert.ok(editor&&out,'Supply Editor.html and a new directory for the evidence')
assert.ok(['harbour','counter'].includes(study),'Use the harbour or counter study')
const counter=study==='counter'
const path=counter?join(dirname(editor),'Which-letter.phasepaint.json'):
  fileURLToPath(new URL('Harbour.phasepaint.json',import.meta.url))
const project=await readFile(path)
const {slides}=JSON.parse(project)
const digest=data=>createHash('sha256').update(data).digest('hex')
const report={project:digest(project),editor:digest(await readFile(editor)),platform:process.platform,
  screens:[],print:[],pages:[]}
const normalized=text=>text.normalize('NFKC').replace(/[\s\p{Bidi_Control}]/gu,'')
await mkdir(out)
const address=pathToFileURL(resolve(editor)).href
const reference=pictures(study)
assert.equal(slides.length,reference.length)
if(counter)assert.deepEqual(slides.map(s=>s.id),['watch','first','last','evidence'])

async function play({evaluate,size,capture,print,fonts,printStyles,opened=false}){
  const step=(action,data)=>evaluate('('+visit+')('+JSON.stringify(action)+','+JSON.stringify(data)+')')
  async function measure(selector,expected){
    const {text,...result}=await evaluate('('+measureText+')(document.querySelector('+JSON.stringify(selector)+'))')
    assert.equal(text,expected)
    if(fonts)result.fonts=await fonts(selector)
    return result
  }
  if(!opened)await step('open',{name:basename(path),source:project.toString()})
  // GTK's browser window includes its own toolbar with a minimum width.
  // The actual CSS width, which can differ slightly, goes into the report.
  const narrow=engine==='webkit'?480:320
  for(const [w,h] of [[narrow,690],[960,580],[1440,900]]){
    await size(w,h)
    for(const [i,slide] of slides.entries()){
      const {width,overflow,labels}=await step('read',slide.title)
      assert.ok(Math.abs(width-w)<(engine==='webkit'?10:1),'Unexpected viewport '+width+' for '+w)
      if(i===0)assert.equal(await step('overflow'),true,'An over-wide paragraph must fail the layout check')
      const heading=await measure('#heading',slide.title)
      const caption=await measure('#body',slide.body)
      if(counter){
        if(i===1)assert.deepEqual(labels,['B1 first','B8 first'])
        if(i===2)assert.deepEqual(labels,['Pick 8 of 8'])
        if(i===3)assert.deepEqual(labels,['Pick 8 of 8','B8 first'])
      }else if(i>=2)assert.match(labels[0],i===2?/57 waiting/:/49 waiting/)
      await writeFile(join(out,slide.id+'-'+width+'.png'),await capture())
      const scroll=await step('next')
      report.screens.push({width,id:slide.id,heading,caption,overflow,scroll})
    }
  }
  const painted=await step('handout')
  assert.equal(painted.length,slides.length)
  const rgb=src=>sharp(src).removeAlpha().raw().toBuffer()
  if(printStyles)await printStyles()
  else report.handout=[]
  for(const [i,slide] of slides.entries()){
    const root='#handout article:nth-of-type('+(i+1)+') '
    const heading=await measure(root+'h2',slide.title)
    const caption=await measure(root+'p',slide.body)
    const source=await rgb(Buffer.from(painted[i],'base64'))
    assert.ok(source.equals(reference[i]),slide.id+' differs from the editable artwork')
    if(printStyles)report.print.push({id:slide.id,heading,caption})
    else report.handout.push({id:slide.id,heading,caption,art:digest(source)})
  }
  if(print)for(const format of ['A4','Letter']){
    const pdf=join(out,format+'.pdf'),prefix=join(out,format+'-art')
    await writeFile(pdf,await print(format))
    const text=execFileSync('pdftotext',['-layout',pdf,'-'],{encoding:'utf8'})
    await writeFile(join(out,format+'.txt'),text)
    const pages=text.split('\f').filter(p=>p.trim())
    assert.equal(pages.length,slides.length,'One sheet per slide')
    const images=execFileSync('pdfimages',['-list',pdf],{encoding:'utf8'}).split('\n')
      .map(row=>row.trim().split(/\s+/)).filter(row=>row[2]==='image')
    assert.deepEqual(images.map(row=>Number(row[0])),[1,2,3,4])
    const resolution=images.map(row=>row.slice(12,14).map(Number))
    assert.ok(resolution.every(pair=>pair.length===2&&pair.every(ppi=>ppi>0)))
    for(const scale of resolution.slice(counter?1:3))
      assert.deepEqual(scale,resolution[2],format+' printed the comparison at different scales')
    execFileSync('pdfimages',['-png',pdf,prefix])
    const fonts=execFileSync('pdffonts',[pdf],{encoding:'utf8'})
    await writeFile(join(out,format+'-fonts.txt'),fonts)
    report.fonts??={}
    report.fonts[format]=embeddedFonts(fonts)
    for(const [i,slide] of slides.entries()){
      for(const field of ['title','body'])
        assert.ok(normalized(pages[i]).includes(normalized(slide[field])),format+' missing '+slide.id+' '+field)
      const image=await rgb(prefix+'-'+String(i).padStart(3,'0')+'.png')
      assert.ok(reference[i].equals(image),format+' changed printed painting '+slide.id)
      report.pages.push({format,id:slide.id,art:digest(image),ppi:resolution[i]})
    }
  }
  assert.deepEqual(await step('resources'),[])
}

async function chromiumRun(){
  const browser=await chromium.launch({executablePath:process.env.CHROME||process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH})
  try{
    report.browser=browser.version()
    const ctx=await browser.newContext({offline:true,reducedMotion:'reduce'})
    const page=await ctx.newPage()
    const network=[],errors=[]
    page.on('request',req=>{if(/^https?:/.test(req.url()))network.push(req.url())})
    page.on('pageerror',err=>errors.push(err.message))
    await page.goto(address)
    await page.waitForSelector('main canvas')
    await page.locator('#inside').click()
    await page.getByRole('button',{name:'Open project'}).click()
    await page.getByLabel('Open a saved project').setInputFiles({
      name:basename(path),mimeType:'application/json',buffer:project
    })
    await page.getByRole('button',{name:'Open '+slides.length+' slides'}).click()
    const client=await ctx.newCDPSession(page)
    await client.send('DOM.enable')
    await client.send('CSS.enable')
    await play({
      opened:true,
      evaluate:expr=>page.evaluate(expr),
      size:(width,height)=>page.setViewportSize({width,height}),
      capture:()=>page.screenshot({fullPage:true}),
      printStyles:()=>page.emulateMedia({media:'print'}),
      print:format=>page.pdf({format,landscape:true,printBackground:format==='A4'}),
      async fonts(selector){
        const {root}=await client.send('DOM.getDocument')
        const {nodeId}=await client.send('DOM.querySelector',{nodeId:root.nodeId,selector})
        const {fonts}=await client.send('CSS.getPlatformFontsForNode',{nodeId})
        assert.ok(fonts.length>0&&fonts.every(f=>f.glyphCount>0&&!f.isCustomFont),selector+' missing system font')
        return fonts.map(f=>[f.familyName,f.glyphCount])
      }
    })
    assert.deepEqual(network,[])
    assert.deepEqual(errors,[])
  }finally{await browser.close()}
}

async function embed(browser,dir){
  // Give an unmodified local copy a real 320px layout viewport even
  // when the GTK window cannot shrink that far.
  await writeFile(join(dir,'Editor.html'),await readFile(editor))
  const host=join(dir,'host.html')
  await writeFile(host,'<!doctype html><meta charset="utf-8"><style>body{margin:0}iframe{display:block;border:0}</style>'+
    '<iframe title="Phasepaint Present" src="Editor.html" width="320" height="690"></iframe>')
  await browser.size(520,730)
  await browser.go(pathToFileURL(host).href)
  await browser.frame(0)
  report.embedded=true
  return async (width,height)=>{
    await browser.frame(null)
    await browser.size(Math.max(width+40,520),height+40)
    await browser.evaluate('Object.assign(document.querySelector("iframe"),'+JSON.stringify({width,height})+').width')
    await browser.frame(0)
  }
}

if(engine==='chromium')await chromiumRun()
else{
  const profile=await mkdtemp(join(tmpdir(),'phasepaint-type-'))
  try{
    const launch=engine==='firefox'?firefox:webkit
    await launch(profile,async browser=>{
      report.browser=browser.name
      if(engine==='webkit-embed')browser.size=await embed({...browser},profile)
      else await browser.go(address)
      const print=browser.print&&((format)=>format==='A4'
        ?browser.print({width:21,height:29.7},true)
        :browser.print({width:21.59,height:27.94},false))
      await play({...browser,print})
    })
  }finally{await rm(profile,{recursive:true,force:true})}
}
await writeFile(join(out,'field.json'),JSON.stringify(report,null,2)+'\n')
const issues=[]
for(const view of [...report.screens,...report.print,...(report.handout??[])]){
  const {id,width=report.handout?'handout':'print',heading,caption}=view
  const label=id+' '+width
  console.log(label,heading.lines,caption.lines,heading.direction,heading.fonts?.map(f=>f[0]).join('/')??'')
  if(heading.clipped||caption.clipped||view.overflow)issues.push(label+' overflow')
  if(!caption.breaks.every(Boolean))issues.push(label+' collapsed line break')
  for(const text of [heading,caption])
    if(text.direction!==(id==='rasail'?'rtl':'ltr'))issues.push(label+' direction '+text.direction)
}
assert.deepEqual(issues,[])
if(report.pages.length)console.log(report.pages.length,'verified images and captions in A4 and Letter PDFs')
else console.log('Checked the handout on screen. This driver does not print PDFs.')
