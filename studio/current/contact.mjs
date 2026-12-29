// Compare the same horizontal or vertical contact in two rendered buffers.
// Positive values mean higher local contrast in the revision. No footage
// reference is involved, so a change alone never labels a defect.
export function peakContact(a,b,w,h,direction=1){
  let best=0,index=-1,step=0
  for(let i=0;i<w*h;i++){
    if(i%w!==w-1)consider(i,1)
    if(i+w<w*h)consider(i,w)
  }
  function consider(i,d){
    const j=i+d
    let x=0,y=0
    for(let k=0;k<3;k++){
      x+=(a[4*i+k]-a[4*j+k])**2
      y+=(b[4*i+k]-b[4*j+k])**2
    }
    const change=direction*(Math.sqrt(y)-Math.sqrt(x))
    if(change>best){best=change;index=i;step=d}
  }
  return index<0?null:{index,step,change:direction*best/Math.sqrt(3)}
}

export function contactLens(canvas,w,h,pause,refresh){
  const element=id=>document.getElementById(id)
  const section=element('contact')
  let index=Math.floor(h/2)*w+Math.floor(w/2),step=w>1?1:w
  let locate=0
  canvas.onclick=e=>{
    if(section.hidden||document.fullscreenElement)return
    const box=canvas.getBoundingClientRect()
    const x=Math.max(0,Math.min(w-1,Math.floor((e.clientX-box.left)*w/box.width)))
    const y=Math.max(0,Math.min(h-1,Math.floor((e.clientY-box.top)*h/box.height)))
    index=y*w+x
    if(step===1&&w>1&&x===w-1)index--
    else if(step===w&&y===h-1)index-=w
    pause()
  }
  for(const [id,direction] of [['stronger',1],['softer',-1]]){
    element(id).onclick=()=>{locate=direction;pause()}
  }
  element('otherAxis').disabled=w<2||h<2
  element('otherAxis').onclick=()=>{
    step=step===1?w:1
    if(step===1&&index%w===w-1)index--
    if(step===w&&index+w>=w*h)index-=w
    refresh()
  }
  function renderContact(a,b){
    if(!a||w*h<2){section.hidden=true;return}
    section.hidden=false
    let notice=''
    if(locate){
      const peak=peakContact(a,b,w,h,locate)
      if(peak){index=peak.index;step=peak.step}
      else notice='No such change in this frame. '
      locate=0
    }
    const x=index%w,y=Math.floor(index/w)
    const render=(name,pixels)=>{
      const ctx=element(name).getContext('2d')
      const image=ctx.createImageData(25,17)
      for(let j=-8;j<=8;j++)for(let i=-12;i<=12;i++){
        if(x+i<0||x+i>=w||y+j<0||y+j>=h)continue
        const src=4*(index+j*w+i)
        image.data.set(pixels.subarray(src,src+4),4*((j+8)*25+i+12))
      }
      ctx.putImageData(image,0,0)
      let error=0
      for(let k=0;k<3;k++)error+=(pixels[4*index+k]-pixels[4*(index+step)+k])**2
      return Math.sqrt(error/3).toFixed(2)
    }
    const first=render('oldCrop',a),second=render('newCrop',b)
    element('edge').textContent=notice+'('+x+', '+y+') to '+(step===1&&w>1?'right':'below')+
      ' · RGB contrast '+first+' → '+second
    section.dataset.axis=step===1&&w>1?'right':'below'
  }
  renderContact.snapshot=()=>({index,step})
  renderContact.valid=point=>Number.isSafeInteger(point?.index)&&point.index>=0&&point.index<w*h&&
    ((point.step===1&&point.index%w<w-1)||(point.step===w&&point.index+w<w*h))
  renderContact.restore=point=>{index=point.index;step=point.step}
  return renderContact
}
