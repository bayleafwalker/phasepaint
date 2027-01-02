// node run.mjs PAINTING.qfp.gz [mono|gray4|spectra6|acep7] [ISO-time] [hours]
import {open} from './plan.mjs'
import {panels} from './panels.mjs'

const [path, name='mono', from=new Date().toISOString(), hours='1'] = process.argv.slice(2)
if (!path || !panels[name]) throw Error('usage: run.mjs PAINTING [mono|gray4|spectra6|acep7] [ISO-time] [hours]')
const plan = await open(path, panels[name])
const start = Math.floor(Date.parse(from)/1000)
console.log('clocks', JSON.stringify(plan.clocks))
for (const s of plan.schedule(start, start+hours*3600))
  console.log(new Date(s.grid*1000).toISOString(), s.full ? 'full   ' : 'partial', 'pose', s.poses.join('/'),
    s.rects.map(r => `${r.x},${r.y} ${r.w}x${r.h}`).join('  '))
