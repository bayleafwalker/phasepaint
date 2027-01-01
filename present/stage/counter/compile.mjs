import {writeFileSync} from 'node:fs'
import {compilePainting,transport} from '../compile.mjs'
import {painting} from './scene.mjs'
import {bind} from './bind.mjs'

const source=painting(bind())
const plain=compilePainting(source)
const pack=transport(plain)
console.log(source.scene.layers.length,'layers in',plain.length,'bytes, published in',pack.length)
writeFileSync(new URL('which-letter.qfp.gz',import.meta.url),pack)
