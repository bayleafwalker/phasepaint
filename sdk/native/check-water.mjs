// Give both installed C clients the same complete world and covered water.
import {writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {gzipSync} from 'node:zlib'
import {painting} from '../panorama/painting.mjs'
import {openRegions,packRegions} from '../panorama/regions.mjs'
import {packMedia} from '../media/index.mjs'

const source=painting(),bytes=await packRegions(source)
const reader=await openRegions({length:bytes.length,read:(start,n)=>bytes.subarray(start,start+n)})
const viewport={x:23920,y:18360,width:10240,height:5600}
const {media}=await reader.region({viewport,outputWidth:137,outputHeight:55},{},{portable:true})
const write=(name,data)=>writeFileSync(join(process.argv[2],name),data)
write('water.pp',media)
const payload=media.subarray(Buffer.from(media).readUInt32LE(36))
if(Buffer.from(payload.subarray(0,4)).toString()!=='PV01')throw Error('Expected regional fixture')
write('water.gz',gzipSync(payload))
// Keep the same coverage, forcing the regional header through the
// streaming branch and two additional refills after the last token.
write('water-stream.gz',gzipSync(Buffer.concat([payload,Buffer.alloc(32768,32)])))
write('whole.pp',await packMedia(gzipSync(source)))
write('whole.pn',source)
write('whole.gz',gzipSync(source))
const padded=Buffer.alloc(3*1024*1024,32)
padded.set(source)
write('limit.gz',gzipSync(padded))

// Negative control. Remove only geometry that stays strictly above the
// camera even at its largest vertical path offset. Its image in the water
// should disappear although no directly visible object was removed.
const stripped=JSON.parse(new TextDecoder().decode(source.subarray(4)))
for(const group of stripped[6]){
  const dy=Math.max(...group[2].filter((_,i)=>i%2))
  group[3]=group[3].filter(item=>Math.max(...item.slice(3).filter((_,i)=>!(i%2)))+dy>=viewport.y)
}
stripped[6]=stripped[6].filter(group=>group[3].length)
write('stripped.pn','PN01'+JSON.stringify(stripped))

// Same image, with either one visible shape or 19,999 additional shapes
// outside the requested water crop. Exercise the full record budget.
const field=['Field',68800,28800,24,[],[[0x4788ab,0,0,0,255,-1,0]],
  [[-1,0,[0,0],[[0,0,0,0,68800,28800]]]],null,[]]
write('sparse.pn','PN01'+JSON.stringify(field))
for(let i=1;i<20000;i++)field[6][0][3].push([0,0,i,0,i+1,1])
write('dense.pn','PN01'+JSON.stringify(field))

// Same crop again. Alternate opposite corners so every complete run
// overlaps the camera even though its individual shapes miss it.
for(let i=2;i<20000;i+=2)field[6][0][3][i]=[0,0,60000,27000,60001,27001]
write('scattered.pn','PN01'+JSON.stringify(field))

// Wider than tall, yet the empty strip between the bands is horizontal.
// Picking a split from centre spread alone leaves both boxes over the crop.
for(let i=1;i<20000;i++){
  const x=(i%3)*30000,y=(i&1)*27000
  field[6][0][3][i]=[0,0,x,y,x+1,y+1]
}
write('bands.pn','PN01'+JSON.stringify(field))

// Same camera as the retained water benchmark. Force a new colour
// every sample so a still geometry test cannot sleep through the draw.
const crossingField=shapes=>'PN01'+JSON.stringify(['Crossings',68800,28800,24,
  [['ink',193]],[[0x102030,0xfedcba,0,0,189,0,0]],[[-1,0,[0,0],shapes]],null,[]])
write('comb.pn',crossingField([[0,2,...Array.from({length:64},(_,i)=>
  [23920+157*((i*17)%64),18360+5600*(i%2)]).flat()]]))
write('chips.pn',crossingField(Array.from({length:4096},(_,i)=>{
  const x=23920+160*(i%64),y=18360+80*(i>>6)
  return [0,2,x,y,x+80,y+20,x+120,y]
})))
