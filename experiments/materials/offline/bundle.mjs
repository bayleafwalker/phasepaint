// Adapt only the expected interfaces of this publication. Unknown import sites,
// new asset requests and changed seams stop the build instead of going online.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { fileURLToPath } from 'node:url';

function inputs(source) {
  const bytes=path=>readFileSync(new URL(path,source));
  const text=path=>bytes(path).toString('utf8').replaceAll('\r\n','\n');
  return {bytes,text};
}
const outDir=new URL('out/',import.meta.url);
export const output=new URL('Letters-after-dark.html',outDir);

function swap(s,needle,value,n=1) {
  const parts=s.split(needle);
  assert.equal(parts.length,n+1,'Changed host fragment: '+needle);
  return parts.join(value);
}

function cut(s,left,right,replacement='') {
  const start=s.indexOf(left), end=s.indexOf(right,start+left.length);
  assert.ok(start>=0 && end>start && s.lastIndexOf(left)===start && s.lastIndexOf(right)===end,
    'Changed host block: '+left+' … '+right);
  return s.slice(0,start)+replacement+s.slice(end);
}

function moduleBody(name,body,exports) {
  const seen=[];
  body=body.replace(/^export ((?:async )?(?:class|function|const) (\w+))/gm,(_,declaration,id)=>{
    seen.push(id);
    return declaration;
  });
  assert.deepEqual(seen,exports,'Review exports in '+name);
  return 'const '+name+'=(()=>{\n'+body+'\nreturn {'+seen.join(',')+'};\n})();\n';
}

function assets({bytes,text}) {
  const files={};
  function add(path) {
    const key=new URL(path,'file:///materials/').href;
    const input=bytes(path);
    // Leave the recordings readable even without DecompressionStream.
    const wrap=path.endsWith('.wasm');
    files[key]=[wrap,(wrap?gzipSync(input,{level:9}):input).toString('base64')];
  }
  const score=JSON.parse(text('runs/views.json'));
  add('runs/views.json');
  for(const name of new Set(score.cues.map(c=>c.run))) {
    assert.match(name,/^[a-z][a-z0-9-]{0,47}$/);
    add('runs/'+name+'.frames');
  }
  for(const name of ['lifeblood/life.wasm','ferry/last-ferry.qfp.gz',
      'lifeblood/programs/north-mole.qfp.gz','lifeblood/programs/reed-light.qfp.gz']){
    add('../living/'+name);
  }
  // file:/// keys label an in-memory table. No request goes to the filesystem.
  return `const files=${JSON.stringify(files)};
function embedded(url) {
  if (!Object.hasOwn(files,url.href)) throw Error('Asset not in this edition');
  const [wrapped,data]=files[url.href];
  const body=Uint8Array.from(atob(data),c=>c.charCodeAt(0));
  const result=new Response(body);
  return wrapped ? new Response(result.body.pipeThrough(new DecompressionStream('gzip'))) : result;
}\n`;
}

function painting(text) {
  let s=text('host/paint.mjs');
  s=swap(s,"import { openProgram } from '../../living/lifeblood/program.mjs';","const {openProgram}=program;");
  s=swap(s,'const response=await fetch(url);','const response=embedded(url);');
  s=cut(s,"  if (id==='talvisatama'||id==='kipinakoski') {","  if(!names.has(id))");
  s=swap(s,'import.meta.url',"'file:///materials/host/paint.mjs'",2);
  return moduleBody('paint',s,['picture','paintSurface']);
}

