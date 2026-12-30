// Bundle a separate, deliberately larger workshop with both scenes and authoring tools.
// The minimal publication in dist/ never acquires the model or the editor.
import {cpSync,copyFileSync,existsSync,mkdirSync,rmSync,writeFileSync} from 'node:fs';
import {dirname,join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {execFileSync} from 'node:child_process';
import {build} from './offline/bundle.mjs';
import {standaloneDesk} from './offline/desk.mjs';
import {starters} from './offline/field.mjs';
import {standalone as study} from './queue/build.mjs';
import {standalone as spatial} from './spatial/build.mjs';
import {standalone as events} from './event/build.mjs';
import {exampleCases} from './event/cases.mjs';
import {example} from './studio/example.mjs';
import {exportReader} from './studio/present.mjs';

const root=fileURLToPath(new URL('.',import.meta.url));
const dir=join(root,'out/Phasepaint-lab');
execFileSync(process.execPath,['publish.mjs','--harbour'],{cwd:root,stdio:'inherit'});
const cases=exampleCases();
const output={
  'One-tick-later.html':events(cases),
  ...Object.fromEntries(cases.map(({data})=>['letter-'+data.focus+'.queue-comparison.json',JSON.stringify(data)+'\n'])),
  ...starters(),
  'Letters-after-dark.html':build(),
  'Drawing-desk.html':standaloneDesk(),
  'Letter-357.html':study(),
  'A-letter-in-transit.html':exportReader(example,'normal'),
  'Window-on-the-train.html':spatial(),
};
if(existsSync(dir))rmSync(dir,{recursive:true});
cpSync(join(root,'dist'),dir,{recursive:true});
for(const [path,data] of Object.entries(output))writeFileSync(join(dir,path),data);
for(const file of [
  'harbour/index.html','harbour/viewer.css','harbour/viewer.mjs','harbour/NOTICE.txt',
  'studio/index.html','studio/example.mjs','studio/reader.html','studio/document.mjs','studio/open.mjs','studio/present.mjs',
  'studio/studio.css','studio/studio.mjs'
]){
  const target=join(dir,'materials',file);
  mkdirSync(dirname(target),{recursive:true});copyFileSync(join(root,file),target);
}
copyFileSync(join(root,'offline/exercise.txt'),join(dir,'Exercise.txt'));
copyFileSync(join(root,'host/lab.html'),join(dir,'index.html'));
writeFileSync(join(dir,'README.txt'),`Phasepaint · Letters after dark

Open index.html to choose one of six self-contained experiments. Start
with Exercise.txt to edit a recording-bound drawing in Drawing-desk.html
and take it to Letters-after-dark.html. All three starter files sit beside
this guide. No account or network is needed for the exercise.

For the room, history comparison and modular editor, serve this folder
over loopback. Open a terminal in Phasepaint-lab and run

python3 -m http.server 8024 --bind 127.0.0.1

Open http://127.0.0.1:8024/ and use the second group of links. Ctrl+C
stops the local server. A static HTTPS site also works. No application server,
API key, external station or private library is included.

Try this in the room. Pause at 02:18. Cancel the ferry. Look at the water,
then at the windows at 11:30. Choosing a local audio file is optional.

This experimental edition works best in a recent Chromium browser. The
large-window example needs WebGL2. The two painted histories need a secure
context (localhost or HTTPS). See the included notices for artwork and code.

Article https://kotona.app/notes/what-keeps-moving-when-the-slide-changes/
Source https://github.com/bayleafwalker/phasepaint/tree/main/experiments/materials
`);
console.log('Workshop written to',dir);
execFileSync(process.execPath,['event/verify.mjs',...cases.map(({data})=>
  join(dir,'letter-'+data.focus+'.queue-comparison.json'))],{cwd:root,stdio:'inherit'});
execFileSync('python3',['offline/lab-pack.py',dir],{cwd:root,stdio:'inherit'});
