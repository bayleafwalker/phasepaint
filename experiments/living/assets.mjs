import {createHash} from 'node:crypto'
import {readFile,writeFile,stat} from 'node:fs/promises'
import {resolve} from 'node:path'
import {fileURLToPath} from 'node:url'
import {indexed} from './materials.mjs'
import {validate} from './validate.mjs'

const sha=bytes=>createHash('sha256').update(bytes).digest('hex')
const hex=rgb=>'#'+Buffer.from(rgb.slice(0,3)).toString('hex')

// Pack rows into a single high-bit-first stream, including non-byte-aligned rows.
export function encodeMask(mask){
  const packed=Buffer.alloc(Math.ceil(mask.length/8))
  for(let i=0;i<mask.length;i++){
    if(mask[i]!==0&&mask[i]!==255)throw Error('Nonbinary coverage')
    if(mask[i])packed[i>>3]|=128>>(i&7)
  }
  return packed
}
export function decodeMask(packed,pixels){
  if(!Number.isSafeInteger(pixels)||pixels<1||pixels>4194304||
    packed.length!==Math.ceil(pixels/8))throw Error('Invalid mask dimensions')
  if(pixels%8&&packed.at(-1)&((1<<(8-pixels%8))-1))throw Error('Nonzero mask padding')
  const mask=new Uint8Array(pixels)
  for(let i=0;i<pixels;i++)mask[i]=packed[i>>3]&(128>>(i&7))?255:0
  return mask
}
export function inspectPlate(image){
  const {colors,masks}=indexed(image)
  return {version:1,width:image.width,height:image.height,rgbaSha256:sha(image.data),
    materials:masks.map((mask,bank)=>{
      const data=encodeMask(mask)
      return {id:'ink-'+bank,bank,color:hex(colors[bank]),pixels:mask.reduce((n,x)=>n+(x>0),0),
        sha256:sha(data),mask:data.toString('base64')}
    })}
}
export function verifyPlate(image,report){
  if(JSON.stringify(inspectPlate(image))!==JSON.stringify(report))throw Error('Plate or material mismatch')
}
// Merge equal horizontal runs on successive rows. Emit ordinary plate layers
// beneath all authored marks. Never quantize or coerce an over-budget plate.
export function importPlate(scene,image,masked=false){
  validate(scene)
  if(scene.width!==image.width||scene.height!==image.height)throw Error('Plate dimensions differ')
  const base=scene.layers[0]
  if(base?.kind!=='plate'||base.rect.join()!==[0,0,image.width,image.height].join())throw Error('Full base plate required')
  const {colors,masks}=indexed(image)
  const {data,width,height}=image
  const layers=[{...base,color:hex(colors[0])}]
  if(masked){
    for(let i=1;i<masks.length;i++){
      const mask=masks[i]
      let left=width,top=height,right=0,bottom=0
      for(let j=0;j<mask.length;j++)if(mask[j]){
        const x=j%width,y=Math.floor(j/width)
        left=Math.min(x,left);top=Math.min(y,top)
        right=Math.max(x+1,right);bottom=Math.max(y+1,bottom)
      }
      const crop=Buffer.alloc((right-left)*(bottom-top))
      for(let y=top;y<bottom;y++)
        crop.set(mask.subarray(y*width+left,y*width+right),(y-top)*(right-left))
      layers.push({id:'plate-ink-'+i,kind:'mask',color:hex(colors[i]),
        rect:[left,top,right-left,bottom-top],coverage:crop.toString('base64')})
    }
    const result=validate({...scene,layers:[...layers,...scene.layers.slice(1)]})
    if(Buffer.byteLength(JSON.stringify(result))>1048400)throw Error('Masked plate exceeds bundle budget')
    return result
  }
  let previous=new Map()
  for(let y=0;y<height;y++){
    const current=new Map()
    for(let x=0;x<width;){
      const offset=4*(y*width+x)
      let end=x+1
      while(end<width){
        const i=4*(y*width+end)
        if(data[i]!==data[offset]||data[i+1]!==data[offset+1]||data[i+2]!==data[offset+2])break
        end++
      }
      const color=hex(data.subarray(offset,offset+3))
      if(color!==layers[0].color){
        const key=[x,end,color].join()
        let run=previous.get(key)
        if(run)run.rect[3]++
        else{
          if(layers.length+scene.layers.length>64)throw Error('Plate exceeds 64-layer budget')
          run={id:'plate-run-'+layers.length,kind:'plate',color,rect:[x,y,end-x,1]}
          layers.push(run)
        }
        current.set(key,run)
      }
      x=end
    }
    previous=current
  }
  return validate({...scene,layers:[...layers,...scene.layers.slice(1)]})
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  const [png,report,source,out,mode]=process.argv.slice(2)
  if(!report||!!source!==!!out)throw Error('Use PLATE.png REPORT.json [SCENE.json OUT.json]')
  const sharp=(await import('sharp')).default
  const {data,info}=await sharp(png,{limitInputPixels:4194304}).ensureAlpha().toColourspace('srgb').raw().toBuffer({resolveWithObject:true})
  const image={width:info.width,height:info.height,data}
  const assets=inspectPlate(image)
  if(source){
    if((await stat(source)).size>1048576)throw Error('Source exceeds 1 MiB')
    const scene=importPlate(JSON.parse(await readFile(source,'utf8')),image,mode==='--masks')
    await writeFile(out,JSON.stringify(scene)+'\n',{flag:'wx'})
  }
  await writeFile(report,JSON.stringify(assets,null,2)+'\n',{flag:'wx'})
}