function queue(text) {
  let s=text('host/figure.mjs');
  s=swap(s,"import {read} from '../recording/trace.mjs';",'const {read}=traceModule;');
  s=swap(s,"import {Clock, cueFor, checkScore} from './time.mjs';",'const {Clock,cueFor,checkScore}=timing;');
  const css=text('host/figure.css');
  assert.doesNotMatch(css,/<\/style|url\(|@import/i);
  s=swap(s,"const sheet=new URL('./figure.css',import.meta.url).href;",'const sheet='+JSON.stringify(css)+';');
  s=swap(s,'<link rel="stylesheet" href="${sheet}">','<style>${sheet}</style>');
  s=swap(s,'new URL(src,document.baseURI)',"new URL(src,'file:///materials/')");
  s=swap(s,'url.origin!==location.origin',"url.protocol!=='file:'||url.host");
  s=swap(s,"const response=await fetch(url,{mode:'same-origin',redirect:'error'});",'const response=embedded(url);');
  return moduleBody('figureModule',s,['bytes','publication','checkedRow']);
}

function host(text) {
  let s=text('host/talk.mjs');
  s=swap(s,"import {publication,bytes} from './figure.mjs';",'const {publication}=figureModule;');
  s=swap(s,"import {Clock} from './time.mjs';",'const {Clock}=timing;');
  s=swap(s,"import {paintSurface,picture} from './paint.mjs';",'const {paintSurface,picture}=paint;');
  s=swap(s,"  $('open').href='figure.html#'+cue.id;",'');
  s=swap(s,"import('./sheets.mjs')",'Promise.resolve(sheetsModule)');
  s=swap(s,"saved??{drawing:JSON.parse(decode(await bytes(new URL('studio/drawing.json',document.baseURI),2000000)))}","saved");
  s=swap(s,"template??decode(await bytes(new URL('Letters-after-dark.html',document.baseURI),4000000))","template");
  // Keep the room manifest, station and optional painting packs entirely out.
  s=swap(s,"const {paintings}=await (await fetch('room.json')).json();",
    "const paintings=[{id:'north-mole',title:'North Mole'},{id:'reed-light',title:'Reed Light'}];");
  s=swap(s,'Loading all views…','Checking recordings…');
  s=swap(s,'All views ready in this tab','All recordings verified');
  s=swap(s,'A view is missing. Retry','Check failed. Retry');
  s=swap(s,'The talk could not open. Check the recording files.','Could not open the embedded recording.');
  return s;
}

function assemble(files) {
  const {text}=files;
  const trace=cut(text('recording/trace.mjs'),'export function record(','export function read(');
  const code=[
    assets(files),
    moduleBody('timing',text('host/time.mjs'),['Clock','timeAt','cueFor','checkScore']),
    moduleBody('traceModule',trace,['read']),
    moduleBody('program',text('../living/lifeblood/program.mjs'),['openProgram']),
    moduleBody('drawingModule',text('studio/reader.mjs'),['validateDrawing','drawScene']),
    moduleBody('signalModule',text('host/signals.mjs'),['queueSignals']),
    moduleBody('captureModule',swap(swap(text('host/capture.mjs'),
      "import {read} from '../recording/trace.mjs';","const {read}=traceModule;"),
      "import {queueSignals} from './signals.mjs';","const {queueSignals}=signalModule;"),
      ['asBase64','makeCapture','openCapture']),
    moduleBody('sheetsModule',swap(swap(swap(text('host/sheets.mjs'),
      "import {makeCapture,asBase64} from './capture.mjs';","const {makeCapture,asBase64}=captureModule;"),
      "import {validateDrawing,drawScene} from '../studio/reader.mjs';","const {validateDrawing,drawScene}=drawingModule;"),
      "import {queueSignals} from './signals.mjs';","const {queueSignals}=signalModule;"),['sheets']),
    painting(text),queue(text),host(text),
  ].join('\n');
  assert.doesNotMatch(code,/<\/script|\b(?:fetch|import|export|XMLHttpRequest|WebSocket|EventSource)\b|\b(?:talvisatama|kipinakoski)\b/i);
  return code;
}

export function build(source=new URL('../dist/materials/',import.meta.url)) {
  const files=inputs(source);
  const {text}=files;
  const script=assemble(files);
  const hash=createHash('sha256').update(script).digest('base64');
  const policy="default-src 'none'; script-src 'sha256-"+hash+"' 'wasm-unsafe-eval'; style-src 'unsafe-inline'; connect-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'";
  const css=text('host/edition.css');
  assert.doesNotMatch(css,/<\/style|url\(|@import/i);
  const notices=['../LICENSE','../BLOOD-LICENSE.txt'].map(text).join('\n').replaceAll('&','&amp;').replaceAll('<','&lt;');
  let s=text('index.html');
  s=cut(s,'<meta http-equiv="Content-Security-Policy"','<meta charset=',
    '<meta http-equiv="Content-Security-Policy" content="'+policy+'">\n');
  s=swap(s,'<link rel="stylesheet" href="host/edition.css">',
    '<style>'+css+'\n.licences{font-size:.82rem;color:var(--muted);margin-top:1.4rem}.licences summary{cursor:pointer}.licences pre{white-space:pre-wrap;overflow-wrap:anywhere}header .stamp{color:var(--muted)}</style>');
  s=swap(s,'<script type="module" src="host/talk.mjs"></script>','');
  s=cut(s,'<header>','</header>','<header><span class="brand">Phasepaint</span><span class="stamp">Offline talk · Three paintings</span>');
  s=swap(s,'<a id="open" href="figure.html">Open figure ↗</a>','');
  s=swap(s,'Prepare for offline presentation','Check all recordings');
  s=cut(s,'<a href="https://kotona.app/notes/what-keeps-moving-when-the-slide-changes/">','</footer>');
  s=swap(s,'</main>', '<details class="licences"><summary>Software licences</summary><pre>'+notices+'</pre></details></main>');
  s=swap(s,'<body>','<body><noscript>Enable JavaScript to play this offline talk.</noscript>');
  assert.doesNotMatch(s,/<(?:link|script|a\s)|(?:src|href)\s*=/i);
  const data=Buffer.from(JSON.stringify({drawing:JSON.parse(text('studio/drawing.json'))})).toString('base64');
  return swap(s,'</body>','<div id="material-data" hidden>'+data+'</div><script type="module">'+script+'</script></body>');
}

if (process.argv[1]===fileURLToPath(import.meta.url)) {
  const html=build();
  mkdirSync(outDir,{recursive:true});
  writeFileSync(output,html);
  console.log(fileURLToPath(output),Buffer.byteLength(html),'bytes,',gzipSync(html,{level:9}).length,'gzip');
}
