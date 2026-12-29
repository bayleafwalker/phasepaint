// Device owns the GL context on a dedicated host canvas. All executables
// are supplied by the player. A media package can only select a known profile.
async function openDevice(media,canvas,{cycle,plate,pack}){
  if(!canvas)throw Error('A dedicated canvas is required')
  let gl,draw,engine='Blood'
  if(media.profile==='indexed'){
    const device=await indexedDevice(unpackBytes(media.bytes),canvas,true,pack)
    gl=device.gl
    if(gl)draw=(t,v)=>device.draw(t,v)
    else{
      if(!device.ctx)throw Error('Canvas unavailable')
      return {engine,draw(t,v){
        if(v.x||v.y||v.width!==WIDTH||v.height!==HEIGHT||v.w!==WIDTH||v.h!==HEIGHT)
          throw RangeError('CPU indexed playback requires native dimensions')
        device.draw(t)
      }}
    }
  }else{
    if(media.renderer!=='mail'&&media.renderer!=='field')throw Error('Unknown spatial profile')
    gl=canvas.getContext('webgl2',{alpha:false,antialias:false,depth:false})
    if(!gl)throw Error('WebGL2 unavailable')
    const backend=await kernel('blood',{blood:cycle})
    const device=renderer(gl,plate,inks(backend))
    engine=backend.name
    draw=(t,v)=>device.region(Number(t%5760n),v,media.renderer==='field'?-1-Number(t%3440000n):0)
  }
  return {engine,gl,draw(t,v){
    if(gl.isContextLost())throw Error('Graphics context lost')
    draw(t,v)
  },close(){gl.getExtension('WEBGL_lose_context')?.loseContext()}}
}
