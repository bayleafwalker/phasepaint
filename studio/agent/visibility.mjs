import sharp from 'sharp'
import {rgba} from '../../experiments/living/materials.mjs'
import {activeEvents} from '../../experiments/living/drivers.mjs'
import {survey} from './painting.mjs'
import {pixelCrop} from './focus.mjs'

const tileWidth=224,tileHeight=144,gap=12,head=38,label=28
const clear=[0,0,0,0],visible=[84,222,189,255],covered=[255,139,92,255]
const colours={visible:'#54debd',covered:'#ff8b5c'}

// Keep only three tiny unscaled crops per observation. Both visible and
// covered paint can have identical RGB, so label by ownership throughout.
function crops(scene,palette,solo,ids,[x,y,w,h],target) {
  const raw=Array.from({length:3},()=>Buffer.alloc(w*h*4))
  for(let j=0;j<h;j++) for(let i=0;i<w;i++) {
    const index=(y+j)*scene.width+x+i,offset=4*(j*w+i)
    raw[0].set(palette[ids[index]],offset)
    if(!solo[index*4+3]) continue
    raw[1].set(palette[target],offset)
    raw[2].set(ids[index]===target?visible:covered,offset)
  }
  return raw
}

async function sheet(views) {
  const width=3*tileWidth+gap*4,height=head+views.length*(label+tileHeight+gap)
  const layers=[],captions=[]
  const text=(x,y,s,color='#e8f0f3')=>captions.push('<text x="'+x+'" y="'+y+'" fill="'+color+'">'+s+'</text>')
  const left=i=>gap+i*(tileWidth+gap)
  text(left(0),25,'As painted')
  text(left(1),25,'Layer alone')
  text(left(2),25,'Visible',colours.visible)
  text(left(2)+65,25,'Covered',colours.covered)
  for(const [row,{info,raw}] of views.entries()) {
    const y=head+row*(label+tileHeight+gap)
    const {crop:[x,top,w,h],scale}=info.crop
    const [px,py]=info.inspect.pixel
    // Restrict the label alphabet and length. Full IDs travel alongside
    // the sheet, never in the markup.
    const owner=info.owner.replace(/[^a-zA-Z0-9._-]/g,'?').slice(0,22)
    const condition=info.hidden?'Behind '+owner:info.changedClocks?'Revealed':'Visible'
    text(gap,y+17,'View '+(row+1)+' · '+condition+' at '+px+', '+py)
    text(left(2),y+17,'x '+x+' · y '+top+' · '+w+' × '+h+' px','#b6cbd6')
    for(const [column,bytes] of raw.entries()) {
      const dw=w*scale,dh=h*scale
      const input=await sharp(bytes,{raw:{width:w,height:h,channels:4}})
        .resize(dw,dh,{kernel:'nearest'}).raw().toBuffer()
      const rect=[left(column)+Math.floor((tileWidth-dw)/2),y+label+Math.floor((tileHeight-dh)/2),dw,dh]
      const ax=rect[0]+(px-x+.5)*scale,ay=rect[1]+(py-top+.5)*scale
      captions.push('<path fill="#ffda87" d="M'+ax+' '+(rect[1]-1)+'l-4 -5h8z M'+
        (rect[0]-1)+' '+ay+'l-5 -4v8z"/>')
      info.panels.push(rect)
      layers.push({input,raw:{width:dw,height:dh,channels:4},left:rect[0],top:rect[1]})
    }
  }
  layers.push({input:Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="'+width+'" height="'+height+
    '"><g font-family="sans-serif" font-size="14">'+captions.join('')+'</g></svg>')})
  const data=await sharp({create:{width,height,channels:4,background:'#182635'}})
    .composite(layers).png().toBuffer()
  return {mimeType:'image/png',width,height,data:data.toString('base64')}
}

export async function visibility(scene,{project,revision,proposal},{target,budget}) {
  const pin={project,revision,...(proposal&&{proposal})}
  const palette=[clear,...scene.layers.map(l=>rgba(l.color))]
  const id=scene.layers.findIndex(l=>l.id===target)+1
  const {report,views}=survey(scene,target,{budget,dormant:id===0},(moment,solo,ids)=>{
    const {phases,pixel,owner}=moment
    const render={...pin,phases}
    const crop={...render,...pixelCrop(scene,pixel,tileWidth,tileHeight)}
    const inspect={...render,pixel,target,detail:'focus'}
    const info={owner,hidden:owner!==target,events:activeEvents(scene,phases),panels:[],inspect,render,crop}
    if(moment.changedClocks) info.changedClocks=moment.changedClocks
    return {info,raw:crops(scene,palette,solo,ids,crop.crop,id)}
  })
  const image=views.length?await sheet(views):undefined
  return {coverage:{...report,colours,views:views.map(({info},i)=>({row:i+1,...info}))},image}
}
