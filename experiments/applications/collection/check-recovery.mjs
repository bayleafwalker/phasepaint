// Compare the saved pose and a long seek against a fresh native render.
// Run only on a trusted local restore.
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {readFileSync,mkdtempSync,rmSync} from 'node:fs'
import {join,resolve} from 'node:path'
import {tmpdir} from 'node:os'
import {pathToFileURL,fileURLToPath} from 'node:url'
import {chromium} from 'playwright'
import {readShot} from '../../../studio/spatial/shots.mjs'

const root=resolve(process.argv[2]),camera=join(root,'camera'),shot=join(root,'work/camera/shot.json')
const spec=JSON.parse(readFileSync(join(camera,'camera.json')))
const {line,at}=await readShot(readFileSync(shot,'utf8'),spec)
const native=fileURLToPath(new URL('../../../studio/spatial/shot-frame.mjs',import.meta.url))
const browser=await chromium.launch({executablePath:process.env.CHROME})
const tmp=mkdtempSync(join(tmpdir(),'phasepaint-reopen-'))
try{
  const tab=await browser.newPage({offline:true})
  const errors=[]
  tab.on('pageerror',e=>errors.push(e.message))
  tab.setDefaultTimeout(10000)
  await tab.goto(pathToFileURL(join(camera,'index.html')).href)
  await tab.waitForFunction(()=>!document.querySelector('fieldset').disabled)
  await tab.locator('#director summary').click()
  await tab.locator('#shotFile').setInputFiles(shot)
  await tab.waitForFunction(()=>document.querySelector('#shotNote').textContent.includes('Loaded'))
  for(const [i,t] of [at,0,line.total-1,BigInt(line.total)*10n**20n+BigInt(at)].entries()){
    if(i){
      await tab.locator('#elapsed').fill(String(t))
      await tab.locator('#goTime').click()
    }
    const rgb=await tab.locator('#view').evaluate(c=>{
      const rgba=c.getContext('2d').getImageData(0,0,c.width,c.height).data
      const data=new Uint8Array(c.width*c.height*3)
      for(let j=0,k=0;j<rgba.length;j++)if(j%4!==3)data[k++]=rgba[j]
      return data.toBase64()
    })
    const ppm=join(tmp,i+'.ppm')
    execFileSync(process.execPath,[native,camera,shot,String(t),ppm])
    assert(Buffer.from(rgb,'base64').equals(readFileSync(ppm).subarray(-3*spec.width*spec.height)),'RGB mismatch at '+t)
  }
  assert.deepEqual(errors,[])
  console.log('Restored offline shot and native Blood agree at saved time, start, end and distant seek')
}finally{
  await browser.close()
  rmSync(tmp,{recursive:true,force:true})
}
