// Bundle only this edition's own named exports, in dependency order. This
// optional, author-side module never reads an open document or a local file.
const desk='../experiments/materials/';
const sources=[
  'show.mjs','inspect.mjs','player.mjs','figure.mjs','archive.mjs','guide.mjs','export.mjs',
  'timeline.mjs','areas.mjs','studio.mjs',desk+'recording/trace.mjs',desk+'host/signals.mjs',
  desk+'host/capture.mjs',desk+'studio/reader.mjs',desk+'native-host/scene.mjs',
  'import-drawing.mjs','speaker.mjs','app.mjs'
];
const demos=['lock','post','mole'];
const base=import.meta.url;

async function get(url){
  // Clean-URL hosts redirect index.html to the directory.
  if(url.pathname.endsWith('/index.html'))url=new URL('./',url);
  const res=await fetch(url,{mode:'same-origin',redirect:'error'});
  if(!res.ok)throw Error('Missing workshop component: '+url.pathname);
  return res.text();
}

function replace(text,needle,replacement){
  const parts=text.split(needle);
  if(parts.length!==2)throw Error('Unexpected publication template: '+needle);
  return parts[0]+replacement+parts[1];
}

// This is a fixed list of trusted program files. Show data goes into a
// separate inert JSON element. No imported drawing can supply a module.
function scripts(files){
  const built=new Map();
  return sources.map((path,i)=>{
    const from=new URL(path,base);
    const resolve=name=>{
      const module=built.get(new URL(name,from).href);
      if(!module)throw Error('Unknown workshop dependency in '+path+': '+name);
      return module;
    };
    let src=files[path];
    if(path==='app.mjs'){
      // Remove the hosted catalogue entries with the remote loader. The
      // local picker must only list shows present in its embedded shelf.
      const a=src.indexOf('  if(!shelf){'),b=src.indexOf('\n}\nasync function openFiles',a);
      const c=src.indexOf('  const res=await fetch('),d=src.indexOf('\n}\nasync function choose',c);
      if(!(c>=0 && d>c && a>d && b>a))throw Error('Unexpected workshop loader');
      src=src.slice(0,c)+"  throw Error('Missing bundled show');"+src.slice(d,a)+src.slice(b);
    }
    const api=[];
    src=src.replace(/^import\s*\{([\w, ]+)\}\s*from\s*'([^']+)';/gm,
        (_,names,name)=>'const {'+names+'}='+resolve(name)+';')
      .replace(/\bimport\('([^']+)'\)/g,(_,name)=>'Promise.resolve('+resolve(name)+')')
      .replace(/^export \{(\w+)\};/gm,(_,name)=>{api.push(name);return ''})
      .replace(/^export ((?:async )?function (\w+))/gm,(_,decl,name)=>{api.push(name);return decl});
    // Code embedded in templates for a new website still contains imports.
    if(path!=='export.mjs' && /\bimport\s*\(|^\s*(import |export )|\bfetch\s*\(/m.test(src))
      throw Error('Unresolved workshop code in '+path);
    const id='module'+i;
    built.set(from.href,id);
    return 'const '+id+'=(()=>{\n'+src+'\nreturn {'+api.join(',')+'};\n})();';
  }).join('\n').replaceAll('</script','<\\/script');
}

export async function workshop(read=get){
  const paths=[...sources,'index.html','present.css','studio.css','FORMAT.md',
    ...demos.map(name=>'examples/'+name+'.json')];
  const files=Object.fromEntries(await Promise.all(paths.map(async path=>
    [path,(await read(new URL(path,base))).replaceAll('\r\n','\n')])));
  const assets=Object.fromEntries(demos.map(name=>[name,JSON.parse(files['examples/'+name+'.json'])]));
  const code=scripts(files);
  const bytes=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(code));
  const hash=btoa(String.fromCharCode(...new Uint8Array(bytes)));
  let html=files['index.html'];
  html=replace(html,"script-src 'self'; style-src 'self' 'unsafe-inline'; connect-src 'self'",
    "script-src 'sha256-"+hash+"'; style-src 'unsafe-inline'; connect-src 'none'");
  html=replace(html,'<link rel="stylesheet" href="present.css">',
    '<style id="studio-style">'+files['present.css']+'\n'+files['studio.css']+'</style>');
  html=replace(html,'<script type="module" src="app.mjs"></script>','');
  const spec=files['FORMAT.md'].replaceAll('&','&amp;').replaceAll('<','&lt;');
  return replace(html,'</body>','<pre id="format" hidden>'+spec+'</pre>'+
    '<script type="application/json" id="offline-shows">'+JSON.stringify(assets).replaceAll('<','\\u003c')+'</script>'+
    '<script type="module">'+code+'</script></body>');
}
