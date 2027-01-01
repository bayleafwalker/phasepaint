import {inspect} from './inspect.mjs';
import {createShow} from './show.mjs';
import {player} from './player.mjs';
import {figure} from './figure.mjs';
import {archive} from './archive.mjs';

const license=`
MIT License

Copyright (c) 2026 bayleafwalker

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.`.trim();
const safe=value=>JSON.stringify(value).replaceAll('<','\\u003c').replaceAll('&','\\u0026');
function audience(data,notes){
  createShow(data);
  return notes?data:{...data,cues:data.cues.map(({notes,...cue})=>cue)};
}
const base=`<!doctype html>
<html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="referrer" content="no-referrer">`;
const style=`<title>Phasepaint</title><style>
body{margin:0;background:#0a1422;color:#fff;color-scheme:dark;font:500 15px/1.5 system-ui,sans-serif;display:grid;min-height:100svh;place-items:center}
main{width:min(96vw,max(620px,calc((100svh - 120px)*2)),1600px)}
</style></head><body><main>Enable JavaScript to play this presentation.</main>`;
const start=`document.title=data.title;
const root=document.querySelector('main');`;
export async function standalone(data,{small=false,notes=false,options={}}={}){
  const published=audience(data,notes && !small);
  const host=small?figure:player;
  const code=`/* ${license} */
${createShow}
${inspect}
${host}
const data=JSON.parse(document.getElementById('show').textContent);
${start}
${small?'figure':'player'}(root,data,${safe({play:true,...options})});`;
  const digest=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(code));
  const hash=btoa(String.fromCharCode(...new Uint8Array(digest)));
  return base+`
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'sha256-${hash}'; base-uri 'none'; form-action 'none'">
${style}
<script type="application/json" id="show">${safe(published)}</script>
<script type="module">${code}</script></body></html>`;
}

// A reading copy carries the same show once. Keep the chosen frames in a
// separate inert element so a reader can resave them without touching code.
export async function illustrated(data,pin){
  const {guide}=await import('./guide.mjs');
  const published=audience(data,false);
  const frames=data.cues.map(({at},i)=>{
    const end=data.cues[i+1]?data.cues[i+1].at-1:data.duration;
    if(pin && Math.floor(pin.ms)>=at && Math.floor(pin.ms)<=end)
      return [Math.floor(pin.ms),pin.air,pin.labels];
    const ms=Math.round((at+end)/2);
    return [ms,ms,true];
  });
  const code=`/* ${license} */
${createShow}
${guide}
guide(document.querySelector('main'),JSON.parse(document.getElementById('show').textContent));`;
  const digest=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(code));
  const hash=btoa(String.fromCharCode(...new Uint8Array(digest)));
  return base+`
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'unsafe-inline'; script-src 'sha256-${hash}'; base-uri 'none'; form-action 'none'">
<link rel="icon" href="data:,"><title>Phasepaint</title></head>
<body><main>Enable JavaScript to read this illustrated guide.</main>
<script type="application/json" id="show">${safe(published)}</script>
<script type="application/json" id="poses">${safe(frames)}</script>
<script type="module">${code}</script></body></html>`;
}

