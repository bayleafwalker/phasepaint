# Phasepaint SDK · embed a work

A writer can put a living diagram in an article. A game can ask which
events are active without drawing a picture. These are two ways to use
the same [scene engine](ARCHITECTURE.md).

The public SDK examples use the repository's existing interfaces. There
is no package to install in the reader's browser. Keep the matching
edition together. The examples below use its LFB1 programs. For a QFP
palette export use [Phasepaint Player](web/).

## On a website

[Build the example edition](present/stage/#build-and-serve). Place these
two files beside its `edition.json` and serve the directory. Use the
full build here. A reader exported from the slide editor omits the
figure worker. All URLs are relative, including the fallback link.

**office.html**

```html
<!doctype html>
<html lang="en">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>How many letters are waiting?</title>
<main>
  <canvas hidden role="img" aria-label="Letters in a sorting rack"></canvas>
  <p>
    <a id="visit" href="./#post">Open the sorting office</a>
    <output id="count"></output>
    <button hidden id="step">Advance 0.1 seconds</button>
  </p>
</main>
<script type="module" src="office.js"></script>
</html>
```

**office.js**

```js
const root = new URL('./', import.meta.url)
const sheet = await fetch(new URL('edition.json', root)).then(r => r.json())
const work = sheet.works.find(w => w.id === 'station')
const canvas = document.querySelector('canvas')
const ctx = canvas.getContext('2d')
const step = document.querySelector('#step')
const count = document.querySelector('#count')
const worker = new Worker(new URL(sheet.entry.figure, root), {type: 'module'})
canvas.width = work.width
canvas.height = work.height
function stop() {
  worker.terminate()
  step.hidden = canvas.hidden = true
  count.value = 'Use the link to open the full view.'
}
worker.onerror = stop
worker.onmessage = ({data}) => {
  if (data.error || !ctx) return stop()
  const {rgba, sample, view, alt} = data
  ctx.putImageData(new ImageData(rgba, work.width, work.height), 0, 0)
  canvas.setAttribute('aria-label', alt)
  const rack = work.tracks[0]
  count.value = (sample / rack.rate).toFixed(1) + ' s · ' + rack.values[sample] + ' waiting'
  document.querySelector('#visit').href = './#post/p' + view
  const next = sample === 100 ? 101 : 100
  step.textContent = next === 101 ? 'Advance 0.1 seconds' : 'Go back'
  step.onclick = () => {
    step.disabled = true
    worker.postMessage({at: 0, position: next, play: false})
  }
  canvas.hidden = step.hidden = step.disabled = false
}
worker.postMessage({at: 0, book: {engine: sheet.engine, works: [work]}})
```

The example holds the other clocks at zero so you can compare two
observations. Advancing one sample changes 57 waiting letters to 49.
The worker returns a picture description with those same letters. Use
`alt` for the whole picture and `detail` for a reading or event on the
first clock when it has one. Keep animated descriptions outside live
regions so a change of pose need not interrupt the reader.
The link opens the slide at that exact view. A script or network failure
leaves the link available.

For continuous motion, pass elapsed visible milliseconds as `at`.
When `delay` is finite, request the next picture after that interval.
Keep at most one draw outstanding. Suspend time while the page is hidden,
honour reduced motion and terminate the worker when the figure goes away.
[Kotona's live example](https://kotona.app/notes/what-keeps-moving-when-the-slide-changes/#sorting-office)
and [its source](https://github.com/bayleafwalker/kotona.app/blob/main/src/components/PhasepaintFigure.astro)
show how to do that. Serve Wasm as `application/wasm` and keep packed
programs intact. Use a same-origin worker and trusted edition metadata.

## In an application

Run this module from the root of the repository with Node 24, for example
by saving it as `letter.mjs` there and running `node letter.mjs`. These
are the original [Night Shift](present/stage/letter/) program and engine.

```js
import {readFile} from 'node:fs/promises'
import {gunzipSync} from 'node:zlib'
import {openProgram} from './experiments/living/lifeblood/program.mjs'

const engine = await readFile('experiments/living/lifeblood/life.wasm')
const pack = await readFile('present/stage/letter/letter-357.qfp.gz')
const scene = await openProgram(engine, gunzipSync(pack))
const turns = [[31, 32], [20, 32]]
const {events} = scene.evaluate(turns)
const rgba = scene.drawPhases(turns).slice()
console.log(events, scene.width, scene.height, rgba.length)
```

The upper letter has arrived. The lower one is still at the fork.
Expect the single event `ack`, a 160 × 80 picture and 51,200 RGBA
bytes. Swap the turns and only `dead` is active. The order of calls
does not determine the answer. Save a copy of the pixels if you need to
keep them across another draw.

For a diagram that drives your own view, [open a timing reader](experiments/living/lifeblood/#read-poses-without-drawing)
with `openTimeline` in place of `openProgram`. Call `evaluate(turns)`
to get both `poses` and `events` and omit the draw call. It uses the same
engine and pack and skips the pixel buffers.

Use `phasesAt(sample)` to start from the compiled schedules, or supply
a sample per clock. Record the values you actually supplied when saving
a performance. [The player API](experiments/living/lifeblood/) documents
supported inputs. For a game, try [the Godot example](experiments/applications/game/).
For an application with a wall clock, try [the two hosts](experiments/applications/hosts/).

## Check the examples

Run [the browser check](present/stage/check.mjs) from the repository root.
It extracts these snippets, serves the figure with a restrictive content
policy, compares the pixels with the engine, follows the link and verifies
the fallback. It also runs the application example. No example imports
the slide editor into a reader's article.
