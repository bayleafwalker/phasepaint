import {projector} from './projector.mjs'
import {$,connect,parts,cover,showArt,status} from './common.mjs'

const book=JSON.parse($('book').textContent)
const canvas=document.querySelector('canvas')
const stage=projector(book,canvas,(work,frame,view,paused,refresh)=>{
  showArt(canvas,work,paused,frame)
  if(refresh)back()
},new URL('../',document.baseURI))
const select=$('works')
for(const work of book.works)select.add(new Option(work.title,work.id))
function origin(){
  const id=location.hash.split('/')[2],work=stage.active.work.id
  const choices=book.slides.filter(s=>s.work===work)
  return (choices.find(s=>s.id===id)??choices[0]).id
}
const fragment=()=>stage.active.work.id+'/'+stage.position()+'/'+origin()
function back(){
  if(stage.active)$('return').href='../#'+origin()+'/'+stage.position()
}
async function go(){
  const {id,saved}=parts()
  const work=book.works.find(w=>w.id===id)??book.works[0]
  if(!stage.active){
    select.value=work.id
    cover(work,'../')
  }
  status(true)
  try{
    if(await stage.show({work:work.id},saved)){
      select.value=work.id
      document.title=work.title+' · Phasepaint Player'
      status(false)
    }
  }catch{status(false,true)}
}
select.onchange=()=>location.hash=select.value
$('replay').onclick=()=>{
  if(stage.active)stage.set(stage.active.work.tracks.map((_,i)=>i),0,true)
}
for(const name of ['focus','pointerdown','contextmenu','click'])$('return').addEventListener(name,back)
$('retry').onclick=go
window.addEventListener('hashchange',go)
connect(stage,fragment)
go()
