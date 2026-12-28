export function common(a,b){
  if(![a,b].every(n=>Number.isSafeInteger(n)&&n>=2&&n<=12))throw Error('Choose periods from 2 to 12')
  let x=a,y=b
  while(y)[x,y]=[y,x%y]
  return a*b/x
}

// Each x records a fixed spatial phase. Advancing one turn takes 4 s.
// Display samples are eighths of a second and distances are pixels.
export function strip(slope,sample){
  if(![-4,-2,-1,1,2,4].includes(slope)||!Number.isSafeInteger(sample))throw Error('Bad wave input')
  return Uint8Array.from({length:192},(_,x)=>(x*slope-2*(sample%32)+64*12)%64)
}
