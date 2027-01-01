#!/usr/bin/env node
import {readFileSync} from 'node:fs'
import {run,schemas} from './index.mjs'

const [, ,tool,input='{}',flag]=process.argv
try {
  if(!tool||tool==='--help') console.log(JSON.stringify(schemas,null,2))
  else {
    const result=await run(tool,JSON.parse(input==='-'?readFileSync(0,'utf8'):input))
    if(flag==='--binary') {
      const data=result.image?.data??result.data
      if(!data) throw Error('Use --binary with an image, portable or player export')
      process.stdout.write(Buffer.from(data,'base64'))
    } else console.log(JSON.stringify(result))
  }
} catch(error) {
  console.error(error.message)
  process.exitCode=1
}
