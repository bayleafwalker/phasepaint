import { readFile } from 'node:fs/promises';
import { gzipSync } from 'node:zlib';
import { example } from './example.mjs';
import { exportReader } from './present.mjs';

const editor=['index.html','studio.css','studio.mjs','document.mjs','present.mjs','reader.mjs','example.mjs'];
const addOn=['../host/capture.mjs','../host/signals.mjs','../recording/trace.mjs'];
const reader=['reader.html','open.mjs','present.mjs','reader.mjs','example.mjs'];
const read=files=>Promise.all(files.map(f=>readFile(new URL(f,import.meta.url))));
function bytes(label,files){
  const raw=files.reduce((n,f)=>n+Buffer.byteLength(f),0);
  const gzip=files.reduce((n,f)=>n+gzipSync(f,{level:9}).length,0);
  console.log([label,files.length,raw,gzip].join('\t'));
}
console.log('Asset\tFiles\tBytes\tGzip');
bytes('Shared renderer',await read(['reader.mjs']));
bytes('Drawing JSON',[JSON.stringify(example)]);
bytes('Standalone HTML',[exportReader(example,'normal')]);
bytes('Reader with example',await read(reader));
bytes('Desk without the optional modules',await read(editor));
bytes('Desk with recording support',await read([...editor,...addOn]));
