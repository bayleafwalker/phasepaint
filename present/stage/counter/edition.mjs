// Build the same three exports as Present, with the original authored
// clock settings. No renderer, animation loop or queue reader lives here.
import assert from 'node:assert/strict'
import {mkdir,readFile,writeFile} from 'node:fs/promises'
import {join,resolve} from 'node:path'
import {archive} from '../../archive.mjs'
import {publish,hash} from '../build.mjs'
import {standalone,website} from '../publish.mjs'
import {readProject,writeProject} from '../project.mjs'
import {exercise} from '../../../experiments/materials/event/posix/study.mjs'
import * as score from './score.mjs'

const readme=`Which letter went first?
A living diagram made with Phasepaint Present

Open Which-letter.html in a recent browser. The player, the drawing and
the four slides are inside. You can disconnect before opening the file.
On the second slide, hold the upper belt and drag the lower slider.
On the last slide, the orange letters line up at two different pickups.

To change the slides, open Editor.html and select Inside the talk, then
Make a copy. Change a caption, move a slider or save another view. In
Open project, choose Which-letter.phasepaint.json to restore the original.
The editor keeps all the artwork it needs inside the file.

To host the talk, extract Website.zip and serve the six files together.
Use application/wasm for .wasm. Send the .gz bytes as a file without
Content-Encoding. Only the player and one drawing travel to the viewer.

A second exercise uses two different recordings of the same experiment.
Extract Closing-time.zip. Open Closing-time.phasepaint.json in the
Harbour edition of Present. Try Before.queue.json and After.queue.json
in that editor or in the queue kit's Drawing-desk.html. At 10.4 seconds,
compare Waiting with Delayed. The rack can show only Waiting.
https://github.com/bayleafwalker/phasepaint/releases/tag/present-harbour-2027-01-01
https://github.com/bayleafwalker/phasepaint/releases/tag/editions-2027-01-01

How to read the picture
The two belts show queue B in two recorded runs. The lower run gave B8
priority. Each pickup has the same time on screen so you can follow it.
The belts show order. The original logs preserve the elapsed nanoseconds.
The closing-time exercise instead compares the timing of a retry rule.
https://github.com/bayleafwalker/phasepaint/tree/main/experiments/materials/event/posix
https://github.com/bayleafwalker/phasepaint/tree/main/present/stage/counter
`

const bytes=async blob=>Buffer.from(await blob.arrayBuffer())
export async function makeEdition(out){
  await mkdir(out)
  const full=join(out,'author')
  const {files}=await publish(full,score)
  const book=JSON.parse((await readFile(join(full,'index.html'),'utf8')).match(/id="book">(.+?)<\/script>/)[1])
  assert.equal(book.works.length,1)
  assert.equal(book.works[0].id,'counter')
  assert.ok(!Object.keys(files).some(s=>s.endsWith('.queue.json')))
  book.export.examples={}
  for(const a of [book.engine,book.works[0].program,...Object.values(book.export).filter(a=>a.path)]){
    const data=await readFile(join(full,a.path))
    assert.equal(hash(data),a.sha)
    a.data=data.toString('base64')
  }
  const project=writeProject(book)
  assert.equal(readProject(Buffer.from(project),book.slides,book.works).length,4)
  const set={
    'Which-letter.html':await standalone(book),
    'Editor.html':await standalone(book,undefined,undefined,book.slides),
    'Which-letter.phasepaint.json':project,
    'Website.zip':await bytes(await website(book)),
    'Closing-time.zip':await bytes(await archive(exercise())),
    'README.txt':readme,
    'License.txt':await readFile(join(full,'license.txt'))
  }
  const kit=await bytes(await archive(set))
  for(const [name,data] of Object.entries({...set,'Which-letter.zip':kit})){
    await writeFile(join(out,name),data)
    console.log(hash(data),Buffer.byteLength(data),name)
  }
}
if(import.meta.main){
  if(!process.argv[2])throw Error('Supply a new output directory')
  await makeEdition(resolve(process.argv[2]))
}
