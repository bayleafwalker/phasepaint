// Inputs are level changes, never counts of outstanding operations. Object
// identity distinguishes even two consecutive requests for the same plate.
function running(s) {
  return s.status==='ready' && !s.paused && !s.hidden && s.visible
}
function transition(s,event,value) {
  switch(event) {
    case 'request': return {...s,request:value,status:'loading'}
    case 'ready':
    case 'failed':
      return s.status==='loading' && value===s.request ? {...s,status:event} : s
    case 'fault': return {...s,status:'failed'}
    case 'pause': return {...s,paused:value}
    case 'hide': return {...s,hidden:value}
    case 'view': return {...s,visible:value}
    case 'tick': return running(s)?{...s,tick:(s.tick+1)%384}:s
    default: throw Error('Unknown player event')
  }
}
