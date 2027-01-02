import {test} from 'node:test'
import assert from 'node:assert/strict'
import {encode,decode,fresh,frame,shift,toHex,toInk,pack,unpack,ART} from './recipe.mjs'
import {paintedWeather,forecastUrl,fixedMinute} from '../ambient/sky.mjs'

test('links keep every choice and refuse damage',()=>{
  const r={...fresh('last-ferry'),hue:-35,light:10,inks:{3:'#ff8800',12:'#001122'},speeds:[0,3,6],shape:'portrait',position:250}
  assert.deepEqual(decode(encode(r)),r)
  assert.equal(encode(fresh('glasswater')),'p=glasswater')
  for(const bad of ['','p=constructor','p=glasswater&h=999','p=glasswater&h=1e2','p=glasswater&i=3.ff88','p=glasswater&i=','p=glasswater&s=9','p=glasswater&f=portrait','p=glasswater&f=toString.5','p=glasswater&f=square.5.5'])
    assert.throws(()=>decode(bad),/damaged/,bad)
})
test('a small painting travels inside its link',()=>{
  const bytes=Uint8Array.from({length:700},(_,i)=>i*37&255),art=pack(bytes)
  assert.match(art,/^[\w-]+$/)
  assert.deepEqual(unpack(art),bytes)
  const r={...fresh(null),hue:20,speeds:[5]}
  assert.deepEqual(decode(encode(r,{art,name:'Näyte & co'})),{...r,own:{art,name:'Näyte & co'}})
  for(const bad of ['d=','d=ab%2Bc','d='+'a'.repeat(ART+1),'p=last-ferry&d=abcd'])assert.throws(()=>decode(bad),/damaged/,bad)
})
test('frames stay inside every canvas',()=>{
  for(const [w,h] of [[160,80],[96,48],[900,960],[1,4096],[1720,720]])for(const shape of ['original','wide','square','portrait'])for(const at of [0,333,1000]){
    const f=frame(w,h,shape,at)
    assert.ok(f.x>=0&&f.y>=0&&f.w>0&&f.h>0&&f.x+f.w<=w&&f.y+f.h<=h,[w,h,shape,at].join())
  }
  assert.deepEqual(frame(160,80,'square',500),{x:40,y:0,w:80,h:80})
})
test('colour shifts are reversible turns and clamp at black and white',()=>{
  assert.equal(shift('#336699',0,0),'#336699')
  assert.equal(shift('#ff0000',120,0),'#00ff00')
  assert.equal(shift('#ff0000',-120,0),'#0000ff')
  assert.equal(shift('#808080',90,0),'#808080')
  for(const c of ['#000000','#ffffff','#12ab9f'])for(const l of [-50,50])assert.match(shift(c,180,l),/^#[0-9a-f]{6}$/)
  assert.equal(toInk('#102030'),0xff302010)
  assert.equal(toHex(toInk('#fedcba')),'#fedcba')
})
test('forecasts map to painted weather and positions stay coarse',()=>{
  assert.deepEqual([0,1,2,3,45,48,51,67,71,77,80,82,85,86,95,99].map(paintedWeather),
    ['clear','clear','cloud','cloud','fog','fog','rain','rain','snow','snow','rain','rain','snow','snow','rain','rain'])
  for(const bad of [undefined,null,-1,1.5,'3'])assert.throws(()=>paintedWeather(bad))
  assert.equal(forecastUrl(60.16952,24.93545).search,'?latitude=60.2&longitude=24.9&current=weather_code')
  assert.deepEqual(['18:30','24:00','7:00',null].map(fixedMinute),[1110,null,null,null])
})
