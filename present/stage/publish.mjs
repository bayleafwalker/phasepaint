import {page} from './shell.mjs'
import {readAsset} from './media.mjs'
import {archive} from '../archive.mjs'

// A download is an ordinary HTML file. The online version can cache each
// painting separately. An offline reader opens exactly the same Wasm and LFB1.
async function embed(asset,root,keepPath=false){
  const bytes=await readAsset(asset,root)
  let binary=''
  for(let i=0;i<bytes.length;i+=8192)binary+=String.fromCharCode(...bytes.subarray(i,i+8192))
  const result={...asset,data:btoa(binary)}
  if(!keepPath)delete result.path
  return result
}
export async function standalone(book,initial,root,templates){
  const text=async asset=>new TextDecoder().decode(await readAsset(asset,root))
  const selected=new Set(book.slides.map(s=>s.work))
  const studio=!!templates
  const pack=asset=>embed(asset,root,studio)
  const [css,script,license,engine,works]=await Promise.all([
    text(book.export.style),text(studio?book.export.workshop:book.export.script),text(book.export.license),pack(book.engine),
    Promise.all(book.works.filter(w=>studio||selected.has(w.id)).map(async w=>({...w,poster:undefined,program:await pack(w.program)})))
  ])
  const copy={title:book.title,description:book.description,slides:book.slides,works,engine,initial}
  if(studio){
    // Take all templates so that a deleted view can be added back later.
    // Only the editor needs its export code and the two sample recordings.
    const [style,license,script,examples]=await Promise.all([
      pack(book.export.style),pack(book.export.license),pack(book.export.script),
      Promise.all(Object.entries(book.export.examples??RECORDINGS).map(async([name,asset])=>[name,await pack(asset)]))
    ])
    copy.templates=templates
    copy.changed=book.changed
    copy.export={style,license,script,examples:Object.fromEntries(examples),still:book.export.still}
  }
  if(/<\/script/i.test(script)||/<\/style/i.test(css))throw Error('Invalid offline resources')
  return page(copy,{offline:true,still:book.export.still,stylesheet:'<style>'+css+'</style>',
    script:'<script type="module">'+script+'</script>\n<!--\n'+license+'\n-->'})
}

// The static site shares the exact binary files with the original. It works
// with a restrictive CSP and needs no inline executable script or style.
export async function website(book,root){
  const files={}
  async function copy(asset,name=asset.path.split('/').pop()){
    files[name]=await readAsset(asset,root)
    const descriptor={...asset,path:name}
    delete descriptor.data
    return descriptor
  }
  const selected=new Set(book.slides.map(s=>s.work))
  const [engine,works]=await Promise.all([
    copy(book.engine),
    Promise.all(book.works.filter(w=>selected.has(w.id)).map(async w=>({...w,poster:undefined,program:await copy(w.program)}))),
    copy(book.export.style,'stage.css'),copy(book.export.script,'play.js'),copy(book.export.license)
  ])
  const compact={title:book.title,description:book.description,slides:book.slides,works,engine}
  files['index.html']=page(compact,{offline:true,still:book.export.still,stylesheet:'<link rel="stylesheet" href="stage.css">',
    script:'<script type="module" src="play.js"></script>'})
  return archive(Object.fromEntries(Object.keys(files).sort().map(name=>[name,files[name]])))
}

export async function download(book,id,saved,folder=false,templates){
  const blob=folder?await website(book,document.baseURI):new Blob([
    await standalone(book,id?{id,saved}:undefined,document.baseURI,templates)
  ],{type:'text/html;charset=utf-8'})
  saveFile(blob,folder?'Phasepaint-site.zip':templates?'Phasepaint-editor.html':'Phasepaint.html')
}

export function saveFile(blob,name){
  const anchor=document.createElement('a')
  anchor.href=URL.createObjectURL(blob)
  anchor.download=name
  anchor.click()
  setTimeout(()=>URL.revokeObjectURL(anchor.href),30000)
}
