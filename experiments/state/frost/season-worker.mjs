// One worker draws one season on its own canvas. Every worker follows the same absolute clock.
import {open} from '../../../sdk/core.mjs'
import {openGrowth, expandSeason} from './grow.mjs'

let renderer, context, first, end, clock, timer, drawn

function draw() {
  clearTimeout(timer)
  if (!renderer || !clock) return
  const {tick, at, rate, running} = clock
  const now = Date.now(), t = tick + BigInt(running ? Math.max(0, Math.floor((now - at) * rate / 1000)) : 0)
  if (t >= first && t < end && t !== drawn) {
    renderer.draw({sample: t})
    drawn = t
    postMessage({tick: t, at: Date.now()})
  }
  if (!running || t >= end) return
  // Before this season opens, sleep to its first tick. Then wake at the next whole tick.
  const next = t < first ? first : t + 1n
  timer = setTimeout(draw, Math.min(2 ** 30, Math.max(rate > 60 ? 16 : 1, Number(next - tick) * 1000 / rate - (Date.now() - at))))
}

onmessage = async ({data}) => {
  try {
    if (data.clock) {
      clock = data.clock
      if (data.clock.redraw) drawn = undefined
      return draw()
    }
    const began = performance.now()
    const growth = await openGrowth(data.file)
    const scene = await open(expandSeason(growth, data.season), {indexed: data.runtime})
    renderer = await scene.createRenderer({canvas: data.canvas, indexedCanvasOnly: true})
    first = data.season * BigInt(growth.period)
    end = first + BigInt(growth.period)
    postMessage({ready: performance.now() - began})
    draw()
  } catch (error) { postMessage({error: error.message}) }
}
