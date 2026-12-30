// Each edition has the same changing lower layer. Detail adds another
// independent colour and clock. Each pose has one span per scanline.
export function pattern(layers){
  const words=[0x3142464c,640,360,60,2,layers,0,0xff121212,1024,1,0,512,1,0]
  let seed=431
  for(let layer=0;layer<layers;layer++){
    const count=layer?512:1024
    words.push(layer?0xff00ccff:0xffaabbcc,layer,count)
    const table=words.length
    for(let i=0;i<=count;i++)words.push(0)
    for(let i=0;i<count;i++){
      words[table+i]=words.length
      for(let y=0;y<360;y++){
        seed=(Math.imul(seed,1664525)+1013904223)>>>0
        const x=1720*y+(seed>>>16)%610
        words.push(x,x+30)
      }
    }
    words[table+count]=words.length
  }
  return new Uint8Array(Uint32Array.from(words).buffer)
}
