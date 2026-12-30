import {mkdirSync,writeFileSync,readFileSync,copyFileSync,existsSync,rmSync,statSync} from 'node:fs';
import {dirname,join,relative} from 'node:path';
import {fileURLToPath} from 'node:url';
import {curate,readTalk} from './curate.mjs';
import {station} from './host/audio.mjs';
const root=fileURLToPath(new URL('.',import.meta.url));
const dst=join(root,'dist'), dir=join(dst,'materials');
const args=process.argv.slice(2);
const full=args.includes('--harbour');
const stationPath=args.find(x=>x.startsWith('--station='))?.slice(10);
const config=stationPath?JSON.parse(readFileSync(stationPath,'utf8')):null;
const verified=station(config);
// Only validated public fields are written. Payment, auth and control data
// have no role in the distribution.
const streamOrigin=verified?.stream?' '+new URL(verified.stream).origin:'';
const rules="default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self'; img-src 'self' data:; connect-src 'self'; media-src 'self' blob:"+streamOrigin+"; object-src 'none'; base-uri 'none'; form-action 'none'";
const files=[
  'index.html','figure.html','handout.html','room.html','host/edition.css','host/figure.css','host/room.css',
  ...['figure','pages','paint','time','audio','room','talk'].map(n=>'host/'+n+'.mjs'),
  'recording/trace.mjs','studio/reader.mjs','studio/example.mjs','../living/lifeblood/program.mjs',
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
rmSync(dst,{recursive:true,force:true});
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
console.log('Wrote',relative(process.cwd(),dir),'with',paintings.length,'paintings and',score.cues.length,'views.');
console.log('Presentation inputs before compression',files.reduce((n,f)=>n+statSync(join(dir,f)).size,0),'bytes plus metadata, recordings and licences.');
