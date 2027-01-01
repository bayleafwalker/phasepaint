import {page} from './shell.mjs'
import {readAsset} from './media.mjs'
import {archive} from '../archive.mjs'

// A download is an ordinary HTML file. The online version can cache each
// painting separately. An offline reader opens exactly the same Wasm and LFB1.
async function embed(asset,root){
  const bytes=await readAsset(asset,root)
  let binary=''
  for(let i=0;i<bytes.length;i+=8192)binary+=String.fromCharCode(...bytes.subarray(i,i+8192))
  const result={...asset,data:btoa(binary)}
  delete result.path
  return result
}
export async function standalone(book,initial,root){
  const text=async asset=>new TextDecoder().decode(await readAsset(asset,root))
  const selected=new Set(book.slides.map(s=>s.work))
  const [css,script,license,engine,works]=await Promise.all([
    text(book.export.style),text(book.export.script),text(book.export.license),embed(book.engine,root),
    Promise.all(book.works.filter(w=>selected.has(w.id)).map(async w=>({...w,poster:undefined,program:await embed(w.program,root)})))
  ])
  const copy={title:book.title,description:book.description,slides:book.slides,works,engine,initial}
  if(/<\/script/i.test(script)||/<\/style/i.test(css))throw Error('Invalid offline resources')
  return page(copy,{offline:true,stylesheet:'<style>'+css+'</style>',
    script:'<script type="module">'+script+'</script>\n<!--\n'+license+'\n-->'})
}

// The static site shares the exact binary files with the original. It works
// with a restrictive CSP and needs no inline executable script or style.
export async function website(book,root){
  const files={}
  async function copy(asset,name=asset.path.split('/').pop()){
    files[name]=await readAsset(asset,root)
    return {...asset,path:name}
  }
  const selected=new Set(book.slides.map(s=>s.work))
  const [engine,works]=await Promise.all([
    copy(book.engine),
    Promise.all(book.works.filter(w=>selected.has(w.id)).map(async w=>({...w,poster:undefined,program:await copy(w.program)}))),
    copy(book.export.style,'stage.css'),copy(book.export.script,'play.js'),copy(book.export.license)
  ])
  const compact={title:book.title,description:book.description,slides:book.slides,works,engine}
  files['index.html']=page(compact,{offline:true,stylesheet:'<link rel="stylesheet" href="stage.css">',
    script:'<script type="module" src="play.js"></script>'})
  return archive(Object.fromEntries(Object.keys(files).sort().map(name=>[name,files[name]])))
}

export async function download(book,id,saved,folder=false){
  const blob=folder?await website(book,document.baseURI):new Blob([
    await standalone(book,id?{id,saved}:undefined,document.baseURI)
  ],{type:'text/html;charset=utf-8'})
  const anchor=document.createElement('a')
  anchor.href=URL.createObjectURL(blob)
  anchor.download=folder?'Phasepaint-site.zip':'Phasepaint.html'
  anchor.click()
  setTimeout(()=>URL.revokeObjectURL(anchor.href),30000)
}
