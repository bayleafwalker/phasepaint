import {example} from './example.mjs';
import {mountReader} from './present.mjs';

const load=mountReader(example,example.cues[0].id);
const input=document.createElement('input'),open=document.createElement('button');
open.textContent='Open drawing';
input.type='file';input.accept='.json';input.hidden=true;
open.onclick=()=>input.click();
input.onchange=async()=>{
  try {
    const f=input.files[0];
    if (!f) return;
    if (f.size>2_000_000) throw Error('Maximum drawing size is 2 MB.');
    load(JSON.parse(await f.text()));
  } catch(e) {window.alert(e.message);}
  finally {input.value='';}
};
document.querySelector('header').append(open,input);
