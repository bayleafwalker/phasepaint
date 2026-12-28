// Feed the reference JS renderer to the installed native binary. Both read
// the same scene scores. PNG decoding, blitting, blending, JS runtimes and
// palette backends are independent. Bound memory by waiting for each write.
const fs = require('node:fs')
const {spawn} = require('node:child_process')
const {once} = require('node:events')
const sharp = require('sharp')
const assert = require('node:assert/strict')
const width = 1720, height = 720

class ImageData {
  constructor(data, width, height) { Object.assign(this, {data, width, height}) }
}

const scripts = ['wasm.js', 'scenes.js', 'palette.js', 'scene.js'].map(file => fs.readFileSync(file, 'utf8'))
const {compile, scenes} = new Function('ImageData', scripts.join('\n') + '\nreturn {compile, scenes}')(ImageData)

function context(bytes) {
  function rows(x, y, w, h, visit) {
    assert(x >= 0 && y >= 0 && x + w <= width && y + h <= height)
    for (let j = 0; j < h; ++j) visit(((y+j)*width+x)*4, j*w*4, w*4)
  }
  return {
    getImageData(x,y,w,h) {
      const data = new Uint8ClampedArray(w*h*4)
      rows(x,y,w,h,(i,j,n) => data.set(bytes.subarray(i,i+n),j))
      return new ImageData(data,w,h)
    },
    putImageData({data,width:w,height:h},x,y) {
      rows(x,y,w,h,(i,j,n) => bytes.set(data.subarray(j,j+n),i))
    },
    fillRect(x,y,w,h) {
      const color = Buffer.from(this.fillStyle.slice(1)+'ff','hex')
      rows(x,y,w,h,(i,j,n) => bytes.fill(color,i,i+n))
    }
  }
}

async function compare(id, inject) {
  const bytes = await sharp(id+'.png').ensureAlpha().raw().toBuffer()
  assert.equal(bytes.length, width*height*4)
  const draw = compile(context(bytes),id,{name:'js'})
  const child = spawn(process.argv[2] || 'phasepaint', ['--compare',id],
    {stdio:['pipe','inherit','inherit']})
  const done = once(child, 'close')
  child.stdin.on('error', () => {}) // A failed comparison closes the pipe.
  for (let tick = 0; tick < 384; ++tick) {
    draw(tick)
    if (inject && tick === 1) bytes[0] ^= 1
    const err = await new Promise(resolve => child.stdin.write(bytes,resolve))
    if (err) break
  }
  child.stdin.end()
  const [status] = await done
  assert.equal(status,0)
}

;(async () => {
  for (const {id} of scenes) await compare(id, process.argv.includes('--inject-fault'))
})()
