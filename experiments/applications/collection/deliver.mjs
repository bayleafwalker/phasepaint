import {spawnSync} from 'node:child_process'
import {createHash} from 'node:crypto'
import {closeSync, existsSync, lstatSync, mkdirSync, mkdtempSync, openSync, readFileSync,
  readdirSync, renameSync, rmSync, writeFileSync} from 'node:fs'
import {join, resolve} from 'node:path'
import {tmpdir} from 'node:os'
import {gunzipSync} from 'node:zlib'
import {readCollection} from '../../living/collection.mjs'
import {validate} from '../../living/validate.mjs'
import {driversFor, sample, activeEvents} from '../../living/drivers.mjs'
import {openProgram} from '../../living/lifeblood/program.mjs'

const MiB = 1024 ** 2
const local = name => readFileSync(new URL(name, import.meta.url))
const sha = bytes => createHash('sha256').update(bytes).digest('hex')
const json = obj => JSON.stringify(obj, null, 2) + '\n'
const asset = (path, bytes) => ({path, bytes:Buffer.byteLength(bytes), sha256:sha(bytes)})
const player = process.env.PLAYER || 'phasepaint'
const wasm = local('../../living/lifeblood/life.wasm')
const reader = local('../../living/lifeblood/program.mjs')
const notices = local('../../../LICENSE') + '\n' + local('../../../BLOOD-LICENSE.txt')

function bounded(path, limit = MiB) {
  const stat = lstatSync(path)
  if (!stat.isFile() || !stat.size || stat.size > limit)
    throw Error(`${path} must be a regular file of 1–${limit} bytes`)
  return readFileSync(path)
}

function run(args, folder, input) {
  const fd = input ? openSync(input, 'r') : null
  try {
    const result = spawnSync(player, args, {
      env:{...process.env, PP_PACK_DIR:folder, PP_EVENT_LOG:''},
      stdio:[fd ?? 'ignore', 'pipe', 'pipe'], timeout:60000, maxBuffer:33*MiB
    })
    if (result.error) throw result.error
    if (result.status !== 0) throw Error(`${args.join(' ')} failed (${result.signal ?? result.status}) ${result.stderr}`)
    return result.stdout
  } finally {
    if (fd !== null) closeSync(fd)
  }
}

async function compile(folder, hz, scene, drivers, original, selector) {
  const {id, width, height, layers, events} = scene
  const pretty = json({scene,drivers})
  const source = Buffer.byteLength(pretty) <= MiB ? pretty : JSON.stringify({scene,drivers})
  if (Buffer.byteLength(source) > MiB) throw Error('Scene with bindings exceeds 1 MiB')
  const src = asset('source/' + id + '.json', source)
  writeFileSync(join(folder, src.path), source)
  // Compile the actual input as well. JSON.parse alone silently drops duplicate
  // keys and normalises numeric literals and envelope whitespace.
  const args = ['--compile', String(hz)]
  const incoming = run([...args, ...selector], folder, original)
  const gzip = run(args, folder, join(folder, src.path))
  const raw = gunzipSync(gzip, {maxOutputLength:32*MiB})
  if (!raw.equals(gunzipSync(incoming, {maxOutputLength:32*MiB})))
    throw Error('Explicit bindings changed the compiled program')
  const pack = asset('packs/' + id + '.qfp.gz', gzip)
  writeFileSync(join(folder, pack.path), gzip)
  const program = await openProgram(wasm, raw)
  if (program.width !== width || program.height !== height || program.hz !== hz ||
      raw.readUInt32LE(16) !== scene.clocks.length) throw Error('Program header mismatch')
  const clocks = scene.clocks.map(({id}, slot) => {
    const at = 32 + slot * 12
    const [modulus, step, offset] = [0,4,8].map(i => raw.readUInt32LE(at+i))
    const driver = drivers.find(d => d.id === id)
    for (const t of [0,1]) {
      const [n,d] = sample(scene,t,drivers,hz)[id]
      if (n*BigInt(modulus) !== BigInt((offset+t*step)%modulus)*d)
        throw Error('Clock mismatch at ' + id)
    }
    return {slot, ...driver, modulus, step, initial:offset}
  })
  // The headless commands address only demo. Keep it outside the catalogue.
  writeFileSync(join(folder,'demo.qfp.gz'),gzip)
  const frames = run(['--crop-stream', 'demo', '2'], folder)
  const size = width*height*4
  if (frames.length !== 2*size) throw Error('Incomplete native frames')
  for (const t of [0,1]) {
    if (!frames.subarray(t*size,(t+1)*size).equals(Buffer.from(program.draw(t))))
      throw Error('Native and Wasm pixels differ at sample ' + t)
  }
  for (const t of [0,hz,1000000000000]) {
    const expected = activeEvents(scene,sample(scene,t,drivers,hz))
    const native = run(['--events','demo',String(t)],folder).toString()
    if (native !== expected.map(x => x+'\n').join('') || String(program.events(t)) !== String(expected))
      throw Error('Event mismatch at sample ' + t)
  }
  return {id, version:scene.version, width, height, source:src, pack,
    decoded:{bytes:raw.length,sha256:sha(raw)}, clocks, events,
    features:[...new Set(layers.map(l => l.kind))],
    palette:[...new Set(layers.map(l => l.color))],
    firstFrameSHA256:sha(frames.subarray(0,size))}
}

