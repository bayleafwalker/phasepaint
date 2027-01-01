import {crc32,inflateSync} from 'node:zlib'
import sharp from 'sharp'
import {validate} from '../../../experiments/living/validate.mjs'
import {MAX_MASK_BYTES} from '../../../experiments/living/render.mjs'

const signature=Buffer.from('89504e470d0a1a0a','hex')
const maxBytes=4*1024*1024, maxInputPixels=4_194_304, maxPixels=262_144
const dimension=n=>Number.isInteger(n) && n>=1 && n<=4096

// libpng can finish a raster without consuming an overlong IDAT stream.
// Check the exact deflated content, including a filter byte on every row
// of every nonempty Adam7 pass. Each tuple is [firstX, firstY, dx, dy].
function checkStream(data,width,height,channels,interlaced) {
  const passes=interlaced
    ?[[0,0,8,8],[4,0,8,8],[0,4,4,8],[2,0,4,4],[0,2,2,4],[1,0,2,2],[0,1,1,2]]
    :[[0,0,1,1]]
  let length=0
  for(const [x,y,dx,dy] of passes) if(x<width && y<height)
    length+=Math.ceil((height-y)/dy)*(1+channels*Math.ceil((width-x)/dx))
  let result
  try { result=inflateSync(data,{info:true,maxOutputLength:length}) }
  catch { throw Error('Invalid compressed PNG data') }
  if(result.buffer.length!==length || result.engine.bytesWritten!==data.length)
    throw Error('Incorrect PNG image stream length')
}

// Keep only the header, contiguous image data and end marker. No profile,
// embedded document or compressed metadata reaches the native decoder.
function raster(png) {
  if(typeof png!=='string' || !png.length || png.length>4*Math.ceil(maxBytes/3))
    throw Error('Expected canonical base64 for one PNG of at most 4 MiB')
  const bytes=Buffer.from(png,'base64')
  if(bytes.length>maxBytes || bytes.toString('base64')!==png)
    throw Error('Expected canonical base64 for one PNG of at most 4 MiB')
  if(!bytes.subarray(0,8).equals(signature)) throw Error('Expected a PNG signature')
  const compressed=Buffer.alloc(bytes.length)
  let start, end, width, height, channels, used=0, palette=false
  for(let i=8;i+12<=bytes.length;) {
    const length=bytes.readUInt32BE(i), next=i+12+length
    const type=bytes.toString('latin1',i+4,i+8)
    if(next>bytes.length || !/^[a-zA-Z]{2}[A-Z][a-zA-Z]$/.test(type) ||
      crc32(bytes.subarray(i+4,next-4))!==bytes.readUInt32BE(next-4))
      throw Error('Invalid PNG chunk or checksum')
    if(i===8) {
      if(type!=='IHDR' || length!==13) throw Error('Invalid PNG header')
      width=bytes.readUInt32BE(16)
      height=bytes.readUInt32BE(20)
      if(!dimension(width) || !dimension(height) || width*height>maxInputPixels)
        throw Error('PNG must be at most 4096 per side and 4194304 pixels')
      if(bytes[24]!==8 || ![2,6].includes(bytes[25])) throw Error('Expected an 8-bit RGB or RGBA PNG')
      if(bytes[26] || bytes[27] || bytes[28]>1) throw Error('Invalid PNG compression, filter or interlace')
      channels=bytes[25]===2?3:4
    } else if(type==='PLTE') {
      if(palette || start!==undefined || !length || length%3 || length>768) throw Error('Invalid PNG palette')
      palette=true
    } else if(type==='IDAT') {
      if(end!==undefined && end!==i) throw Error('Noncontiguous PNG data')
      start??=i
      end=next
      used+=bytes.copy(compressed,used,i+8,next-4)
    } else if(type==='IEND') {
      if(length!==0 || next!==bytes.length || start===undefined) throw Error('Invalid PNG end or trailing data')
      checkStream(compressed.subarray(0,used),width,height,channels,bytes[28])
      const buffer=Buffer.concat([bytes.subarray(0,33),bytes.subarray(start,end),bytes.subarray(i)])
      return {buffer,width,height,channels}
    } else if(['acTL','fcTL','fdAT'].includes(type)) throw Error('Animated PNGs are unsupported')
    else if(type==='tRNS') throw Error('Expected an opaque PNG without transparency')
    else if(/^[A-Z]/.test(type)) throw Error('Unexpected critical PNG chunk')
    i=next
  }
  throw Error('Incomplete PNG')
}

