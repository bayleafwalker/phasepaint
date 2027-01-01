import {test} from 'node:test'
import assert from 'node:assert/strict'
import {mkdtemp,rm,writeFile} from 'node:fs/promises'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {pathToFileURL} from 'node:url'
import {chromium} from 'playwright'
import {createHash} from 'node:crypto'
import {render} from '../../experiments/living/render.mjs'
import {lastReach} from './last-reach.mjs'
import {living} from './composition.mjs'
import {nightTrain} from './night-train.mjs'
import {station} from './materials.mjs'
import {player} from './player.mjs'

test('refuse unsafe, unrenderable and unlowered player inputs', async () => {
  await assert.rejects(player(nightTrain()),/version/)
  await assert.rejects(player({...station(),id:'</script><script>alert(1)</script>'}),/slug/)
  await assert.rejects(player({...station(),width:2048,height:2048}),/coverage-mask/)
})

async function pixels(page) {
  return page.locator('canvas').evaluate(canvas => {
    const {width,height} = canvas
    return Array.from(canvas.getContext('2d').getImageData(0,0,width,height).data)
  })
}

async function turn(page,name,fraction) {
  const box = page.getByLabel('Exact turn for '+name)
  await box.fill(fraction)
  await box.press('Enter')
}

test('standalone painting plays offline, exposes owners and independently selects exact turns', async t => {
  const dir = await mkdtemp(join(tmpdir(),'phasepaint-player-'))
  t.after(() => rm(dir,{recursive:true,force:true}))
  const browser = await chromium.launch({executablePath:process.env.CHROME})
  t.after(() => browser.close())
  const page = await browser.newPage({offline:true,serviceWorkers:'block',
    viewport:{width:1280,height:940},reducedMotion:'reduce'})
  page.setDefaultTimeout(60000)
  const requests = [], errors = []
  page.on('request',req => requests.push(req.url()))
  page.on('pageerror',error => errors.push(error.message))
  const url = pathToFileURL(join(dir,'painting.html'))
  async function load(scene) {
    await writeFile(url,await player(scene))
    await page.goto(url.href)
    await page.locator('main:not([hidden]), #error:not([hidden])').waitFor()
    assert.equal(await page.locator('#error').textContent(),'')
    assert.match(await page.locator('#engine').textContent(),/WebAssembly/)
    assert.equal(await page.locator('#toggle').innerText(),'Play')
    const zero=Object.fromEntries(scene.clocks.map(c=>[c.id,[0,1]]))
    assert.deepEqual(await pixels(page), Array.from(render(scene,zero)))
  }

  const train = living(nightTrain())
  await load(train)
  await turn(page,'train','5/12')
  await turn(page,'weather','3/4')
  assert.deepEqual(await pixels(page),Array.from(render(train,{train:[5,12],weather:[3,4]})))
  assert.match(await page.locator('#events').textContent(),/approach/)
  await page.getByLabel('Hold train').check()
  await page.getByLabel('Playback speed').selectOption('2')
  await page.getByRole('slider',{name:'weather'}).press('Home')
  const canvas = page.locator('canvas')
  const box = await canvas.boundingBox()
  await canvas.click({position:{x:box.width*36.5/160,y:box.height*60.5/90}})
  assert.match(await page.locator('output').textContent(),/36, 60.*beam.*train/)
  await canvas.press('ArrowRight')
  assert.match(await page.locator('output').textContent(),/37, 60/)
  await canvas.press('Escape')
  assert.equal(await page.locator('#point').isVisible(),false)
  await page.setViewportSize({width:375,height:760})
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  await canvas.press('Space')
  await page.waitForFunction(() => document.getElementById('phase-1').value !== '0')
  await page.locator('#toggle').click()
  assert.equal(await page.getByLabel('Exact turn for train').inputValue(),'5/12')
  await page.getByRole('slider',{name:'train'}).press('ArrowRight')
  assert.match(await page.locator('#events').textContent(),/passing/)
  await page.locator('#reset').click()
  assert.equal(await page.getByLabel('Hold train').isChecked(),false)

  const halt = station()
  await load(halt)
  await turn(page,'train','1/0')
  assert.match(await page.locator('#error').textContent(),/positive denominator/)
  await turn(page,'train','5/8')
  await turn(page,'weather','5/13')
  assert.equal(await page.locator('#error').isVisible(),false)
  assert.deepEqual(await pixels(page),Array.from(render(halt,{train:[5,8],weather:[5,13]})))
  await turn(page,'weather','1/4294967297')
  assert.match(await page.locator('#engine').textContent(),/JavaScript/)
  assert.deepEqual(await pixels(page),Array.from(render(halt,{train:[5,8],weather:[1,4294967297]})))

  // Use real viewer controls. Steering in reverse order also exercises
  // independently held turns at the wrap from the first to last pose.
  const river=living(lastReach())
  await load(river)
  const seen=new Set()
  for(let i=11;i>=0;i--) {
    await turn(page,'current',i+'/12')
    for(let j=7;j>=0;j--) {
      await turn(page,'boat',j+'/8')
      const expected=render(river,{current:[i,12],boat:[j,8]})
      const sha=await canvas.evaluate(async el=>{
        const rgba=el.getContext('2d').getImageData(0,0,el.width,el.height).data
        const bytes=await crypto.subtle.digest('SHA-256',rgba)
        return Array.from(new Uint8Array(bytes),n=>n.toString(16).padStart(2,'0')).join('')
      })
      assert.equal(sha,createHash('sha256').update(expected).digest('hex'),'River cell '+i+','+j)
      seen.add(sha)
    }
  }
  assert.equal(seen.size,96)
  assert.match(await page.locator('#engine').textContent(),/WebAssembly/)
  // A damaged copy should explain the failure instead of starting animation.
  const source = await player(halt)
  await writeFile(url,source.replace('"version":2','"version":7'))
  await page.goto(url.href)
  await page.locator('#error').waitFor()
  assert.match(await page.locator('#error').innerText(),/Cannot open.*version/)
  assert.equal(await page.locator('main').isVisible(),false)
  assert.deepEqual(requests,[url.href,url.href,url.href,url.href])
  assert.deepEqual(errors,[])
})
