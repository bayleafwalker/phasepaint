// node preview.mjs  writes preview.png: the same pose on the mono and Spectra 6 profiles.
import {writeFileSync} from 'node:fs'
import {crc32, deflateSync} from 'node:zlib'
import {open} from './plan.mjs'
import {panels} from './panels.mjs'

const path = new URL('../living/ferry/last-ferry.qfp.gz', import.meta.url)
const g = Date.UTC(2027,0,2,12)/1000, gap = 16, W = 800
const plans = await Promise.all([panels.mono, panels.spectra6].map(p => open(path, p)))
const H = 2*480+gap
const raw = Buffer.alloc(H*(1+W*3), 0)
plans.forEach((plan, n) => {
  const image = plan.render(g), colours = plan.panel.inks.map(h => Buffer.from(h,'hex'))
  image.forEach((v,i) => colours[v].copy(raw, (n*(480+gap)+Math.floor(i/W))*(1+W*3)+1+(i%W)*3))
})
const chunk = (type, body) => {
  const head = Buffer.alloc(4), tail = Buffer.alloc(4), data = Buffer.concat([Buffer.from(type), body])
  head.writeUInt32BE(body.length); tail.writeUInt32BE(crc32(data))
  return Buffer.concat([head, data, tail])
}
const ihdr = Buffer.from([0,0,0,0, 0,0,0,0, 8,2,0,0,0])
ihdr.writeUInt32BE(W, 0); ihdr.writeUInt32BE(H, 4)
writeFileSync(new URL('preview.png', import.meta.url), Buffer.concat([
  Buffer.from([137,80,78,71,13,10,26,10]), chunk('IHDR',ihdr), chunk('IDAT',deflateSync(raw,{level:9})), chunk('IEND',Buffer.alloc(0))]))
