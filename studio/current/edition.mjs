import { writeFileSync } from 'node:fs'
import { bundle } from './bundle.mjs'
const [input, output] = process.argv.slice(2)
if (!input || !output)
  throw Error('node studio/current/edition.mjs demo.qfp.gz current.html')
const { template, assets, width, height } = await bundle(input)
const html = template.replace('/*BUNDLE*/', () =>
  JSON.stringify(assets.map((b) => b.toString('base64'))),
)
writeFileSync(output, html, { flag: 'wx' })
console.log(
  width,
  height,
  assets[0].length,
  'pack bytes',
  Buffer.byteLength(html),
  'complete bytes',
)