/** Decode one bounded PNG to tightly packed, row-major RGB8 bytes. */
export async function readPlate(png) {
  const {buffer,width,height,channels}=raster(png)
  const {data,info}=await sharp(buffer,{limitInputPixels:maxInputPixels,failOn:'warning'})
    .raw().toBuffer({resolveWithObject:true})
  if(info.width!==width || info.height!==height || info.channels!==channels || info.depth!=='uchar')
    throw Error('Unexpected decoded PNG format')
  if(channels===3) return {width,height,rgb:data}
  const rgb=Buffer.alloc(width*height*3)
  for(let i=0,j=0;i<data.length;i+=4,j+=3) {
    if(data[i+3]!==255) throw Error('Expected a fully opaque PNG')
    rgb[j]=data[i]
    rgb[j+1]=data[i+1]
    rgb[j+2]=data[i+2]
  }
  return {width,height,rgb}
}

// A 24-bit occupancy map keeps the count bounded even for a four-million
// pixel source. Resizing uses pixel centres so it introduces no new inks.
function colorCount(rgb) {
  const seen=new Uint8Array(1<<21)
  let count=0
  for(let i=0;i<rgb.length;i+=3) {
    const color=rgb.readUIntBE(i,3), bit=1<<(color&7)
    if(!(seen[color>>3]&bit)) {
      seen[color>>3]|=bit
      count++
    }
  }
  return count
}

function resize(image,width,height) {
  const rgb=Buffer.alloc(width*height*3)
  for(let y=0;y<height;y++) {
    const row=Math.floor((y+0.5)*image.height/height)*image.width
    for(let x=0;x<width;x++) {
      const col=Math.floor((x+0.5)*image.width/width)
      const value=image.rgb.readUIntBE(3*(row+col),3)
      rgb.writeUIntBE(value,3*(y*width+x),3)
    }
  }
  return rgb
}

// Split the group and channel with the largest squared error at its mean.
// Each pixel votes once. Ties follow split order, then RGB channel order.
function quantize(rgb,limit) {
  function group(offsets) {
    const sums=[0,0,0], squares=[0,0,0]
    for(const i of offsets) for(let c=0;c<3;c++) {
      const v=rgb[i+c]
      sums[c]+=v
      squares[c]+=v*v
    }
    const mean=sums.map(n=>n/offsets.length)
    const errors=squares.map((n,c)=>n-sums[c]*mean[c])
    const error=Math.max(...errors)
    return {offsets,mean,error,axis:errors.indexOf(error)}
  }
  const groups=[group(Array.from({length:rgb.length/3},(_,i)=>3*i))]
  while(groups.length<limit) {
    const next=groups.reduce((a,b)=>a.error>=b.error?a:b)
    const {offsets,mean,axis}=next, low=[], high=[]
    for(const i of offsets) (rgb[i+axis]<mean[axis]?low:high).push(i)
    groups.splice(groups.indexOf(next),1,group(low),group(high))
  }
  // Reassign across split boundaries whenever a closer centre exists.
  const centers=groups.map(({mean})=>mean.map(Math.round))
  const output=Buffer.alloc(rgb.length)
  for(let i=0;i<rgb.length;i+=3) {
    let best, distance=Infinity
    for(const center of centers) {
      const d=(rgb[i]-center[0])**2+(rgb[i+1]-center[1])**2+(rgb[i+2]-center[2])**2
      if(d<distance) {
        best=center
        distance=d
      }
    }
    output.set(best,i)
  }
  return output
}

function difference(a,b) {
  let changedPixels=0, sum=0, maxAbsolute=0
  for(let i=0;i<a.length;i+=3) {
    const r=Math.abs(a[i]-b[i]), g=Math.abs(a[i+1]-b[i+1]), blue=Math.abs(a[i+2]-b[i+2])
    if(r || g || blue) changedPixels++
    sum+=r+g+blue
    maxAbsolute=Math.max(maxAbsolute,r,g,blue)
  }
  return {changedPixels,meanAbsolute:sum/a.length,maxAbsolute}
}

