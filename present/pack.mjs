// Rebuild the same downloads as Export, with no bundler or minifier.
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {gzipSync} from 'node:zlib';
import {workshop} from './offline.mjs';
import {standalone,website} from './export.mjs';

const out=new URL('./out/',import.meta.url);
await mkdir(out,{recursive:true});
const rows=[];
async function emit(name,contents){
  const payload=contents instanceof Blob ? Buffer.from(await contents.arrayBuffer()) : Buffer.from(contents);
  await writeFile(new URL(name,out),payload);
  rows.push({file:name,bytes:payload.length,gzip:name.endsWith('.zip')?null:gzipSync(payload,{level:9}).length});
}
await emit('show.mjs',await readFile(new URL('show.mjs',import.meta.url)));
for(const name of ['lock','mole','post']){
  const source=await readFile(new URL('examples/'+name+'.json',import.meta.url));
  const data=JSON.parse(source);
  await emit(name+'.show.json',source);
  await emit(name+'.html',await standalone(data));
  await emit(name+'-figure.html',await standalone(data,{small:true}));
  await emit(name+'.zip',await website(data));
}
await emit('Hold-the-sea-still.html',await readFile(new URL('read.html',import.meta.url)));
await emit('Phasepaint-workshop.html',await workshop(url=>readFile(url,'utf8')));
console.table(rows);
