import {openTiles} from './edition.mjs'
import {get} from './host.mjs'
import {open} from './core.mjs'

let view,previous,canvas
self.onmessage=async({data})=>{
  try{
    if(data.wire){
      const {wire,base}=data
      canvas=new OffscreenCanvas(3840,2160)
      const fetchAsset=(name,...args)=>get(new URL(name,base),...args)
      view=await openTiles(wire,{canvas,open,get:fetchAsset})
      self.postMessage({ready:true})
      return
    }
    for(const [i,tile] of view.tiles.entries()){
      const area=tile.image?tile.renderer.damage(previous,data.sample):{x:0,y:0,width:1280,height:720}
      if(area){
        const pixels=tile.renderer.draw({sample:data.sample})
        if(tile.image?.data.buffer!==pixels.buffer)tile.image=new ImageData(pixels,1280,720)
      }
      // transferToImageBitmap takes the entire previous canvas. Unchanged
      // tiles reuse borrowed pixels but still need to populate the new one.
      view.ctx.putImageData(tile.image,i%3*1280,Math.floor(i/3)*720)
    }
    previous=data.sample
    const bitmap=canvas.transferToImageBitmap()
    self.postMessage({bitmap},[bitmap])
  }catch(e){self.postMessage({error:e.message})}
}