export async function website(data){
  const spec=audience(data,false);
  return archive({
    'index.html':base+'\n<script type="module" src="./start.mjs"></script>'+style+'</body></html>',
    'start.mjs':`import {figure} from './figure.mjs';
const data=await (await fetch('./show.json')).json();
${start}
figure(root,data);\n`,
    'show.json':JSON.stringify(spec)+'\n',
    'show.mjs':'export '+createShow+'\n',
    'figure.mjs':"import {createShow} from './show.mjs';\n"+inspect+'\nexport '+figure+'\n',
    'LICENSE':license+'\n',
    'README.txt':`Serve these files together at a static HTTPS origin. No build is needed.
For local preview run python3 -m http.server 8024 --bind 127.0.0.1
and open http://127.0.0.1:8024/.

Embed index.html in an iframe, or import createShow from show.mjs.
Call createShow(data).mount(container) on the parsed show.json and set the
container aspect ratio to 2 / 1. The returned view supports seek(ms, airMs, labels).
The host owns both clocks. For the article controls use figure.mjs as in start.mjs.
The source is editable in Phasepaint. Speaker notes are excluded.
`
  });
}
export function download(name,contents,type){
  const url=URL.createObjectURL(contents instanceof Blob?contents:new Blob([contents],{type}));
  const a=document.createElement('a');
  a.href=url;
  a.download=name;
  a.click();
  setTimeout(()=>URL.revokeObjectURL(url),30000);
}
export function frame(reader){
  const svg=reader.scene.svg.cloneNode(true);
  svg.querySelector('[data-inspect]')?.remove();
  svg.querySelector('[data-map]')?.remove();
  svg.removeAttribute('data-mapping');
  for(const node of svg.querySelectorAll('[data-edit]')){
    node.removeAttribute('data-edit');
    node.removeAttribute('data-selected');
  }
  svg.setAttribute('role','img');
  svg.setAttribute('width',1200);
  svg.setAttribute('height',600);
  return new XMLSerializer().serializeToString(svg);
}
const length=content=>(new Blob([content]).size/1024).toFixed(1)+' KiB';
export async function exportsPanel({content,panel,row,notify,reader,data,example,saved}){
  const state=reader.state();
  const name=data.title.toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'')||'phasepaint';
  const summary=document.createElement('p');
  const body=JSON.stringify(data)+'\n';
  summary.textContent='The reader travels with the artwork. Each HTML file opens directly from disk, including offline.';
  content.append(summary);
  const flags=document.createElement('div');
  flags.innerHTML='<label><input type="checkbox">Start paused at the current frame</label><label><input type="checkbox">Include speaker notes in presentation HTML</label>';
  const [pin,notes]=flags.querySelectorAll('input');
  notes.parentNode.hidden=!data.cues.some(c=>c.notes);
  const save=(file,...args)=>{
    download(file,...args);
    panel.close();
    notify('Download prepared · '+file);
  };
  let full,small,version=0;
  const talk=row('Presentation','Cue navigation, playback controls and full screen.',()=>save(name+'.html',full,'text/html'));
  const figureRow=row('Animated figure','Just the diagram, caption, play button and timeline.',()=>save(name+'-figure.html',small,'text/html'));
  row('Illustrated guide','Pick a frame per step to save or print. The current frame option pins this step. No notes.',
    async()=>save(name+'-guide.html',await illustrated(data,pin.checked?state:null),'text/html'),'HTML');
  if(!document.getElementById('offline-shows')){
    row('Walkthrough recorder','Open the download to record a tour from this pose. The full public drawing travels without notes.',async()=>{
      const res=await fetch('./walk.html',{mode:'same-origin'});
      if(!res.ok)throw Error('Could not load the walkthrough recorder.');
      const page=await res.text();
      const tag='<script type="application/json" id="performance">';
      const start=page.indexOf(tag),end=page.indexOf('</script>',start);
      if(start<0||end<0||start!==page.lastIndexOf(tag))throw Error('Unexpected recorder template.');
      const pose=[Math.floor(state.ms),Math.floor(state.air),+state.labels];
      save(name+'-recorder.html',page.slice(0,start+tag.length)+safe([audience(data,false),null,pose])+page.slice(end),'text/html');
    },'HTML');
  }
  content.append(flags,document.createElement('hr'));
  const refresh=async()=>{
    const k=++version;
    talk.disabled=figureRow.disabled=true;
    const options=pin.checked?{at:state.ms,air:state.air,play:false,breeze:false,labels:state.labels}:{};
    const files=await Promise.all([standalone(data,{options,notes:notes.checked}),standalone(data,{small:true,options})]);
    if(k!==version)return;
    [full,small]=files;
    talk.querySelector('em').textContent=length(full);
    figureRow.querySelector('em').textContent=length(small);
    talk.disabled=figureRow.disabled=false;
  };
  flags.onchange=refresh;
  row('Editable source','Show JSON, including notes and motion tracks.',()=>{
    save(name+'.show.json',body,'application/json');
    saved();
  },length(body));
  row('Website kit','Static files with the reusable reader, figure and show JSON.',async()=>save(name+'.zip',await website(data)),'ZIP');
  row('Current frame','A vector image of the diagram at this instant.',()=>save(name+'.svg',frame(reader),'image/svg+xml'),'SVG');
  if(example){
    const link=new URL('./',location.href);
    const params=new URLSearchParams({show:example,at:state.ms,air:state.air,labels:+state.labels});
    link.search=params;
    const embed=new URL('figure.html',link);
    embed.searchParams.set('show',example);
    async function copy(value){
      try{await navigator.clipboard.writeText(value);panel.close();notify('Copied')}
      catch{
        const field=document.createElement('textarea');
        field.value=value;field.readOnly=true;
        field.style.width='100%';
        content.append(field);field.focus();field.select();
      }
    }
    content.append(document.createElement('hr'));
    const controls=document.createElement('div');
    controls.className='dialog-foot';
    controls.innerHTML='<button>Copy exact link</button><button>Copy figure embed</button>';
    controls.firstChild.onclick=()=>copy(link.href);
    controls.lastChild.onclick=()=>copy('<iframe src="'+embed.href+'" title="'+example+' diagram" width="900" height="570" style="border:0;max-width:100%"></iframe>');
    content.append(controls);
  }
  await refresh();
}
