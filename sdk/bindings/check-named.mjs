import {execFileSync} from 'node:child_process'
import {strict as assert} from 'node:assert'
import {join,resolve} from 'node:path'
import {createHash} from 'node:crypto'
import {fragment,bookmark} from './index.mjs'
import {coal,billets,waymarks,readWaymarks} from './editions.mjs'
import {weather,readWeather} from './revisions.mjs'

const root=resolve(process.argv[2])
const hash=b=>createHash('sha256').update(b).digest('hex')
const py=process.env.PY||'python3'
const args=['-B','studio/ember/evening/offline.py',join(root,'fire/site'),join(root,'fire/coal')]
const fire=key=>hash(execFileSync(py,[...args,key],{maxBuffer:34000000}))
for(const spec of [coal,billets]){
  const values=Object.fromEntries(Object.keys(spec.fields).map((k,i)=>[k,i*7]))
  values.age=null
  const link=fragment(spec,bookmark(spec,327000,values))
  const key=(spec===coal?'#v1.':'#v2.')+spec.edition+'.327000,-,'+Object.values(values).slice(1).join(',')
  assert.equal(fire('https://unused.invalid/'+link),fire(key))
}
const cases=[]
for(const mask of [0,1,2,3,4,5,6,7]){
  const key='#v2.28c747d7.3599,'+mask+',617,6'
  cases.push([fragment(weather,readWeather(key)),key])
}
const key='#v1.28c747d7.0,2,-,15'
const good=fragment(waymarks,readWaymarks(key))
cases.push([good,key])
for(const text of [good+'%20',good.replace('28c747d7','28c747d8'),good.replace('%7B','%7b'),
  good.replace('%22rain%22%3A2','%22rain%22%3Atrue'),good.replace('%22rain%22%3A2','%22rain%22%3A2%2C%22rain%22%3A2'),
  good.replace('waymarks','last-coal'),good.replace('sample%22%3A0','sample%22%3A3600')])cases.push([text,null])
execFileSync(py,['-B','-c',`
import json,sys
sys.path.insert(0,'sdk/bindings')
from named import compact
for text,expected in json.load(sys.stdin):
    try: result=compact(text,'waymarks')
    except ValueError: result=None
    if result!=expected: raise AssertionError((expected,result))
`],{input:JSON.stringify(cases)})
console.log('Two native 4K pairs, nine weather translations and seven invalid links checked')
