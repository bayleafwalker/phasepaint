const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { chromium } = require('playwright')
const { mix32 } = require('./mix.mjs')

const COUNT = 2_097_152
const WIDTH = 2048
const HEIGHT = COUNT / WIDTH
const BASE = 0x1234
const wasmFiles = [path.resolve(process.argv[2],'blood.wasm'), path.resolve(process.argv[2],'rust.wasm')]

;(async () => {
  const instances = process.argv.includes('--shader-only') ? [] : await Promise.all(wasmFiles.map(async file => {
    const bytes = fs.readFileSync(file)
    const { instance } = await WebAssembly.instantiate(bytes, {})
    assert.equal(typeof instance.exports.mix32, 'function', `${file} must export mix32; rebuild with mix.sh`)
    return instance.exports.mix32
  }))
  const browser = await chromium.launch({ executablePath: process.env.CHROME, args: ['--enable-gpu', '--use-angle=gl', '--ozone-platform=wayland'] })
  try {
    const page = await browser.newPage()
    const packed = await page.evaluate(({ width, height, base, fs }) => {
      const canvas = document.createElement('canvas')
      canvas.width = width; canvas.height = height
      const gl = canvas.getContext('webgl2', { preserveDrawingBuffer: true })
      if (!gl) throw Error('WebGL2 unavailable')
      const vs = `#version 300 es\nvoid main(){ vec2 p=vec2((gl_VertexID<<1)&2,gl_VertexID&2); gl_Position=vec4(p*2.0-1.0,0,1); }`
      const shader = (type, source) => { const s=gl.createShader(type); gl.shaderSource(s,source); gl.compileShader(s); if(!gl.getShaderParameter(s,gl.COMPILE_STATUS))throw Error(gl.getShaderInfoLog(s)); return s }
      const program=gl.createProgram(); gl.attachShader(program,shader(gl.VERTEX_SHADER,vs)); gl.attachShader(program,shader(gl.FRAGMENT_SHADER,fs)); gl.linkProgram(program)
      if(!gl.getProgramParameter(program,gl.LINK_STATUS))throw Error(gl.getProgramInfoLog(program))
      gl.useProgram(program); gl.uniform1ui(gl.getUniformLocation(program,'seedBase'),base); gl.viewport(0,0,width,height); gl.drawArrays(gl.TRIANGLES,0,3)
      const out=new Uint8Array(width*height*4); gl.readPixels(0,0,width,height,gl.RGBA,gl.UNSIGNED_BYTE,out); let binary=''; for(let i=0;i<out.length;i+=65536) binary+=String.fromCharCode(...out.subarray(i,Math.min(i+65536,out.length))); return btoa(binary)
    }, { width: WIDTH, height: HEIGHT, base: BASE, fs: fs.readFileSync(path.join(__dirname,'mix.glsl'),'utf8') })
    const pixels = Buffer.from(packed, 'base64')
    assert.equal(pixels.length, COUNT * 4)
    for (let i=0; i<COUNT; i++) {
      const a=(i+BASE)>>>0, b=(0xa5a5f00d ^ Math.imul(i,0x85ebca6b))>>>0
      const expected=(mix32(a,b)^(process.argv.includes("--inject")&&i===57?1:0))>>>0
      const at=i*4, actual=(pixels[at] | pixels[at+1]<<8 | pixels[at+2]<<16 | pixels[at+3]<<24)>>>0
      if(actual!==expected)throw Error(`GLSL mismatch at seed ${i}: ${actual} != ${expected}`)
      for(let j=0;j<instances.length;j++) {
        const got=instances[j](a,b)>>>0
        if(got!==expected)throw Error(`${j?'Rust':'Blood'} mismatch at seed ${i}: ${got} != ${expected}`)
      }
    }
    console.log(`${instances.length ? 'JS, Blood Wasm, Rust Wasm and GLSL WebGL2' : 'JS and GLSL WebGL2'} matched for ${COUNT.toLocaleString()} input pairs.`)
  } finally { await browser.close() }
})().catch(error=>{console.error(error);process.exitCode=1})
