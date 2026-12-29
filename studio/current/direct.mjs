import { createHash } from 'node:crypto'
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { bundle } from './bundle.mjs'
import { waterDirection } from './direction.mjs'

const [directory, output] = process.argv.slice(2)
if (!directory || !output)
  throw Error('node studio/current/direct.mjs FALLS_DIRECTORY NEW.html')
const report = JSON.parse(readFileSync(join(directory, 'report.json'), 'utf8'))
const { template, assets, program } = await bundle(
  join(directory, 'demo.qfp.gz'),
  null,
  true,
)
const identity = createHash('sha256').update(assets[0]).digest('hex')
if (identity !== report.packSHA256)
  throw Error('The pack does not match the compiler report')
const { tracks } = waterDirection(program, report, identity)
const bindings = {
  anchors: { regions: tracks.map(({ name }) => ({ name })) },
  passages: tracks.map(({ parts }) => ({
    spans: parts.map(({ start, end }) => [start, end]),
  })),
}
const file = (name) => readFileSync(new URL(name, import.meta.url), 'utf8')
const result = template
  .replace('/*BUNDLE*/', () =>
    JSON.stringify(assets.map((b) => b.toString('base64'))),
  )
  .replace('<!--DIRECT-->', () => file('direct.html'))
  .replace(
    '/*DIRECT*/',
    () =>
      file('direction.mjs').replace('export function', 'function') +
      '\n' +
      file('camera.mjs').replace('export function', 'function') +
      '\n' +
      file('direct-ui.mjs') +
      '\n' +
      file('camera-ui.mjs'),
  )
  .replace('__PASSAGES__', () =>
    JSON.stringify(bindings).replaceAll('<', '\\u003c'),
  )
writeFileSync(output, result, { flag: 'wx' })
