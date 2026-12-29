// Build a static site from the same checked edition as offline playback.
import { createHash } from 'node:crypto'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { bundle } from './bundle.mjs'

const [input, dest] = process.argv.slice(2)
if (!input || !dest)
  throw Error('node studio/current/web.mjs demo.qfp.gz NEW_DIRECTORY')
const { template: html, assets: buffers, format } = await bundle(input)
const [script, source] = html.match(/<script type="module">([\s\S]+)<\/script>/)
const [style, css] = html.match(/<style>([\s\S]+)<\/style>/)
const files = {}
const assets = buffers.map((raw, i) => {
  const digest = createHash('sha256').update(raw).digest('hex')
  const name =
    ['painting', 'life', 'flow'][i] +
    '-' +
    digest.slice(0, 16) +
    (i ? '.wasm' : format === 'LFD1' ? '.lfd' : '.lfb')
  files[name] = raw
  return [name, digest]
})
const load = `await Promise.all(${JSON.stringify(assets)}.map(async ([name,digest])=>{
    const response=await fetch(name)
    if(!response.ok)throw Error('Could not load '+name)
    const value=new Uint8Array(await response.arrayBuffer())
    const hash=new Uint8Array(await crypto.subtle.digest('SHA-256',value))
    if(Array.from(hash,b=>b.toString(16).padStart(2,'0')).join('')!==digest)
      throw Error('Damaged file. Reload the painting.')
    return value
  }))`
files['player.mjs'] =
  '/* global location, navigator, window, document, WebAssembly, URL, Blob, Response, DecompressionStream, performance, requestAnimationFrame, cancelAnimationFrame, setTimeout, matchMedia, fetch, crypto */\n' +
  source
    .replace(/^const bytes=s=>.*$/m, '')
    .replace('(/*BUNDLE*/).map(bytes)', load)
files['player.css'] = css + '\na{color:var(--gold)}\n'
files['index.html'] = html
  .replace(script, '<script type="module" src="./player.mjs"></script>')
  .replace(style, '<link rel="stylesheet" href="./player.css">')
files['license.txt'] = readFileSync(new URL('../../LICENSE', import.meta.url))
mkdirSync(dest)
for (const [name, value] of Object.entries(files))
  writeFileSync(join(dest, name), value, { flag: 'wx' })
