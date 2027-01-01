import {poseCount} from '../../experiments/living/drivers.mjs'

// A scrubber only needs the axis being changed. Expanding the Cartesian
// product would make a single dial unavailable in a many-clock painting.
export function clockSteps(scene) {
  const axes=new Map(scene.clocks.map(({id})=>[id,new Map([['0/1',[0,1]]])]))
  function add(id,[n,d]) {
    let a=BigInt(n), b=BigInt(d)
    while(b) [a,b]=[b,a%b]
    const key=(BigInt(n)/a)+'/'+(BigInt(d)/a)
    if(!axes.get(id).has(key)) axes.get(id).set(key,[n,d])
  }
  for(const layer of scene.layers) {
    const count=poseCount(layer)
    for(let i=1;i<count;i++) add(layer.clock,[i,count])
  }
  for(const event of scene.events) {
    add(event.clock,event.start)
    add(event.clock,event.end)
  }
  return Object.fromEntries([...axes].map(([id,steps])=>[id,[...steps.values()].sort(compareTurns)]))
}

export function compareTurns([a,b],[c,d]) {
  const left=BigInt(a)*BigInt(d), right=BigInt(c)*BigInt(b)
  return left<right?-1:left>right?1:0
}
