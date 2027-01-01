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

test('the published harbour handouts carry the original four drawings, directions and breaks',()=>{
  const project=read('Harbour.phasepaint.json')
  const ids=JSON.parse(project).slides.map(s=>s.id)
  const expected=pictures().map(sha)
  const first=proof('field')
  for(const name of ['field','firefox','webkit','embed']){
    const r=proof(name)
    assert.equal(r.editor,first.editor)
    assert.equal(r.project,sha(project))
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
      assert.deepEqual(pages[2].ppi,pages[3].ppi)
      assert.ok(r.fonts[format].length)
    }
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
