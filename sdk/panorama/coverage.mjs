// Only search members compiled from one PI01 source. A title, shared
// clock names or matching world dimensions do not establish provenance.
export function contains(c,v){
  return !!c&&!!v&&[v.x,v.y,v.width,v.height].every(Number.isSafeInteger)&&
    v.width>0&&v.height>0&&v.x>=c.x&&v.y>=c.y&&
    v.width<=c.width-(v.x-c.x)&&v.height<=c.height-(v.y-c.y)
}

export function covering(cuts,viewport,current){
  const found=[]
  for(const [index,{coverage,bytes}] of cuts.entries()){
    if(contains(coverage,viewport))found.push({index,bytes})
  }
  return found.sort((a,b)=>Number(b.index===current)-Number(a.index===current)||
    a.bytes-b.bytes||a.index-b.index).map(item=>item.index)
}

export function missingView(){
  return Object.assign(RangeError('This view is outside the available offline regions.'),{code:'PP_NO_COVERAGE'})
}

// Between consecutive vertical edges the set of horizontal intervals is
// constant. Merge those intervals independently for each strip.
export function coversUnion(rectangles,v){
  if(!v||![v.x,v.y,v.width,v.height].every(Number.isSafeInteger)||
    v.x<0||v.y<0||v.width<1||v.height<1)return false
  const sorted=[...rectangles].sort((a,b)=>a.x-b.x)
  const right=v.x+v.width,bottom=v.y+v.height
  for(let y=v.y;y<bottom;){
    let x=v.x,next=bottom
    for(const c of sorted){
      if(c.y>y){next=Math.min(next,c.y);continue}
      if(c.y+c.height<=y)continue
      if(c.x>x)break
      next=Math.min(next,c.y+c.height)
      x=Math.max(x,c.x+c.width)
      if(x>=right)break
    }
    if(x<right)return false
    y=next
  }
  return true
}

// Subtract the union from a camera in world pixels. Include subpixel
// display gaps. Join adjacent strips when their uncovered runs coincide.
export function uncovered(rectangles,v){
  const valid=r=>r&&[r.x,r.y,r.width,r.height].every(Number.isSafeInteger)&&
    r.x>=0&&r.y>=0&&r.width>0&&r.height>0&&r.x+r.width<=4000000&&r.y+r.height<=4000000
  if(!valid(v)||!Array.isArray(rectangles)||rectangles.length>128||!rectangles.every(valid))
    throw RangeError('Invalid coverage geometry')
  const right=v.x+v.width,bottom=v.y+v.height
  const sorted=rectangles.filter(c=>c.x<right&&c.x+c.width>v.x&&c.y<bottom&&c.y+c.height>v.y)
    .sort((a,b)=>a.x-b.x)
  const edges=new Set([v.y,bottom])
  for(const c of sorted){
    edges.add(Math.max(v.y,c.y))
    edges.add(Math.min(bottom,c.y+c.height))
  }
  const ys=[...edges].sort((a,b)=>a-b),gaps=[]
  let previous=new Map()
  for(let i=1;i<ys.length;i++){
    const y=ys[i-1],height=ys[i]-y,active=new Map()
    let x=v.x
    function add(end){
      if(end<=x)return
      const old=previous.get(x)
      if(old&&old.width===end-x){
        old.height+=height
        active.set(x,old)
      }else{
        const gap={x,y,width:end-x,height}
        gaps.push(gap)
        active.set(x,gap)
      }
    }
    for(const c of sorted){
      if(c.y>y||c.y+c.height<=y)continue
      add(c.x)
      x=Math.max(x,c.x+c.width)
      if(x>=right)break
    }
    add(right)
    previous=active
  }
  return gaps
}

// Preserve the union exactly. Removing a redundant box also preserves the
// selected page set, since both direct and reflected queries distribute
// over unions. This is a deterministic simplification, not a minimum cover.
export function compactCoverage(rectangles){
  if(!Array.isArray(rectangles)||rectangles.length>128)throw RangeError('Invalid coverage list')
  const boxes=rectangles.map(v=>{
    uncovered([],v)
    return {...v}
  })
  // Merge pairs whose union is their bounding rectangle. Partial overlaps
  // are allowed only along the merge axis, so no corner can be filled in.
  let changed=true
  while(changed){
    changed=false
    outer:for(let i=0;i<boxes.length;i++){
      const a=boxes[i]
      for(let j=i+1;j<boxes.length;j++){
        const b=boxes[j]
        const adjacent=(k,w)=>a[k]<=b[k]+b[w]&&b[k]<=a[k]+a[w]
        if(contains(a,b)||contains(b,a)||
          (a.y===b.y&&a.height===b.height&&adjacent('x','width'))||
          (a.x===b.x&&a.width===b.width&&adjacent('y','height'))){
          const x=Math.min(a.x,b.x),y=Math.min(a.y,b.y)
          boxes[i]={x,y,width:Math.max(a.x+a.width,b.x+b.width)-x,
            height:Math.max(a.y+a.height,b.y+b.height)-y}
          boxes.splice(j,1)
          changed=true
          break outer
        }
      }
    }
  }
  for(let i=boxes.length-1;i>=0;i--)
    if(coversUnion(boxes.toSpliced(i,1),boxes[i]))boxes.splice(i,1)
  return boxes
}
