import {fileURLToPath} from 'node:url'

// Bundle only trusted modules into the two offline readers. Project
// material enters through a separate JSON value or a pinned tool result.
export async function browserCode(entry,globalName) {
  const {build}=await import('esbuild')
  const code=await build({entryPoints:[fileURLToPath(new URL(entry,import.meta.url))],
    platform:'browser',format:'iife',globalName,bundle:true,target:'es2022',minify:true,write:false})
  const script=code.outputFiles[0].text
  if(/<\/script/i.test(script)) throw Error('Invalid offline reader script')
  return script
}
