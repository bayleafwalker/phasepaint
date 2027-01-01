// Use the same evidence for an editor on this host and PDFs captured
// by another browser. Only the caller selects files and the output folder.
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {createHash} from 'node:crypto'
import {writeFile} from 'node:fs/promises'
import {join} from 'node:path'
import sharp from 'sharp'
import {embeddedFonts,taggedFigures} from './field-views.mjs'

const digest=data=>createHash('sha256').update(data).digest('hex')
const rgb=src=>sharp(src).removeAlpha().raw().toBuffer()
const normalized=text=>text.normalize('NFKC').replace(/[\s\p{Bidi_Control}]/gu,'')

export async function paper({slides,counter,labels,reference,report,print,out}){
  for(const format of ['A4','Letter']){
    const pdf=join(out,format+'.pdf'),prefix=join(out,format+'-art')
    await writeFile(pdf,await print(format))
    const structure=execFileSync('pdfinfo',['-struct-text',pdf],{encoding:'utf8'})
    const descriptions=taggedFigures(structure)
    assert.deepEqual(descriptions,labels,format+' changed the picture descriptions')
    await writeFile(join(out,format+'-structure.txt'),structure)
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
      report.pages.push({format,id:slide.id,art:digest(image),ppi:resolution[i],description:descriptions[i]})
    }
  }
}
