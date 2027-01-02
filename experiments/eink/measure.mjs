// The authoring table, device size and peak memory. node measure.mjs
import {execFileSync, spawnSync} from 'node:child_process'
import {mkdtempSync, rmSync, writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {fileURLToPath} from 'node:url'
import {open, hostArgs, describe} from './plan.mjs'
import {panels} from './panels.mjs'

const here = fileURLToPath(new URL('.', import.meta.url))
const ferry = join(here, '../living/ferry/last-ferry.qfp.gz')
const day = Date.UTC(2027,0,3)/1000, panel = panels.mono, I = panel.interval

// One day of Last Ferry at three minutes a wake under each clock policy.
const auto = (await open(ferry, panel)).clocks
for (const [label, clocks] of [
  ['sampled as authored', [{live:true},{live:true},{live:true}]],
  ['every clock one pose per wake', null],
  ['story stretched, texture held (default)', auto],
  ['all held', [{hold:0},{hold:0},{hold:0}]],
]) {
  const probe = await open(ferry, panel)
  const plan = await open(ferry, panel, clocks ?? probe.info.map(c => ({stretch:c.poses*I})))
  let n = 0, full = 0, changed = 0, pixels = 0, jumps = [], last, previous = 0
  for (const s of plan.schedule(day, day+86400)) {
    n++; if (s.full) full++
    const image = plan.render(s.grid)
    if (previous) { const old = plan.render(previous); changed += image.reduce((m,v,i) => m+(v!==old[i]), 0); pixels++ }
    if (last !== undefined) { const d = Math.abs(s.poses[0]-last); jumps.push(Math.min(d, plan.info[0].poses-d)) }
    last = s.poses[0]; previous = s.grid
  }
  const mean = a => a.length ? a.reduce((x,y) => x+y, 0)/a.length : 0
  console.log(`${label}: ${n} refreshes/day (${full} full), ${(100*changed/Math.max(1,pixels)/(800*480)).toFixed(2)}% pixels change, crossing moves ${mean(jumps).toFixed(1)} of ${plan.info[0].poses} poses per refresh`)
}
const native = await open(ferry, {...panels.spectra6, interval:1}, [{live:true},{live:true},{live:true}])
console.log('authored clocks', JSON.stringify(describe(native.program).map(c => ({seconds:c.turn/144, poses:c.poses}))))
let at = 0, n = 0, previous = -1
for (; at < 10*144; at++) {
  const key = native.program.schedule.map(([d,step,o],i) => native.program.layers.filter(l => l.clock === i).map(l => Math.floor((at%d*step+o)%d*l.poses/d))).join()
  if (key !== previous) n++
  previous = key
}
console.log(`authored pose changes: ${(n/10).toFixed(1)} per second`)

// Code size of the core and peak memory of one wake on this machine.
const dir = mkdtempSync(join(tmpdir(), 'pp-eink-'))
execFileSync(join(here,'build.sh'), [dir])
const cc = process.env.CC ?? execFileSync('sh', ['-c', 'command -v cc || echo $(nix build nixpkgs#gcc --no-link --print-out-paths | grep -v -- -man | head -1)/bin/gcc']).toString().trim()
execFileSync(cc, ['-std=c99','-Os','-ffunction-sections','-c', join(here,'core.c'), '-o', join(dir,'core.o')])
console.log('x86-64 -Os', execFileSync('size', [join(dir,'core.o')]).toString())
for (const name of ['ferry/last-ferry','crossing/glasswater']) {
  const plan = await open(join(here, `../living/${name}.qfp.gz`), panel)
  const bin = join(dir,'p.bin'); writeFileSync(bin, plan.decoded)
  const first = plan.wake(Math.ceil(day/1080)*1080, 0)
  const r = spawnSync(join(dir,'host'), [bin, ...hostArgs(plan), `${first.next}`, `${first.grid}`, `${first.next}`, 'measure'], {maxBuffer:1<<26})
  const t = process.hrtime.bigint()
  spawnSync(join(dir,'host'), [bin, ...hostArgs(plan), `${first.next}`, `${first.grid}`, `${first.next}`], {maxBuffer:1<<26})
  console.log(name, 'painting', plan.decoded.length, 'bytes;', r.stderr.toString().trim(), `; one partial wake ${Number(process.hrtime.bigint()-t)/1e6} ms host process`)
}
rmSync(dir, {recursive:true, force:true})
