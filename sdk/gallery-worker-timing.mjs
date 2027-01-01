// Only the benchmark serves this instrumented copy. Cross-context marks
// use the browser's common time origin. Round trips include main-thread
// scheduling, the destination copy and the return of the transfer buffer.
export function instrumentWorker(source){
  for(const [anchor,code] of [
    ['let buffer=new ArrayBuffer','const began=performance.timeOrigin+performance.now();let trips=0,blocks=0;let buffer=new ArrayBuffer'],
    ['buffer=await new Promise','const start=performance.now();blocks++;buffer=await new Promise'],
    ['      }\n    })','        trips+=performance.now()-start\n      }\n    })'],
    ['self.postMessage({done:true})','self.postMessage({done:true,began,trips,blocks})']
  ]){
    if(source.split(anchor).length!==2)throw Error('Missing or ambiguous worker timing anchor '+anchor)
    source=source.replace(anchor,code)
  }
  return source
}
export function observeWorker(){
  const stats=window.workerTimes={launch:0,trips:0,blocks:0,jobs:0}
  window.Worker=class extends Worker{
    constructor(...args){
      const start=performance.timeOrigin+performance.now()
      super(...args)
      let cold=true
      this.addEventListener('message',({data})=>{
        if(!data.done)return
        if(cold)stats.launch+=data.began-start
        cold=false
        stats.trips+=data.trips
        stats.blocks+=data.blocks
        stats.jobs++
      })
    }
  }
}