async function build(folder, hz, files) {
  if (!Number.isInteger(hz) || hz < 1 || hz > 1000) throw Error('Use 1–1000 Hz')
  if (!files.length || files.length > 8) throw Error('Supply 1–8 paintings')
  mkdirSync(join(folder,'source'))
  mkdirSync(join(folder,'packs'))
  const entries = []
  const original = join(folder,'.input')
  let total = 0
  for (const file of files) {
    try {
      const bytes = bounded(file)
      const input = JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes))
      const scenes = input?.version !== undefined ? [validate(input)] :
        input?.drivers !== undefined ? [validate(input.scene)] : await readCollection(bytes)
      writeFileSync(original,bytes)
      for (const scene of scenes) {
        if (scene.version !== 2) throw Error('LFB1 requires a v2 scene')
        if (entries.length >= 8) throw Error('Maximum 8 paintings')
        if (entries.some(e => e.id === scene.id)) throw Error('Duplicate scene ' + scene.id)
        const entry = await compile(folder,hz,scene,input.drivers ?? driversFor(scene),
          original,input.collection ? [scene.id] : [])
        total += entry.pack.bytes
        if (total > 32*MiB) throw Error('Combined gzip exceeds 32 MiB')
        entries.push(entry)
      }
    } catch (error) { throw Error(file + ' — ' + error.message, {cause:error}) }
  }
  rmSync(original)
  rmSync(join(folder,'demo.qfp.gz'))
  // Mirror the SDL catalogue, including its reserved first slot.
  entries.sort((a,b) => a.id === b.id ? 0 : a.id === 'demo' ? -1 : b.id === 'demo' ? 1 : a.id < b.id ? -1 : 1)
  const index = {collectionVersion:1, format:'LFB1', hz,
    output:'Opaque SDR RGBA8, authored crop. No HDR, audio or live phase inputs.',
    hosts:{
      desktop:'SDL fits the crop. Left and Right switch. Optional event journal.',
      browser:'Canvas 2D with nearest scaling. Seek and inspect active events. No journal.',
      embed:'Use the viewer in a trusted frame. Game hosts can poll events at explicit samples.'
    },
    runtime:asset('life.wasm',wasm), reader:asset('program.mjs',reader),
    licenses:asset('LICENSE.txt',notices), entries}
  for (const [path,bytes] of [['life.wasm',wasm],['program.mjs',reader],['LICENSE.txt',notices]])
    writeFileSync(join(folder,path),bytes)
  index.profile = {channels:'RGBA8',alpha:'opaque',range:'SDR',sampleUnit:'1/'+hz+' second',
    clockModel:'rational',eventMode:'sample membership',storage:'independent gzip per scene'}
  const inline = JSON.stringify(index).replaceAll('<','\\u003c')
  const packs = entries.map(e => readFileSync(join(folder,e.pack.path)).toString('base64'))
  const html = local('gallery.html') +
    '<script type="application/json" id="catalog">' + inline + '</script>\n' +
    packs.map(data => '<script type="application/octet-stream" class="pack">'+data+'</script>\n').join('') +
    '<script type="module">\n' + reader + '\n' +
    `const digest="${sha(inline)}", binary="${wasm.toString('base64')}"\n` +
    local('viewer.mjs') + '\n</script>\n<!--\n' + notices + '\n-->\n'
  index.viewer = asset('index.html',html)
  writeFileSync(join(folder,'index.html'),html)
  writeFileSync(join(folder,'index.json'),json(index))
  writeFileSync(join(folder,'index.sha256'),sha(json(index))+'  index.json\n')
  const checks = [asset('index.json',json(index)), index.runtime, index.reader, index.licenses,
    index.viewer, ...entries.flatMap(e => [e.source,e.pack])]
  writeFileSync(join(folder,'SHA256SUMS'),checks.map(e => e.sha256+'  '+e.path+'\n').join(''))
  return index
}

function compare(folder, expected, path = '') {
  const actual = join(folder,path)
  const ref = join(expected,path)
  if (lstatSync(ref).isDirectory()) {
    if (!lstatSync(actual).isDirectory()) throw Error('Expected directory ' + path)
    const names = readdirSync(ref).sort()
    if (json(names) !== json(readdirSync(actual).sort())) throw Error('Missing or extra files in ' + actual)
    for (const name of names) compare(folder,expected,join(path,name))
  } else if (!bounded(actual,lstatSync(ref).size).equals(readFileSync(ref))) {
    throw Error('Rebuild mismatch in ' + path)
  }
}

async function main([command, dest, rate, ...files]) {
  const verify = command === 'verify'
  if (!dest || (verify ? rate !== undefined : command !== 'build' || !rate))
    throw Error('Use build NEW_FOLDER HZ INPUT... or verify FOLDER')
  const folder = resolve(dest)
  if (verify) {
    const index = bounded(join(folder,'index.json'),4*MiB)
    if (bounded(join(folder,'index.sha256')).toString() !== sha(index)+'  index.json\n')
      throw Error('index.json SHA-256 mismatch')
    rate = JSON.parse(index).hz
    const source = join(folder,'source')
    if (!lstatSync(source).isDirectory()) throw Error('Missing source directory')
    files = readdirSync(source).map(name => join(source,name))
  } else if (existsSync(folder)) throw Error('Choose a new output directory')
  const stage = mkdtempSync(verify ? join(tmpdir(),'verify-') : folder+'.building-')
  try {
    const result = await build(stage,Number(rate),files)
    if (verify) compare(folder,stage)
    else renameSync(stage,folder)
    console.log(verify ? 'Verified' : 'Built', folder, result.hz+' Hz', result.output)
    for (const e of result.entries) console.log(e.id,e.width+'×'+e.height,e.pack.bytes+' gzip bytes',e.decoded.bytes+' decoded',e.features.join(', '))
    console.log('Offline viewer',result.viewer.bytes+' bytes',result.viewer.sha256)
  } finally { rmSync(stage,{recursive:true,force:true}) }
}

main(process.argv.slice(2)).catch(error => { console.error(error.message); process.exitCode = 1 })
