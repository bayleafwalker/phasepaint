// The same scene compiler runs in QuickJS. Only these packaged, installed scripts
// are evaluated. There is no DOM, file API, socket API, plugin or event loop.
class ImageData {
  constructor(data, width, height = data.length / (4 * width)) {
    if (!(data instanceof Uint8ClampedArray) || data.byteOffset ||
        data.byteLength !== data.buffer.byteLength ||
        !Number.isInteger(width) || !Number.isInteger(height) ||
        width <= 0 || height <= 0 || data.length !== width * height * 4)
      throw Error("Invalid image")
    Object.assign(this, {data, width, height})
  }
}

const surface = {
  fillStyle: '#000000',
  getImageData(x, y, w, h) {
    const data = new Uint8ClampedArray(w * h * 4)
    transfer(data.buffer, x, y, w, h, -2)
    return new ImageData(data, w, h)
  },
  putImageData(image, x, y) {
    transfer(image.data.buffer, x, y, image.width, image.height, -1)
  },
  blend(image, x, y, alpha) {
    transfer(image.data.buffer, x, y, image.width, image.height, alpha)
  },
  fillRect(x, y, w, h) {
    if (!/^#[a-fA-F0-9]{6}$/.test(this.fillStyle)) throw Error('Expected #rrggbb')
    fill(x, y, w, h, parseInt(this.fillStyle.slice(1), 16))
  }
}

bind = (_, patches) => {
  for (const patch of patches) {
    const arrays = patch.buffers.map(v => {
      if (!(v instanceof Uint32Array) || v.byteOffset || v.byteLength !== v.buffer.byteLength)
        throw Error('Expected whole word arrays')
      return v.buffer
    })
    if (new Set(arrays).size !== 4) throw Error('Aliased palette arrays')
    patch.run = step => cycle(...arrays, step & 15)
  }
}

let active = 0, render
function selectScene(id, delta) {
  active = id ? scenes.findIndex(s => s.id === id) :
    (active + delta + scenes.length) % scenes.length
  if (active < 0) throw Error('Unknown scene ' + id)
  const scene = scenes[active]
  readPlate(scene.id)
  render = compile(surface, scene.id, {name:'native'})
  return scene.title
}
function frame(tick) { render(tick) }

function sceneCount() { return scenes.length }
function checkHost() {
  const sprite = new ImageData(new Uint8ClampedArray([0,0,0,0, 0,100,255,128]), 2)
  surface.fillStyle = '#ff0000'
  surface.fillRect(0, 0, 2, 1)
  surface.blend(sprite, -1, 0, 128)
  const got = surface.getImageData(0, 0, 2, 1)
  if (got.data.join() !== '191,25,64,255,255,0,0,255') throw Error('Clipped blend')
  surface.putImageData(got, 1719, 719)
  if (surface.getImageData(1719, 719, 1, 1).data.join() !== '191,25,64,255')
    throw Error('Clipped copy')
}
