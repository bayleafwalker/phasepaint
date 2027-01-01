import {readFileSync} from 'node:fs'
import {gunzipSync} from 'node:zlib'
import {analyse} from './flash.mjs'

const paths = process.argv.slice(2)
for (const path of paths) {
  const t0 = performance.now()
  let bytes = readFileSync(path)
  if (bytes.length >= 2 && bytes[0] === 0x1f && bytes[1] === 0x8b)
    bytes = gunzipSync(bytes)
  const r = analyse(bytes, {perPixel: true})
  const failingAtAnyTime = r.perPixel.exact.reduce(
    (n, k) => n + (k > 6 ? 1 : 0), 0)
  const {perPixel: _, ...numbers} = r
  console.log(JSON.stringify({
    file: path,
    ...numbers,
    failingAtAnyTime,
    ms: Math.round((performance.now() - t0) * 1000) / 1000
  }))
}
