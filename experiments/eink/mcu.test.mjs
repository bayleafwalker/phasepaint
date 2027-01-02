// node --test --test-isolation=none mcu.test.mjs
// The ARM objects built from Blood, run on an emulated Cortex-M, give the same
// wakes, rectangles and pixels as the native build.
import test, {after} from 'node:test'
import assert from 'node:assert/strict'
import {execFileSync, spawnSync} from 'node:child_process'
import {mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {fileURLToPath} from 'node:url'
import {gunzipSync} from 'node:zlib'

const here = fileURLToPath(new URL('.', import.meta.url))
const dir = mkdtempSync(join(tmpdir(), 'pp-mcu-'))
after(() => rmSync(dir, {recursive:true, force:true}))
const nix = name => execFileSync('nix', ['build', '--inputs-from', join(here,'../..'), `nixpkgs#${name}`, '--no-link', '--print-out-paths'], {stdio:['ignore','pipe','ignore']}).toString().split('\n')[0]
const gcc = `${nix('gcc-arm-embedded')}/bin/arm-none-eabi-gcc`, qemu = `${nix('qemu-user')}/bin/qemu-arm`
console.log(execFileSync(join(here,'build.sh'), [dir, 'mcu'], {stdio:['ignore','pipe','ignore']}).toString())
execFileSync(join(here,'build.sh'), [dir, 'exe'], {stdio:'ignore'})

const start = Date.UTC(2027,0,2,23)/1000

for (const [build, cpu] of [['cortex-m0plus','cortex-m0'], ['cortex-m4','cortex-m4']]) {
  test(`${build} objects agree with the native build`, () => {
    const bin = join(dir, `check-${build}`)
    execFileSync(gcc, [`-mcpu=${build}`, '-mthumb', '-Os', '-Wall', '-Wextra', '--specs=rdimon.specs',
      '-Wl,--defsym=__heap_base=0', '-Wl,--gc-sections', join(here,'mcu-check.c'), join(dir,build,'eink.o'), '-o', bin], {stdio:'pipe'})
    for (const name of ['ferry/last-ferry', 'crossing/glasswater']) {
      const path = join(here, `../living/${name}.qfp.gz`), plain = join(dir, 'painting.bin')
      writeFileSync(plain, gunzipSync(readFileSync(path)))
      const story = execFileSync(join(dir,'eink'), ['policy', path, 'mono']).toString().trim().split(',')[0]
      assert.match(story, /^s\d+$/)
      const run = spawnSync(qemu, ['-cpu', cpu, bin, plain, `${start}`, '30', story.slice(1)])
      assert.equal(run.status, 0, `${run.stderr}`)
      console.log(build, name, `${run.stderr}`.trim())
      const clocks = execFileSync(join(dir,'eink'), ['policy', path, 'mono']).toString().trim()
      let now = start, shown = 0, expect = 0
      for (const line of `${run.stdout}`.trim().split('\n')) {
        const r = spawnSync(join(dir,'eink'), ['wake', path, 'mono', clocks, `${now}`, `${shown}`, `${expect}`], {maxBuffer:1<<26})
        assert.equal(r.status, 0, `${r.stderr}`)
        let at = 0, hash = 2166136261
        const read = () => { const end = r.stdout.indexOf(10, at), s = r.stdout.toString('ascii', at, end); at = end+1; return s.split(' ').map(Number) }
        const head = read(), words = [...head]
        for (let i = 0; i < head[3]; i++) {
          const [x,y,w,h] = read()
          words.push(x,y,w,h)
          for (const v of r.stdout.subarray(at, at += w*h)) hash = Math.imul(hash ^ v, 16777619) >>> 0
        }
        assert.equal(line, [...words, hash].join(' '))
        shown = head[0]
        expect = now = head[2]
      }
    }
  })
}
