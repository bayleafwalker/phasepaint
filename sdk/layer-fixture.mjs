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

// A moving highlight over alternating pixels and under long opaque rails.
// Partial edge blocks and distant marks test disjoint clipping.
export function strips({width=637,height=357,spacing=2,spots=1}={}){
  const data=[0x3142464c,width,height,60,1,3,0,0xff121212,64,1,0]
  function layer(ink,clock,n,paint){
    data.push(ink,clock,n)
    const table=data.length
    for(let i=0;i<=n;i++)data.push(0)
    for(let i=0;i<n;i++){
      data[table+i]=data.length
      paint(i,(y,x,len)=>data.push(1720*y+x,1720*y+Math.min(width,x+len)))
    }
    data[table+n]=data.length
  }
  layer(0xff336699,64,1,(_,run)=>{
    for(let y=0;y<height;y++)for(let x=y%spacing;x<width;x+=spacing)run(y,x,1)
  })
  layer(0xff88aacc,0,64,(i,run)=>{
    const count=typeof spots==='function'?spots(i):spots
    for(let k=0;k<count;k++){
      const y=Math.floor((k+1)*height/count)-1
      const x=(width-1+i*29+k*43)%width
      run(y,x,11)
    }
  })
  layer(0xffccbbaa,64,1,(_,run)=>{
    for(let y=2;y<height;y+=7)run(y,3,width-6)
  })
  return new Uint8Array(Uint32Array.from(data).buffer)
}
