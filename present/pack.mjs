// Rebuild the same downloads as Export, with no bundler or minifier.
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';
import {resolve,sep} from 'node:path';
import {gzipSync} from 'node:zlib';
import {workshop} from './offline.mjs';
import {standalone,website} from './export.mjs';
import {article} from './read.mjs';
import {report,tick} from './tick.mjs';

const out=process.argv[2]?pathToFileURL(resolve(process.argv[2])+sep):new URL('./out/',import.meta.url);
await mkdir(out,{recursive:true});
const rows=[];
async function emit(name,contents){
  const payload=contents instanceof Blob ? Buffer.from(await contents.arrayBuffer()) : Buffer.from(contents);
  await writeFile(new URL(name,out),payload);
  rows.push({file:name,bytes:payload.length,gzip:name.endsWith('.zip')?null:gzipSync(payload,{level:9}).length});
}
await emit('show.mjs',await readFile(new URL('show.mjs',import.meta.url)));
for(const name of ['lock','mole','post','tick']){
  const source=await readFile(new URL('examples/'+name+'.json',import.meta.url));
  if(name==='tick'&&source.toString()!==JSON.stringify(tick)+'\n')throw Error('Rebuild with node present/tick.mjs');
  const data=JSON.parse(source);
  await emit(name+'.show.json',source);
  await emit(name+'.html',await standalone(data));
  await emit(name+'-figure.html',await standalone(data,{small:true}));
  await emit(name+'.zip',await website(data));
}
const page=article();
if(page!==await readFile(new URL('read.html',import.meta.url),'utf8'))throw Error('Rebuild read.html with node present/read.mjs');
await emit('Hold-the-sea-still.html',page);
const mail=report();
if(mail!==await readFile(new URL('tick.html',import.meta.url),'utf8'))throw Error('Rebuild with node present/tick.mjs');
await emit('220-letters.html',mail);
await emit('Phasepaint-workshop.html',await workshop(url=>readFile(url,'utf8')));
console.table(rows);
