import {readFile} from 'node:fs/promises'
import {browserCode} from './browser-code.mjs'
import {safeJson} from '../../present/stage/shell.mjs'
import {validate} from '../../experiments/living/validate.mjs'

const read = file => readFile(new URL(file,import.meta.url),'utf8')
async function resources() {
  const [html,script,wasm,license,blood] = await Promise.all([
    read('player.html'),
    browserCode('player-view.mjs'),
    readFile(new URL('../../experiments/living/lifeblood/life.wasm',import.meta.url)),
    read('../../LICENSE'),read('../../BLOOD-LICENSE.txt')
  ])
  return {html,script,wasm:wasm.toString('base64'),license:license+'\n'+blood}
}

let reader
// The edition contains only lowered painting data and trusted reader resources.
// Validate the actual serialized scene, independent of concurrent project edits.
export async function player(scene) {
  const data = safeJson(scene)
  const copy = validate(JSON.parse(data))
  if (copy.version !== 2) throw Error('Player needs a Living v2 painting')
  if (copy.width*copy.height*copy.layers.length > 16_000_000)
    throw Error('Player exceeds the Living coverage-mask budget')
  const {html,script,wasm,license} = await (reader ??= resources())
  return html.replace('<!-- reader -->', () =>
    '<script type="application/json" id="scene">'+data+'</script>\n'+
    '<script type="application/json" id="runtime">'+safeJson({wasm,license})+'</script>\n'+
    '<script>'+script+'</script>')
}
