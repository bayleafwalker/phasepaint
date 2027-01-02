// The choices a Remix link carries. Everything here is plain data, so a link
// can be read, checked and tested without a page.
export const paintings={
  'last-ferry':['Last Ferry','ferry/last-ferry.qfp.gz'],
  'glasswater':['Glasswater','crossing/glasswater.qfp.gz'],
  'north-mole':['North Mole','lifeblood/programs/north-mole.qfp.gz'],
  'reed-light':['Reed Light','lifeblood/programs/reed-light.qfp.gz']
}
export const speeds=[['Still',[0,1]],['¼×',[1,4]],['½×',[1,2]],['1×',[1,1]],['1½×',[3,2]],['2×',[2,1]],['4×',[4,1]]]
export const normal=3
export const shapes={original:['Original',null],wide:['Wide',[16,9]],square:['Square',[1,1]],portrait:['Portrait',[9,16]]}
export const fresh=painting=>({painting,hue:0,light:0,inks:{},speeds:[],shape:'original',position:500})

// A small painting of your own travels inside the link as base64url gzip.
export const ART=32000
export const pack=bytes=>btoa(Array.from(bytes,b=>String.fromCharCode(b)).join('')).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'')
export const unpack=text=>Uint8Array.from(atob(text.replace(/-/g,'+').replace(/_/g,'/')),c=>c.charCodeAt(0))

const whole=(text,min,max)=>/^-?\d{1,5}$/.test(text)&&+text>=min&&+text<=max
export function encode(r,own){
  const q=new URLSearchParams(own?{n:own.name.slice(0,80),d:own.art}:{p:r.painting})
  if(r.hue)q.set('h',r.hue)
  if(r.light)q.set('l',r.light)
  const inks=Object.entries(r.inks)
  if(inks.length)q.set('i',inks.map(([i,c])=>i+'.'+c.slice(1)).join('_'))
  if(r.speeds.some(s=>s!==normal))q.set('s',r.speeds.join(''))
  if(r.shape!=='original')q.set('f',r.shape+'.'+r.position)
  return q.toString()
}
/** Read a link. Unknown or damaged parts throw, so a link never half applies. */
export function decode(text){
  const q=new URLSearchParams(text),bad=()=>{throw Error('This Remix link is damaged.')}
  const art=q.get('d'),r=fresh(art===null?q.get('p'):null)
  if(art===null){if(!Object.hasOwn(paintings,r.painting))bad()}
  else{
    if(q.has('p')||art.length>ART||!/^[\w-]+$/.test(art))bad()
    r.own={art,name:(q.get('n')||'painting').slice(0,80)}
  }
  for(const [key,name,limit] of [['h','hue',180],['l','light',50]]){
    const v=q.get(key)
    if(v!==null)r[name]=whole(v,-limit,limit)?+v:bad()
  }
  if(q.has('i'))for(const part of q.get('i').split('_')){
    const [,i,c]=/^(\d{1,2})\.([0-9a-f]{6})$/.exec(part)??bad()
    r.inks[+i]='#'+c
  }
  if(q.has('s'))r.speeds=/^[0-6]{1,64}$/.test(q.get('s'))?[...q.get('s')].map(Number):bad()
  if(q.has('f')){
    const [shape,at,...rest]=q.get('f').split('.')
    if(rest.length||!Object.hasOwn(shapes,shape)||!whole(at??'',0,1000))bad()
    r.shape=shape;r.position=+at
  }
  return r
}
/** The largest whole-pixel frame of a shape, slid along its free side. */
export function frame(width,height,shape,position){
  const ratio=shapes[shape][1]
  if(!ratio)return {x:0,y:0,w:width,h:height}
  const k=Math.min(width/ratio[0],height/ratio[1])
  const w=Math.max(1,Math.min(width,Math.round(k*ratio[0]))),h=Math.max(1,Math.min(height,Math.round(k*ratio[1])))
  return {x:Math.round((width-w)*position/1000),y:Math.round((height-h)*position/1000),w,h}
}

const hex=n=>Math.round(Math.min(1,Math.max(0,n))*255).toString(16).padStart(2,'0')
/** Turn hue and lift or lower lightness in HSL, leaving saturation. */
export function shift(colour,hue,light){
  if(!hue&&!light)return colour
  const [r,g,b]=colour.slice(1).match(/../g).map(c=>parseInt(c,16)/255)
  const max=Math.max(r,g,b),min=Math.min(r,g,b),d=max-min
  let l=(max+min)/2
  const s=d?d/(1-Math.abs(2*l-1)):0
  let h=!d?0:max===r?(g-b)/d%6:max===g?(b-r)/d+2:(r-g)/d+4
  h=((h*60+hue)%360+360)%360
  l+=light/100*(light>0?1-l:l)
  const c=(1-Math.abs(2*l-1))*s,x=c*(1-Math.abs(h/60%2-1)),m=l-c/2
  const rgb=[[c,x,0],[x,c,0],[0,c,x],[0,x,c],[x,0,c],[c,0,x]][Math.floor(h/60)]
  return '#'+rgb.map(v=>hex(v+m)).join('')
}
export const toHex=ink=>'#'+[ink,ink>>>8,ink>>>16].map(v=>(v&255).toString(16).padStart(2,'0')).join('')
export const toInk=hex=>{const n=parseInt(hex.slice(1),16);return ((n>>>16)|(n&0xff00)|((n&255)<<16)|0xff000000)>>>0}
