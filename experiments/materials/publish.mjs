import {mkdtempSync,renameSync,realpathSync,mkdirSync,writeFileSync,readFileSync,copyFileSync,existsSync,rmSync,statSync} from 'node:fs';
import {dirname,join,relative,resolve,sep} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {curate,readTalk} from './curate.mjs';
import {build} from './offline/bundle.mjs';
import {validateDrawing} from './studio/reader.mjs';
import {office} from './host/office.mjs';
import {station} from './host/audio.mjs';
const root=fileURLToPath(new URL('.',import.meta.url));
const target=join(root,'dist');
const args=process.argv.slice(2);
const full=args.includes('--harbour');
if(args.some(a=>a!=='--harbour'&&!/^--(station|drawing)=.+/.test(a))||
   new Set(args.map(a=>a.split('=')[0])).size!==args.length)
  throw Error('Use node publish.mjs [--harbour] [--drawing=FILE] [--station=FILE]');
const drawingPath=args.find(x=>x.startsWith('--drawing='))?.slice(10);
let drawing=office();
if(drawingPath){
  const info=statSync(drawingPath);
  if(!info.isFile()||info.size>2000000)throw Error('Use a drawing file up to 2 MB');
  drawing=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(readFileSync(drawingPath)));
}
const source=JSON.stringify(validateDrawing(drawing),(k,v)=>k==='locked'?undefined:v);
if(Buffer.byteLength(source)>2000000)throw Error('Drawing exceeds 2 MB');
const stationPath=args.find(x=>x.startsWith('--station='))?.slice(10);
for(const path of [drawingPath,stationPath].filter(Boolean)){
  if([resolve(path),realpathSync(path)].some(name=>name.startsWith(target+sep)))
    throw Error('Keep editable files outside dist. Copy the source first.');
}
const config=stationPath?JSON.parse(readFileSync(stationPath,'utf8')):null;
const verified=station(config);
// Only validated public fields are written. Payment, auth and control data
// have no role in the distribution.
const streamOrigin=verified?.stream?' '+new URL(verified.stream).origin:'';
const rules="default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self'; img-src 'self' data:; connect-src 'self'; media-src 'self' blob:"+streamOrigin+"; object-src 'none'; base-uri 'none'; form-action 'none'";
const files=[
  'index.html','figure.html','handout.html','room.html','host/edition.css','host/figure.css','host/room.css',
  ...['figure','pages','paint','time','audio','room','talk','sheets','signals','capture'].map(n=>'host/'+n+'.mjs'),
  'recording/trace.mjs','studio/reader.mjs','../living/lifeblood/program.mjs',
  '../living/lifeblood/life.wasm','../living/lifeblood/programs/north-mole.qfp.gz',
  '../living/lifeblood/programs/reed-light.qfp.gz','../living/ferry/last-ferry.qfp.gz'
];
const paintings=[
  {id:'last-ferry',title:'Last Ferry',atMs:2000,caption:'A double-ended ferry crosses the moonlit channel. Wind and current have independent rhythms.'},
  {id:'north-mole',title:'North Mole',atMs:0,caption:'The light at the end of the mole turns above the sea.'},
  {id:'reed-light',title:'Reed Light',atMs:0,caption:'The lights and reeds move on separate clocks.'}
];
if(full) {
  files.push('harbour/harbour.mjs','harbour/packs/talvisatama.harbour.gz','harbour/packs/kipinakoski.harbour.gz');
  paintings.unshift({id:'talvisatama',title:'Talvisatama',atMs:138000,caption:'Winter harbour. Hold at 02:18 and cancel the crossing. Look at the wake, then try the windows at 11:30.'},
    {id:'kipinakoski',title:'Kipinäkoski',atMs:690000,caption:'A camp by a waterfall. At 11:30, switch between the tended fire and the one left unattended.'});
}
for(const f of files)if(!existsSync(join(root,f)))throw Error('Missing publication input '+f);
const score=readTalk();
// Do all work, including the single-file build, beside the last good edition.
// A changed bundler seam must not destroy the currently usable publication.
function stage(dst){
  const dir=join(dst,'materials');
  mkdirSync(dir,{recursive:true});
  curate(score,join(dir,'runs'));
  for(const f of files){
    const target=join(dir,f),src=join(root,f);
    mkdirSync(dirname(target),{recursive:true});
    if(f.endsWith('.html')) {
      const policy='<meta name="referrer" content="no-referrer"><meta http-equiv="Content-Security-Policy" content="'+rules+'">';
      writeFileSync(target,readFileSync(src,'utf8').replace('<head>','<head>'+policy));
    } else copyFileSync(src,target);
  }
  for(const license of ['LICENSE','BLOOD-LICENSE.txt'])copyFileSync(join(root,'../..',license),join(dst,license));
  writeFileSync(join(dir,'room.json'),JSON.stringify({paintings,station:config?{...verified,origins:config.origins}:null})+'\n');
  writeFileSync(join(dst,'index.html'),'<!doctype html><html lang="en"><meta charset="utf-8"><title>Letters after dark</title><meta http-equiv="refresh" content="0;url=materials/"><a href="materials/">Open the presentation</a></html>');
  if(full)writeFileSync(join(dst,'CREDITS.txt'),'Talvisatama and Kipinäkoski · CC0 artwork and scene tuning from Listening Room, https://github.com/bayleafwalker/listening-room/tree/638879e87cd2c13252ab6f7f03193d554a687abb/src/pixel_scenes\n');
  writeFileSync(join(dir,'studio/drawing.json'),source);
  const offline=build(pathToFileURL(dir+sep));
  writeFileSync(join(dir,'Letters-after-dark.html'),offline);
  return Buffer.byteLength(offline);
}
const work=mkdtempSync(join(root,'.publish-'));
const next=join(work,'next'),previous=join(work,'previous');
let size;
try{
  size=stage(next);
  if(existsSync(target))renameSync(target,previous);
  try{
    renameSync(next,target);
  }catch(error){
    if(existsSync(previous))renameSync(previous,target);
    throw error;
  }
  rmSync(previous,{recursive:true,force:true});
}finally{
  // If restoration itself failed, leave the previous edition for recovery.
  if(!existsSync(previous))rmSync(work,{recursive:true,force:true});
}
const dir=join(target,'materials');
console.log('Drawing',Buffer.byteLength(source),'bytes. Optional talk download',size,'bytes.');
console.log('Wrote',relative(process.cwd(),dir),'with',paintings.length,'paintings and',score.cues.length,'views.');
console.log('Presentation inputs before compression',files.reduce((n,f)=>n+statSync(join(dir,f)).size,0),'bytes plus metadata, recordings and licences.');
