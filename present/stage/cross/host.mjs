// Compare the saved output of Kotona's browser test on a second machine.
// A receipt is an observation, never evidence of the machine's identity.
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {mkdir,readFile,writeFile} from 'node:fs/promises'
import {join} from 'node:path'
import {pictures} from './field-views.mjs'
import {paper} from './paper.mjs'

const sha=bytes=>createHash('sha256').update(bytes).digest('hex')

export function checkHost(data,project,index,labels,reference){
  assert.equal(data.project,sha(project),'Different editable project')
  assert.equal(data.index,sha(index),'Different edition')
  assert.deepEqual(data.descriptions,labels,'Different picture descriptions')
  assert.equal(new Set(labels).size,4)
  assert.deepEqual(data.art,reference.map(sha),'Unexpected handout canvases')
  const {slides}=JSON.parse(project)
  const ids=slides.map(s=>s.id)
  assert.deepEqual(ids,['laituri','akari','rasail','departures'])
  assert.deepEqual(data.screens.map(s=>[s.width,s.id]),[320,960,1440].flatMap(w=>ids.map(id=>[w,id])))
  assert.deepEqual(data.print.map(s=>s.id),ids)
  for(const view of [...data.screens,...data.print]){
    const slide=slides.find(s=>s.id===view.id)
    for(const [text,expected] of [[view.heading,slide.title],[view.caption,slide.body]]){
      assert.equal(text.text,expected)
      assert.equal(text.direction,view.id==='rasail'?'rtl':'ltr')
      assert.equal(text.clipped,false)
      assert.deepEqual(text.breaks,Array(expected.split('\n').length-1).fill(true))
      assert.ok(Number.isInteger(text.lines)&&text.lines>text.breaks.length)
      assert.ok(text.fonts.length&&text.fonts.every(([name,n])=>name&&Number.isInteger(n)&&n>0))
    }
  }
  return slides
}

if(import.meta.main){
  const [folder,edition,field,out]=process.argv.slice(2)
  assert.ok(out,'Use the browser output directory, exported website, field.json and a fresh output directory')
  const data=JSON.parse(await readFile(join(folder,'harbour.json')))
  const project=await readFile(new URL('Harbour.phasepaint.json',import.meta.url))
  const labels=JSON.parse(await readFile(field)).descriptions
  const reference=pictures()
  const slides=checkHost(data,project,await readFile(join(edition,'index.html')),labels,reference)
  const report={...data,pages:[],fonts:{}}
  const print=async format=>{
    const pdf=await readFile(join(folder,'harbour-'+format+'.pdf'))
    assert.equal(sha(pdf),data.pdf[format],format+' print job')
    return pdf
  }
  await mkdir(out)
  await paper({slides,counter:false,labels,reference,report,print,out})
  await writeFile(join(out,'host.json'),JSON.stringify(report,null,2)+'\n')
  console.log(data.browser,data.platform,report.pages.length+' images and descriptions',report.fonts)
}
