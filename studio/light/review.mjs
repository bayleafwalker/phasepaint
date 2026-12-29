// Rebuild a visual review of the shipped lighting with the actual PNG writer.
import {readFile,mkdir,writeFile} from 'node:fs/promises'
import {join} from 'node:path'
import sharp from 'sharp'
import {demo,open,resolve,unpack} from './light.mjs'
import {png,compress} from './output.mjs'

const dir=process.argv[2]
if (!dir) throw Error('Supply a fresh output directory')
await mkdir(dir)
const read=path=>readFile(new URL('../../experiments/living/'+path,import.meta.url))
const source=JSON.parse(await read('collection.living')).entries.find(x=>x.scene.id==='north-mole').scene
const pack=await open(await read('lifeblood/life.wasm'),
  await unpack(new Blob([await read('lifeblood/programs/north-mole.qfp.gz')])))
const p=demo(pack,source.layers.map(x=>x.id))
const owners=pack.owners(0)
const table=resolve(pack,p)
await writeFile(join(dir,'painting.light.json'),JSON.stringify(p))
await writeFile(join(dir,'lit.qfp.gz'),new Uint8Array(await compress(pack.bake(table))))
for (const mode of ['srgb','p3','hdr']) {
  const blob=await png(pack,owners,table,mode)
  await writeFile(join(dir,mode+'.png'),new Uint8Array(await blob.arrayBuffer()))
}
const panels=[]
for (const [row,weather] of ['clear','rain','fog'].entries()) {
  for (const [column,minute] of [1439,0,390,810,1080,1150].entries()) {
    const palette=resolve(pack,{...p,weather,minute})
    const blob=await png(pack,owners,palette,'srgb')
    panels.push({input:Buffer.from(await blob.arrayBuffer()),top:row*49,left:column*97})
  }
}
const sheet=await sharp({create:{width:581,height:146,channels:3,background:'#131722'}})
  .composite(panels).png().toBuffer()
await sharp(sheet).resize(1162,292,{kernel:'nearest'}).toFile(join(dir,'sheet.png'))
console.log(pack.digest,dir)
