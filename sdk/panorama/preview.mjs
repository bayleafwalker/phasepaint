// Run with Node 24 and Sharp. Save a frame in a separate directory.
import {painting} from './painting.mjs'
import {openPanorama} from './index.mjs'
import sharp from 'sharp'
const [, ,output,sample='0',region='fit']=process.argv
if(!output)throw Error('Usage: node sdk/panorama/preview.mjs image.png [sample] [fit|town|boat]')
const viewport={
  fit:{x:0,y:0,width:68800,height:28800},
  town:{x:44400,y:8880,width:20640,height:8640},
  boat:{x:22240,y:12160,width:13760,height:5760}
}[region]
if(!viewport)throw Error('Unknown view')
const renderer=await openPanorama(painting()).createRenderer()
const raw={width:1720,height:720,channels:4}
const pixels=renderer.draw({viewport,sample:BigInt(sample),outputWidth:raw.width,outputHeight:raw.height})
await sharp(pixels,{raw}).png().toFile(output)
