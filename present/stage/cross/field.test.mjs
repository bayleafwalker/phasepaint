import {test} from 'node:test'
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {readFileSync} from 'node:fs'
import {embeddedFonts,pictures,taggedFigures} from './field-views.mjs'
import {checkHost} from './host.mjs'

const read=path=>readFileSync(new URL(path,import.meta.url))
const proof=name=>JSON.parse(read('../proof/harbour-'+name+'.json'))
const sha=bytes=>createHash('sha256').update(bytes).digest('hex')

test('only tagged pictures can supply the alternative text for a PDF',()=>{
  assert.deepEqual(taggedFigures('  P ["Caption"]\n    Figure ["Upper"]\n  Figure ["Lower"]'),['Upper','Lower'])
  assert.throws(()=>taggedFigures('Figure\n   P ["Caption"]'),/Missing picture/)
  assert.throws(()=>taggedFigures('Figure ["  "]'),/Missing picture/)
})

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

const readings=(study,name)=>JSON.parse(read('../proof/readings/'+study+'-'+name+'.json'))

test('both revised editors carry the same four frame descriptions into each print job',()=>{
  const books=[
    ['harbour','26a1e1f9e244b15db74d94718c2a2df2096876316f30d9dedf1cdcc6d387b375',
      JSON.parse(read('Harbour.phasepaint.json')).slides.map(s=>s.id),sha(read('Harbour.phasepaint.json'))],
    ['counter','d5a2824d4bc187082b760f15d298afaa22aaaab2a649a169998bd92118f9f039',
      ['watch','first','last','evidence'],'d15c265f4e8805791374e087c933ff3bf97a85dba42daf48ccf7ff48c6a08d24']
  ]
  for(const [study,editor,ids,project] of books){
    const load=name=>readings(study,name)
    const first=load('field')
    assert.equal(first.editor,editor)
    checkViews(load,ids,project,study)
    assert.equal(new Set(first.descriptions).size,4)
    if(study==='counter'){
      const {descriptions,frames,body}=JSON.parse(read('../counter/readings.json'))
      assert.equal(body,36170)
      assert.deepEqual(frames,JSON.parse(read('../counter/loopback.json')).frames)
      for(const where of ['site','offline'])assert.deepEqual(ids.map(id=>descriptions[where+'-'+id]),first.descriptions)
    }
    for(const name of ['field','firefox','webkit','embed']){
      const sample=load(name)
      assert.deepEqual(sample.descriptions,first.descriptions)
      for(const page of sample.pages)assert.equal(page.description,first.descriptions[ids.indexOf(page.id)])
    }
  }
})

test('a different host must supply its own layout, matching text and the full comparison',()=>{
  const project=read('Harbour.phasepaint.json'),index=Buffer.from('test host')
  const {slides}=JSON.parse(project)
  const data=readings('harbour','field')
  const reference=pictures()
  data.index=sha(index)
  data.art=reference.map(sha)
  for(const s of [...data.screens,...data.print]){
    const slide=slides.find(v=>v.id===s.id)
    s.heading.text=slide.title
    s.caption.text=slide.body
  }
  const check=sample=>checkHost(sample,project,index,data.descriptions,reference)
  assert.deepEqual(check(data),slides)
  for(const damage of [
    r=>r.index='',r=>r.project='',r=>r.art.reverse(),r=>r.screens.pop(),
    r=>r.print[2].caption.direction='ltr',r=>r.print[2].heading.fonts=[],
    r=>r.screens[0].caption.breaks=[],r=>r.screens[3].caption.clipped=true,
    r=>r.descriptions[2]=r.descriptions[3],r=>r.print[1].heading.text='missing'
  ]){
    const bad=structuredClone(data)
    damage(bad)
    assert.throws(()=>check(bad),assert.AssertionError)
  }
})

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
