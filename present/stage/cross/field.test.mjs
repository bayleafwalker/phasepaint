import {test} from 'node:test'
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {readFileSync} from 'node:fs'
import {embeddedFonts,pictures} from './field-views.mjs'

const read=path=>readFileSync(new URL(path,import.meta.url))
const proof=name=>JSON.parse(read('../proof/harbour-'+name+'.json'))
const sha=bytes=>createHash('sha256').update(bytes).digest('hex')

test('a PDF needs embedded fonts, even when several object IDs share a face',()=>{
  const header='name type encoding emb sub uni object ID\n----------\n'
  const face='ABCDEF+Body CID TrueType Identity-H yes yes yes 14 0\n'
  assert.deepEqual(embeddedFonts(header+face+face.replace('ABCDEF','GHIJKL')),['Body'])
  assert.throws(()=>embeddedFonts(header),/Missing embedded/)
  assert.throws(()=>embeddedFonts(header+face+face.replace('yes','no')),/Missing embedded/)
})

test('the independent print reference distinguishes all four pickup orders',()=>{
  const views=pictures('counter')
  assert.equal(views.length,4)
  const window=(view,y)=>view.subarray((y*272+29)*3,(y*272+29)*3+3).toString('hex')
  const dark='1c2946',cream='fff2ca',orange='ff754a'
  assert.deepEqual(views.map(view=>[window(view,42),window(view,106)]),
    [[dark,dark],[cream,orange],[orange,cream],[orange,orange]])
  assert.throws(()=>pictures('unknown'),/Unknown/)
})

test('the published harbour handouts carry the original four drawings, directions and breaks',()=>{
  const project=read('Harbour.phasepaint.json')
  const ids=JSON.parse(project).slides.map(s=>s.id)
  checkViews(proof,ids,sha(project),'harbour')
})

test('the printed first and last pickups agree across both paper sizes and browser engines',()=>{
  const belts=name=>JSON.parse(read('../proof/belts-'+name+'.json'))
  assert.equal(belts('field').editor,'cb62c0b381d0805e77442cd044f61ed24431be975a5098509bbea6c276147d3a')
  checkViews(belts,['watch','first','last','evidence'],
    'd15c265f4e8805791374e087c933ff3bf97a85dba42daf48ccf7ff48c6a08d24','counter')
})

function checkViews(load,ids,project,work){
  const expected=pictures(work).map(sha)
  const first=load('field')
  for(const name of ['field','firefox','webkit','embed']){
    const r=load(name)
    assert.equal(r.editor,first.editor)
    assert.equal(r.project,project)
    assert.deepEqual(r.screens.map(s=>s.id),[...ids,...ids,...ids])
    assert.deepEqual([...new Set(r.screens.map(s=>s.width))],[name==='webkit'?480:320,960,1440])
    assert.equal(!!r.embedded,name==='embed')
    const handout=r.handout??r.print
    assert.deepEqual(handout.map(s=>s.id),ids)
    for(const s of [...r.screens,...handout]){
      assert.ok(!s.overflow)
      for(const item of [s.heading,s.caption]){
        assert.ok(!item.clipped&&item.lines>=1)
        assert.equal(item.direction,s.id==='rasail'?'rtl':'ltr')
      }
      assert.deepEqual(s.caption.breaks,['laituri','departures'].includes(s.id)?[true]:[])
    }
    if(r.handout)assert.deepEqual(handout.map(s=>s.art),expected)
    if(name==='webkit'||name==='embed'){
      assert.deepEqual(r.pages,[])
      continue
    }
    for(const format of ['A4','Letter']){
      const pages=r.pages.filter(p=>p.format===format)
      assert.deepEqual(pages.map(p=>p.id),ids)
      assert.deepEqual(pages.map(p=>p.art),expected)
      for(const page of pages.slice(work==='counter'?0:2))assert.deepEqual(page.ppi,pages[2].ppi)
      assert.ok(r.fonts[format].length)
    }
  }
}

test('the deployed, local and browser reports refer to the same public harbour publication',()=>{
  const {hashes,matches,insertions}=proof('kotona')
  assert.equal(matches.length+insertions.length,27)
  for(const name of ['loopback','hosted','browsers'])assert.equal(proof(name).entry,hashes.index)
  const rejected=JSON.parse(read('../device/rejected-headless-91b5915.json'))
  assert.deepEqual(rejected.sha256,hashes)
  assert.equal(rejected.complete,false)
  assert.equal(rejected.display,false)
  assert.equal(rejected.windows.filter(w=>w.mode==='post').length,7)
  assert.equal(rejected.rejected.reason,'Stalled playback')
  assert.ok(rejected.rejected.row.writeMaxMs>2000)
})
