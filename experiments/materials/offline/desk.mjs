// Bundle the same editor and pure data readers that ship on the static site.
// Only built-in sources are inputs. Local drawings and recordings enter later
// through the editor's file inputs and never change this file.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync,mkdirSync,writeFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {gzipSync} from 'node:zlib';
import {swap,moduleBody,drawingParts,tracePart} from './parts.mjs';

const root=new URL('../',import.meta.url);
const text=path=>readFileSync(new URL(path,root),'utf8').replaceAll('\r\n','\n');
const desk=name=>text('studio/'+name);

function program(){
  const example=moduleBody('exampleModule',desk('example.mjs'),['example']);
  const documentModel=moduleBody('modelModule',
    swap(desk('document.mjs'),"import { validateDrawing } from './reader.mjs';",
      'const {validateDrawing}=drawingModule;'),
    ['activeItems','clamp','hasLabel','allItems','nextId','duplicateCue','deleteItem','bounds','move','Journal','previewEdits']);
  const presentation=moduleBody('presentModule',
    swap(desk('present.mjs'),"import {drawScene, validateDrawing} from './reader.mjs';",
      'const {drawScene,validateDrawing}=drawingModule;'),
    ['queueSnapshot','printPages','installPrint','mountReader','exportReader']);
  // exportReader writes two closing tags into the separate reader it creates.
  // Escape only those exact tags inside its template literal.
  const quoted=swap(presentation,'</script>','<\\/script>',2);
  let host=desk('studio.mjs');
  const imports=[
    [' example ','example','exampleModule'],
    [' drawScene, validateDrawing ','reader','drawingModule'],
    [' exportReader, installPrint, queueSnapshot ','present','presentModule'],
    ['\n  Journal, activeItems, bounds, clamp, deleteItem, duplicateCue,\n  hasLabel, move, nextId, previewEdits,\n','document','modelModule']
  ];
  for(const [ids,name,scope] of imports)
    host=swap(host,"import {"+ids+"} from './"+name+".mjs';","const {"+ids+"}="+scope+";");
  host=swap(host,"import('../host/capture.mjs')","Promise.resolve(captureModule)");
  const js=[tracePart(text),...drawingParts(text),example,documentModel,quoted,host].join('\n');
  assert.doesNotMatch(js,/<\/script|^\s*(?:import|export)\s|\b(?:fetch|import|XMLHttpRequest|WebSocket|EventSource|Worker)\s*\(/im);
  return js;
}

export function standaloneDesk(){
  const js=program();
  const hash=createHash('sha256').update(js).digest('base64');
  const css=desk('studio.css');
  assert.doesNotMatch(css,/<\/style|url\(|@import/i);
  let html=desk('index.html');
  html=swap(html,"script-src 'self'","script-src 'sha256-"+hash+"'; connect-src 'none'; object-src 'none'");
  html=swap(html,'<link rel="stylesheet" href="studio.css">','<style>'+css+'</style>');
  html=swap(html,'<script type="module" src="studio.mjs"></script>','');
  html=swap(html,'Phasepaint / Drawing desk','Phasepaint / Offline desk');
  html=swap(html,'<body>','<body><noscript>Enable JavaScript to edit a drawing.</noscript>');
  assert.doesNotMatch(html,/<(?:link|script|iframe)|(?:src|href)\s*=/i);
  const licence=text('../../LICENSE').replaceAll('&','&amp;').replaceAll('<','&lt;');
  return swap(html,'</body>','<template id="software-licence">'+licence+'</template>\n<script type="module">'+js+'</script></body>');
}

if(process.argv[1]===fileURLToPath(import.meta.url)){
  const output=new URL('out/Drawing-desk.html',import.meta.url);
  const html=standaloneDesk();
  mkdirSync(new URL('.',output),{recursive:true});
  writeFileSync(output,html);
  console.log(fileURLToPath(output),Buffer.byteLength(html),'bytes,',gzipSync(html,{level:9}).length,'gzip');
}
