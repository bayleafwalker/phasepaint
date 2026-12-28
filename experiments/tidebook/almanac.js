// One clock for the sky, another for real plant ages. Gestures stay at 1×.
const DAY=86400
const frac=x=>x-Math.floor(x)
const mix=(a,b,f)=>a+(b-a)*f
const smooth=x=>{x=clamp(x,0,1);return x*x*(3-2*x)}
const fronts={
  clear:[.09,.16,0,0,0],
  breeze:[.49,.62,0,0,.03],
  mist:[.53,.14,0,0,.85],
  shower:[.76,.51,.62,0,.22],
  storm:[.97,.94,1,0,.35],
  flurry:[.68,.37,0,.85,.23]
}
function forecast(t,override='auto'){
  const f=t/10800,slot=Math.floor(f)
  function pick(i){
    const winter=Math.cos(TAU*i/2922)>.60
    const keys=['clear','breeze','breeze','mist',winter?'flurry':'shower','storm','clear']
    return keys[Math.floor(frac(Math.sin(i*31.7+17.1)*5713.168)*keys.length)]
  }
  const a=override==='auto'?pick(slot):override,b=override==='auto'?pick(slot+1):override
  const k=smooth((frac(f)-.48)/.52)
  const [cloud,wind,rain,snow,fog]=fronts[a].map((x,i)=>mix(x,fronts[b][i],k))
  const hour=frac(t/DAY),sun=-Math.cos(TAU*hour)
  const night=1-smooth((sun+.31)/.53),dusk=1-smooth(Math.abs(sun)/.51)
  return {hour,night,dusk,wind,rain,snow,cloud,fog,season:frac(t/31557600),
    lunar:frac(t/2551443),sidereal:frac(t/86164.09),tide:Math.sin(t*TAU/44712)*(.76+.24*Math.cos(t*TAU/1275700))}
}
function bayClock(start){
  let anchor=start,sky=Math.floor(start/DAY)*DAY+DAY*.72,rate=360
  const at=t=>sky+(t-anchor)*rate
  return {
    at,
    rate:()=>rate,
    set(t,value,speed=rate){sky=value;anchor=t;rate=speed},
    change(t,speed){this.set(t,at(t),speed)},
    scrub(t,minute){this.set(t,Math.floor(at(t)/DAY)*DAY+minute*60)},
    live(t){this.set(t,t,1)}
  }
}
