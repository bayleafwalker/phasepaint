// Export the existing Glasswater artwork as separate authoring planes.
import {mkdirSync} from 'node:fs'
import {join} from 'node:path'
import {execFileSync} from 'node:child_process'
import {fileURLToPath} from 'node:url'
import sharp from 'sharp'
import {glasswater} from '../../experiments/living/crossing/glasswater.mjs'
import {prepare,renderValidated} from '../../experiments/living/render.mjs'

const folder=process.argv[2]
if(!folder)throw Error('Use node studio/maps/inlet.mjs NEW_FOLDER')
mkdirSync(folder)
const scene=prepare(glasswater())
const {width,height}=scene
const at={boat:[1,4],glint:[0,1],flight:[1,4]}
async function save(name,include){
  const pixels=new Uint8ClampedArray(width*height*4)
  for(const layer of scene.layers.filter(include)){
    const rgba=renderValidated(scene,at,layer.id)
    for(let i=0;i<rgba.length;i+=4)if(rgba[i+3])pixels.set(rgba.subarray(i,i+4),i)
  }
  await sharp(Buffer.from(pixels),{raw:{width,height,channels:4}}).png().toFile(join(folder,name+'.png'))
}
await save('inlet',l=>!l.clock||l.clock==='glint')
await save('wing',l=>l.id==='egret'||l.id.startsWith('bill-'))
await save('bank',l=>l.id.startsWith('gate-'))
execFileSync(process.env.PY||'python3',['-B',fileURLToPath(new URL('inlet.py',import.meta.url)),folder],{stdio:'inherit'})
