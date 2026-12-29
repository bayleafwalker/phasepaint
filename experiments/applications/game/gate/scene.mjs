// Adapt Glasswater's fixed stone sconces into independently addressable lights.
// An unlit pose moves the flame into the opaque pier. A final stencil
// reinstates the original masonry there without touching the passing bird.
import {glasswater,drivers as river} from '../../../living/crossing/glasswater.mjs'
import {maskCoverage} from '../../../living/masks.mjs'
import {validate} from '../../../living/validate.mjs'

const W=160,H=96
export const drivers=[...river,...['west','east'].map(id=>({id,seconds:[1,144],offset:[0,1]}))]
export function watch(){
  const scene=glasswater()
  scene.id='gate-watch'
  const gate=scene.layers.filter(l=>l.id.startsWith('gate-'))
  function mark(id,color,rect,paint,motion={}){
    const [x,y,w,h]=rect
    const bytes=Uint8Array.from({length:w*h},(_,i)=>paint(x+i%w,y+Math.floor(i/w))?255:0)
    if(bytes.includes(255))scene.layers.push({id,color,kind:'mask',rect,
      coverage:btoa(String.fromCharCode(...bytes)),...motion})
  }
  for(const [clock,centre,sign] of [['west',18,1],['east',141,-1]]){
    scene.clocks.push({id:clock})
    scene.events.push({id:clock+'-lit',clock,start:[1,2],end:[0,1]})
    const rect=[centre-(sign>0?6:5),32,12,30]
    const lit=(name,color,fn)=>mark(clock+'-'+name,color,rect,
      (x,y)=>fn((x-centre)*sign,y-45),{clock,kind:'pose',path:[[-12*sign,0],[0,0]]})
    mark(clock+'-glass','#21223b',[centre-4,40,9,17],(x,y)=>
      (x-centre)**2*25+(y-45)**2*16<=400||x===centre&&y===56)
    mark(clock+'-rim','#475370',[centre-2,42,5,7],(x,y)=>x===centre-sign&&y<46||y===48&&x===centre)
    lit('halo','#513044',(x,y)=>x*x*3+y*y<95&&Math.abs(y)!==6)
    lit('spill','#88464c',(x,y)=>Math.abs(y)===8&&x>=-2||x===5&&Math.abs(y)<6||x===0&&y===11)
    lit('ember','#c56143',(x,y)=>x*x*25+y*y*16<=400)
    lit('oil','#ff9c43',(x,y)=>x*x*16+y*y*9<=144)
    lit('cage','#492840',(x,y)=>Math.abs(y)===4&&Math.abs(x)<=4||Math.abs(x)===3&&Math.abs(y)<4)
    lit('flame','#ffe393',(x,y)=>Math.abs(x)<=1&&Math.abs(y)<3||x===0&&y===-3)
    lit('wick','#fffde3',(x,y)=>x===0&&Math.abs(y)<2)
  }
  for(const layer of gate){
    const mask=maskCoverage(scene,layer)
    mark('stone-'+layer.id,layer.color,[0,32,W,30],(x,y)=>
      (x<12||x>=148)&&mask[y*W+x]!==0)
  }
  if(scene.width!==W||scene.height!==H)throw Error('Glasswater plate changed')
  return validate(scene)
}