function paint(rgb,width,height) {
  const inks=new Map()
  for(let i=0;i<rgb.length;i+=3) {
    const color=rgb.readUIntBE(i,3)
    if(!inks.has(color)) inks.set(color,[])
    inks.get(color).push(i/3)
  }
  // A full opaque base keeps the plate covered when a mark is moved.
  const ordered=[...inks].sort(([a,p],[b,q])=>q.length-p.length || a-b)
  return ordered.map(([key,points],index)=>{
    const hex=key.toString(16).padStart(6,'0')
    const layer={id:'plate-'+hex,color:'#'+hex,kind:'plate',rect:[0,0,width,height]}
    if(index===0) return layer
    let left=width, right=0
    for(const p of points) {
      left=Math.min(left,p%width)
      right=Math.max(right,p%width)
    }
    const top=Math.floor(points[0]/width)
    const w=right-left+1, h=Math.floor(points.at(-1)/width)-top+1
    layer.rect=[left,top,w,h]
    if(points.length===w*h) return layer
    const mask=Buffer.alloc(w*h)
    for(const p of points) mask[(Math.floor(p/width)-top)*w+p%width-left]=255
    return {...layer,kind:'mask',coverage:mask.toString('base64')}
  })
}

/** Lower a static plate into ordinary editable Living v2 layers. */
export async function importPlate(options) {
  if(!options || typeof options!=='object' || Array.isArray(options) ||
    ![Object.prototype,null].includes(Object.getPrototypeOf(options)) ||
    Reflect.ownKeys(options).some(k=>!['png','id','clocks','colors','size'].includes(k)))
    throw Error('Expected only png, id, clocks, optional colors and size')
  const {png,id,clocks,colors,size}=options
  if(!Array.isArray(clocks) || clocks.length<1 || clocks.length>8) throw Error('Expected 1–8 clock names')
  if(colors!==undefined && (!Number.isInteger(colors) || colors<2 || colors>64))
    throw Error('colors must be an integer from 2 to 64')
  if(size!==undefined && (!Array.isArray(size) || size.length!==2 || !dimension(size[0]) || !dimension(size[1])))
    throw Error('size must be [maxWidth,maxHeight] with integers from 1 to 4096')
  const [maxWidth,maxHeight]=size??[4096,4096]
  const scene=validate({version:2,id,width:1,height:1,clocks:Array.from(clocks,id=>({id})),events:[],layers:[]})
  const image=await readPlate(png)
  const scale=Math.min(1,maxWidth/image.width,maxHeight/image.height)
  const width=Math.max(1,Math.round(image.width*scale)), height=Math.max(1,Math.round(image.height*scale))
  const pixels=width*height
  if(pixels>maxPixels) throw Error('Output exceeds 262144 pixels. Supply a smaller size.')
  const resized=width!==image.width || height!==image.height
  const rgb=resized?resize(image,width,height):image.rgb
  const resizedColors=colorCount(rgb)
  const limit=Math.min(colors??64,Math.floor(MAX_MASK_BYTES/pixels))
  const quantized=resizedColors>limit
  if(quantized && colors===undefined)
    throw Error('Plate has '+resizedColors+' colors. Exact output allows '+limit+'. Supply colors to allow palette reduction.')
  const encoded=quantized?quantize(rgb,limit):rgb
  const layers=paint(encoded,width,height)
  const source=validate({...scene,width,height,layers})
  const maskBytes=layers.reduce((n,l)=>n+(l.kind==='mask'?l.rect[2]*l.rect[3]:0),0)
  const report={
    originalSize:[image.width,image.height],size:[width,height],
    originalColors:resized?colorCount(image.rgb):resizedColors,resizedColors,colors:layers.length,
    resized,quantized,processed:resized || quantized,error:difference(rgb,encoded),
    inputBytes:Buffer.byteLength(png,'base64'),pixels,maskBytes,renderBytes:pixels*layers.length,
    layers:layers.map(l=>l.id)
  }
  return {source,report}
}
