// Release files come from a fresh export of the public editor. This module
// runs only during packaging. The reader and website use the regular publisher.
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {archive} from '../archive.mjs'
import {readAsset} from './media.mjs'
import {clipRecording,readProject,writeProject} from './project.mjs'
import {standalone,website} from './publish.mjs'

const instructions=`Phasepaint Present
The last crossing

Extract the ZIP before opening the files. Use a recent browser with
WebAssembly and gzip decompression. No installation or account is needed.

Play
Open The-last-crossing.html. Hold the ferry and move to the next slide.
Pause all motion. Turn off the cabin lights and look below the hull.
Use the arrow keys or the slide list to move through all seven views.

Edit
Open Editor.html. In the slide list choose Inside the talk, then Open
project. Pick Compare-attempts.phasepaint.json and confirm Open 8 slides.
Compare slides four and five. Both scenes show ten seconds of simulated
time. Only the retry policy changed. What can an empty rack tell you?

Choose Edit this slide to change the question. Save project keeps the
editable choices. Original.phasepaint.json restores the seven views.
Keep Editor.html with those projects. The projects refer to its paintings.

Print
Open Harbour.phasepaint.json. On the first two slides, look for the
reflection of the cabin. On the last two, count the letters. Choose
Inside the talk, then Handout. Try a landscape PDF with four sheets.
Check the Finnish accents, Japanese glyphs and Arabic reading order.
The captions use fonts on your device.

Publish
The website download from the editor includes a player and its paintings.
For a ready-made copy of the original talk, extract Website.zip onto a
static web host and link to index.html. Serve the .wasm file as
application/wasm. Keep .gz files compressed without Content-Encoding.
For a single file you can open directly, choose Offline HTML instead.

https://kotona.app/projects/phasepaint/
https://github.com/bayleafwalker/phasepaint/tree/main/present/stage
`

export async function makeKit(editor,source,files){
  const book=JSON.parse(editor.toString().match(/id="book">(.+?)<\/script>/)[1])
  assert.ok(!book.changed&&book.initial.id==='ferry','Export a fresh editor on the first slide')
  assert.deepEqual(book.slides,source.slides)
  assert.deepEqual(book.templates,source.slides)
  const {style,script,license,examples}=book.export
  for(const asset of [style,script,license,book.engine,...book.works.map(w=>w.program),...Object.values(examples)]){
    assert.ok(asset.data&&files[asset.path]?.sha256===asset.sha,'Missing or mismatched editor asset')
    await readAsset(asset)
  }
  const original=writeProject(book)
  const slides=book.slides.slice(),post=slides.findIndex(s=>s.id==='post')
  assert.equal(post,3)
  const track=book.works.find(w=>w.id==='station').tracks[0]
  const waiting=clipRecording(await readAsset(examples.once),track)
  assert.deepEqual([track.values[100],waiting[100]],[57,0])
  slides.splice(post+1,0,{...slides[post],id:'one-attempt',view:'post',vector:[[100,false]],waiting,
    title:'Did every letter arrive?',
    body:'This time each letter gets one attempt. The rack is empty at ten seconds. Go back one slide to compare. What else would you need to count before calling this a success?'})
  const comparison=writeProject({...book,slides})
  const harbour=await readFile(new URL('cross/Harbour.phasepaint.json',import.meta.url),'utf8')
  for(const [text,n] of [[original,7],[comparison,8],[harbour,4]])
    assert.equal(readProject(Buffer.from(text),source.slides,source.works).length,n)
  const zip=await archive({
    'README.txt':instructions,
    'The-last-crossing.html':await standalone(book),
    'Editor.html':editor,
    'Original.phasepaint.json':original,
    'Compare-attempts.phasepaint.json':comparison,
    'Harbour.phasepaint.json':harbour,
    'Website.zip':new Uint8Array(await (await website(book)).arrayBuffer()),
    'License.txt':await readAsset(license)
  })
  return Buffer.from(await zip.arrayBuffer())
}
