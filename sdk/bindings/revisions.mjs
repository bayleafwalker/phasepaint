import {bookmark,fragment,migrate,parseFragment,restore} from './index.mjs'
import {waymarks,coal,billets,readWaymarks,writeWaymarks,readCoal,writeCoal} from './editions.mjs'

export const planes=['mist','shower','drops']
const {rain,...retained}=waymarks.fields
export const weather={...waymarks,edition:waymarks.edition+'-weather',
  fields:{...retained,...Object.fromEntries(planes.map(key=>[key,{unit:'switch',max:1,nullable:false}]))}}

export function separate(data){
  const {sample,controls:{rain,...controls}}=restore(waymarks,data)
  planes.forEach((key,i)=>controls[key]=Number(i<rain))
  return bookmark(weather,sample,controls)
}
// Compact links bind to the installed plate CRC. Only a registered plate
// can also translate named controls between authored revisions.
export function readWeather(text,edition=waymarks.edition){
  if(!/^[a-f0-9]{8}$/.test(edition))throw RangeError('Bad plate')
  if(edition!==waymarks.edition){
    if(!['#v1.','#v2.'].some(tag=>text.startsWith(tag+edition+'.')))throw RangeError('Unknown edition')
    text=text.slice(0,4)+waymarks.edition+text.slice(12)
  }
  if(text.startsWith('#named1.')){
    try{return parseFragment(weather,text)}
    catch{return separate(parseFragment(waymarks,text))}
  }
  if(!text.startsWith('#v2.'))return separate(readWaymarks(text))
  const m=/^#v2\.28c747d7\.(\d{1,4}),([0-7]),(-|\d{1,4}),(\d{1,2})$/.exec(text)
  if(!m)throw RangeError('Invalid weather bookmark')
  const saved=separate(readWaymarks('#'+[m[1],0,m[3],m[4]].join(',')))
  planes.forEach((k,i)=>saved.controls[k]=(+m[2]>>i)&1)
  return saved
}
export function writeWeather(data,edition=waymarks.edition){
  const {sample,controls:{mist,shower,drops,...controls}}=restore(weather,data)
  const mask=mist+2*shower+4*drops
  const preset=[0,1,3,7].indexOf(mask)
  const old=writeWaymarks(bookmark(waymarks,sample,{...controls,rain:Math.max(0,preset)}))
  const fields=old.slice(13).split(',')
  if(preset<0)fields[1]=mask
  return (preset<0?'#v2.':'#v1.')+edition+'.'+fields.join(',')
}

export function fireplace(player,text,upgrade=false){
  let saved
  if(text.startsWith('#named1.')){
    try{saved=parseFragment(billets,text)}
    catch{saved=parseFragment(coal,text)}
  }else saved=readCoal(player,text)
  let spec=saved.edition===coal.edition?coal:billets
  if(upgrade&&spec===coal){
    const add=Object.fromEntries(Object.keys(billets.fields).filter(k=>!Object.hasOwn(coal.fields,k)).map(k=>[k,100]))
    saved=migrate(coal,billets,saved,{painting:coal.painting,from:coal.edition,to:billets.edition,
      route:{},retire:{},add}).saved
    spec=billets
  }
  return {compact:writeCoal(player,saved),named:fragment(spec,saved),saved}
}
