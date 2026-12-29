// One retained display crop. Input is the borrowed RGBA view returned by draw.
// The caller owns the canvas exclusively while presenting.
export function presenter(canvas){
  const ctx=canvas.getContext('2d',{alpha:false})
  let image,held
  const invalidate=()=>{image=held=null}
  canvas.addEventListener('contextrestored',invalidate)
  return function present(rgba,width,height,[x,y,w,h]=[0,0,width,height]){
    if(!(rgba instanceof Uint8ClampedArray)||![width,height,x,y,w,h].every(Number.isSafeInteger)||
       width<=0||height<=0||rgba.length!==4*width*height||
       x<0||y<0||w<=0||h<=0||x+w>width||y+h>height)throw RangeError('Invalid source crop')
    const pixels=new Uint32Array(rgba.buffer,rgba.byteOffset,rgba.length/4)
    let l=w,r=-1,t=h,b=-1
    if(!image||canvas.width!==w||canvas.height!==h||image.width!==w||image.height!==h){
      canvas.width=w
      canvas.height=h
      image=ctx.createImageData(w,h)
      held=new Uint32Array(image.data.buffer)
      l=t=0;r=w-1;b=h-1
      for(let j=0;j<h;j++){
        const start=(y+j)*width+x
        held.set(pixels.subarray(start,start+w),j*w)
      }
    }else{
      for(let j=0;j<h;j++){
        const start=(y+j)*width+x
        for(let i=0;i<w;i++){
          const index=j*w+i,value=pixels[start+i]
          if(held[index]===value)continue
          held[index]=value
          l=Math.min(l,i);r=Math.max(r,i);t=Math.min(t,j);b=j
        }
      }
    }
    if(r>=0){
      try{ctx.putImageData(image,0,0,l,t,r-l+1,b-t+1)}
      catch(err){invalidate();throw err}
    }
  }
}
