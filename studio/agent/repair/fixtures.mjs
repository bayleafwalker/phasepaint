// Original miniature motion studies. All variants of a painting, including
// the alternate direction for its first accent, belong to the same split.
const works=[
  // ID, subject, width, vertical offsets, quiet ink, highlight, static foreground
  ['marsh','reed',34,[4,6,5,16,14,15],'#436980','#f8ca75',8],
  ['lights','bulb',40,[7,4,8,17,15,16],'#95575b','#ffdd8e',18],
  ['fog','sail',42,[6,7,5,18,14,17],'#597e9a','#dbede4',30],
  ['wind','leaf',38,[6,4,8,14,17,16],'#307869','#dbe577',10],
  ['quarry','lift',36,[5,6,4,18,15,15],'#6b6280','#ffbeab',26],
  ['inlet','buoy',44,[7,4,6,17,16,14],'#477488','#ffc370',6],
  ['festival','kite',39,[8,5,4,14,18,16],'#99537e','#eff6ae',21],
  ['observatory','star',46,[5,7,6,15,14,18],'#425496','#afdffc',34]
]
export const training=['marsh','lights','fog','wind','quarry']
export const heldOut=['inlet','festival','observatory']

const pose=(vertical,n)=>vertical?[0,n]:[n,0]
const gesture=(pulse,vertical,step)=> (pulse?[0,0,0,0,3,3,3,3]:[0,1,2,3,4,3,2,1])
  .map(n=>pose(vertical,n*step))

function original(id) {
  const index=works.findIndex(w=>w[0]===id)
  if(index<0) throw Error('Unknown work')
  const [,name,width,ys,quiet,bright,post]=works[index]
  const height=26
  const scene={id,width,height,version:2,clocks:[{id:'air'},{id:'water'}],events:[],layers:[]}
  const plate=(id,rect,color)=>scene.layers.push({id,rect,color,kind:'plate'})
  plate('night',[0,0,width,height],'#17233b')
  plate('horizon',[0,13,width,13],'#273853')
  plate('edge',[0,24,width,2],'#09172e')
  const subjects=[],motifs=[]
  for(let i=0;i<6;i++) {
    const n=index+i
    const vertical=n%3===0, step=!vertical && width>=39 && i%3!==2 ? 2 : 1
    const x=2+Math.floor((i%3)*width/3)
    const driver=n%2?'air':'water'
    const pulse=i===0||i===3, glow=n%4<2
    const size=2+n%2
    const target={id:name+'-'+i,driver,motion:pulse?'pulse':'smooth',tone:glow?'bright':'quiet'}
    subjects.push(target)
    const coverage=Buffer.from(Array.from({length:size*size},(_,k)=>
      (k+n)%5===0 ? 0 : 255)).toString('base64')
    const item={id:target.id,kind:'pose',rect:[x,ys[i],size,size],coverage,clock:driver,
      color:glow?bright:quiet,path:gesture(pulse,vertical,step)}
    scene.layers.push(item)
    motifs.push({item,vertical,step,alternate:glow?quiet:bright})
  }
  plate('post',[post,1,index===7?2:1,23],'#121929')
  return {scene,subjects,motifs}
}

// Fault labels and ideal sources never cross into the observer.
export function trials(work) {
  const variants=['directed','driver','pulse','tone','hold','mixed','over-budget','single-tick']
  if(heldOut.includes(work)) variants.push('between-samples')
  return variants.map(variant=>{
    const {scene,subjects,motifs}=original(work)
    const source=structuredClone(scene)
    const fixes=[]
    const set=(i,field,bad)=>{
      const {item}=motifs[i]
      source.layers.find(l=>l.id===item.id)[field]=bad
      fixes.push({op:'set',id:item.id,field,value:item[field]})
    }
    const driver=i=>set(i,'clock',motifs[i].item.clock==='air'?'water':'air')
    const tone=i=>set(i,'color',motifs[i].alternate)
    const motion=(i,pulse)=>set(i,'path',gesture(pulse,motifs[i].vertical,motifs[i].step))
    switch(variant) {
      case 'directed': break
      case 'driver': driver(4); break
      case 'tone': tone(3); break
      case 'pulse':
        // Exactly the same input pixels as "directed". Only the author's
        // direction changes. A previously deliberate pulse now needs easing.
        subjects[0].motion='smooth'
        motifs[0].item.path=gesture(false,motifs[0].vertical,motifs[0].step)
        fixes.push({op:'set',id:subjects[0].id,field:'path',value:motifs[0].item.path})
        break
      case 'hold': motion(3,false); break
      case 'mixed': driver(1); tone(5); motion(2,true); break
      case 'over-budget': tone(0); driver(2); motion(4,true); tone(1); break
      case 'single-tick':
      case 'between-samples': {
        const {item,vertical}=motifs[5]
        const path=item.path.flatMap(p=>[p,p])
        path[variant==='single-tick'?2:3]=pose(vertical,5)
        set(5,'path',path)
        break
      }
    }
    // A counterproposal that would erase a deliberate accent on every work.
    const rejected=[{op:'set',id:subjects[0].id,field:'path',value:[[0,0]]}]
    return {work,variant,source,subjects,fixes,rejected,reference:scene}
  })
}
