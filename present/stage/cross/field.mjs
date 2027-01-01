// Rehearse a small, editable project against an extracted offline editor.
// This is an author's check. Nothing here is loaded by a reader.
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {createHash} from 'node:crypto'
import {mkdir,readFile,writeFile} from 'node:fs/promises'
import {join,resolve} from 'node:path'
import {fileURLToPath,pathToFileURL} from 'node:url'
import {chromium} from 'playwright'
import sharp from 'sharp'

const [editor,out]=process.argv.slice(2)
assert.ok(editor&&out,'Supply Editor.html and a new directory for the evidence')
const path=fileURLToPath(new URL('Harbour.phasepaint.json',import.meta.url))
const project=await readFile(path)
const {slides}=JSON.parse(project)
const digest=data=>createHash('sha256').update(data).digest('hex')
const report={project:digest(project),editor:digest(await readFile(editor)),platform:process.platform,
  screens:[],print:[],pages:[]}
const normalized=text=>text.normalize('NFKC').replace(/[\s\p{Bidi_Control}]/gu,'')
await mkdir(out)
const browser=await chromium.launch({executablePath:process.env.CHROME||process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH})
try{
  report.browser=browser.version()
  const ctx=await browser.newContext({offline:true,reducedMotion:'reduce'})
  const page=await ctx.newPage()
  const network=[],errors=[]
  page.on('request',req=>{if(/^https?:/.test(req.url()))network.push(req.url())})
  page.on('pageerror',err=>errors.push(err.message))
  await page.goto(pathToFileURL(resolve(editor)).href)
  await page.waitForSelector('main canvas')
  await page.locator('#inside').click()
  await page.getByRole('button',{name:'Open project'}).click()
  await page.getByLabel('Open a saved project').setInputFiles({
    name:'Harbour.phasepaint.json',mimeType:'application/json',buffer:project
  })
  await page.getByRole('button',{name:'Open '+slides.length+' slides'}).click()
  const client=await ctx.newCDPSession(page)
  await client.send('DOM.enable')
  await client.send('CSS.enable')
  async function measure(selector,expected){
    const target=page.locator(selector)
    assert.equal(await target.textContent(),expected)
    const result=await target.evaluate(async el=>{
      await document.fonts.ready
      const range=document.createRange()
      range.selectNodeContents(el)
      const boxes=Array.from(range.getClientRects()).filter(rect=>rect.width>0)
      const style=getComputedStyle(el)
      const lineHeight=parseFloat(style.lineHeight)
      const {height}=el.getBoundingClientRect()
      function top(index){
        range.setStart(el.firstChild,index)
        range.setEnd(el.firstChild,index+1)
        return range.getBoundingClientRect().top
      }
      const breaks=Array.from(el.textContent.matchAll(/\n/g),m=>
        top(m.index+1)-top(m.index-1)>lineHeight/2)
      // Some fonts overhang a short line box. Measure actual clipping, not
      // scrollHeight alone on a heading with visible overflow.
      const column=el.closest('.story, article').getBoundingClientRect()
      return {lines:Math.round(height/lineHeight),
        clipped:boxes.some(b=>b.left<column.left-1||b.right>column.right+1)||
          (style.overflowY!=='visible'&&el.scrollHeight>el.clientHeight+1),
        direction:style.direction,breaks}
    })
    const {root}=await client.send('DOM.getDocument')
    const {nodeId}=await client.send('DOM.querySelector',{nodeId:root.nodeId,selector})
    const {fonts}=await client.send('CSS.getPlatformFontsForNode',{nodeId})
    assert.ok(fonts.length>0&&fonts.every(f=>f.glyphCount>0&&!f.isCustomFont),selector+' missing system font')
    result.fonts=fonts.map(f=>[f.familyName,f.glyphCount])
    return result
  }
  for(const [width,height] of [[320,690],[960,580],[1440,900]]){
    await page.setViewportSize({width,height})
    for(const [i,slide] of slides.entries()){
      await page.waitForFunction(title=>document.querySelector('#heading').textContent===title,slide.title)
      await page.waitForSelector('main[aria-busy=false]')
      const heading=await measure('#heading',slide.title)
      const caption=await measure('#body',slide.body)
      const overflow=await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth)
      if(i>=2)assert.match(await page.locator('.reading').textContent(),i===2?/57 waiting/:/49 waiting/)
      const evidence={width,id:slide.id,heading,caption,overflow}
      report.screens.push(evidence)
      await page.screenshot({path:join(out,slide.id+'-'+width+'.png'),fullPage:true})
      await page.locator('#next').click()
    }
  }
  await page.waitForSelector('#count:has-text("1 / 4")')
  await page.locator('#inside').click()
  await page.getByRole('button',{name:'Handout'}).click()
  await page.waitForSelector('#handout article:nth-of-type(4)')
  const painted=await page.locator('#handout canvas').evaluateAll(nodes=>nodes.map(c=>c.toDataURL().split(',')[1]))
  assert.equal(painted.length,slides.length)
  await page.emulateMedia({media:'print'})
  for(const [i,slide] of slides.entries()){
    const root='#handout article:nth-of-type('+(i+1)+') '
    report.print.push({id:slide.id,heading:await measure(root+'h2',slide.title),caption:await measure(root+'p',slide.body)})
  }
  const rgb=src=>sharp(src).removeAlpha().raw().toBuffer()
  for(const format of ['A4','Letter']){
    const pdf=join(out,format+'.pdf'),prefix=join(out,format+'-art')
    await page.pdf({path:pdf,format,landscape:true,printBackground:format==='A4'})
    const text=execFileSync('pdftotext',['-layout',pdf,'-'],{encoding:'utf8'})
    await writeFile(join(out,format+'.txt'),text)
    const pages=text.split('\f').filter(p=>p.trim())
    assert.equal(pages.length,slides.length,'One sheet per slide')
    const pictures=execFileSync('pdfimages',['-list',pdf],{encoding:'utf8'}).split('\n')
      .map(row=>row.trim().split(/\s+/)).filter(row=>row[2]==='image')
    assert.deepEqual(pictures.map(row=>Number(row[0])),[1,2,3,4])
    const resolution=pictures.map(row=>row.slice(12,14).map(Number))
    assert.ok(resolution.every(pair=>pair.length===2&&pair.every(ppi=>ppi>0)))
    assert.deepEqual(resolution[2],resolution[3],format+' printed the two racks at different scales')
    execFileSync('pdfimages',['-png',pdf,prefix])
    const fonts=execFileSync('pdffonts',[pdf],{encoding:'utf8'})
    await writeFile(join(out,format+'-fonts.txt'),fonts)
    for(const [i,slide] of slides.entries()){
      for(const field of ['title','body'])
        assert.ok(normalized(pages[i]).includes(normalized(slide[field])),format+' missing '+slide.id+' '+field)
      const source=await rgb(Buffer.from(painted[i],'base64'))
      const print=await rgb(prefix+'-'+String(i).padStart(3,'0')+'.png')
      assert.ok(source.equals(print),format+' changed printed painting '+slide.id)
      report.pages.push({format,id:slide.id,art:digest(print),ppi:resolution[i]})
    }
  }
  assert.deepEqual(network,[])
  assert.deepEqual(errors,[])
  await writeFile(join(out,'field.json'),JSON.stringify(report,null,2)+'\n')
  const issues=[]
  for(const view of [...report.screens,...report.print]){
    const {id,width='print',heading,caption}=view
    const label=id+' '+width
    console.log(label,heading.lines,caption.lines,heading.direction,heading.fonts.map(f=>f[0]).join('/'))
    if(heading.clipped||caption.clipped||view.overflow)issues.push(label+' overflow')
    if(!caption.breaks.every(Boolean))issues.push(label+' collapsed line break')
    for(const text of [heading,caption])
      if(text.direction!==(id==='rasail'?'rtl':'ltr'))issues.push(label+' direction '+text.direction)
  }
  assert.deepEqual(issues,[])
  console.log(report.pages.length,'verified images and captions in A4 and Letter PDFs')
}finally{await browser.close()}
