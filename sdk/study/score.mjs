// The last crossing. One continuous evening with a cut to the train interior.
// Each shot uses world coordinates, independent of output resolution.
export function view(tick){
  const t=tick%28800,sec=t/240
  const ease=a=>a*a*(3-2*a)
  const dusk=Math.round(65535*(.5-.5*Math.cos(t*Math.PI/14400)))
  const keys=[
    // seconds, centre x and y, width in units of 43
    [0,34400,14400,1600],[6,34400,14400,1600],
    [16,45200,11200,840],[24,46400,11200,700],
    [36,32600,18500,810],[46,20900,20600,770],
    [56,14500,17000,240],[62,14300,17000,135],
    [69,14020,16776,34],[76,14020,16776,34],
    [85,14800,15500,240],[90,17200,13700,360],
    [99,45400,13700,440],[109,39000,15700,1250],
    [117,34400,14400,1600],[120,34400,14400,1600]
  ]
  const i=keys.findIndex(k=>k[0]>sec)
  const a=keys[i-1],b=keys[i],f=ease((sec-a[0])/(b[0]-a[0]))
  let [x,y,u]=a.slice(1).map((v,j)=>v+f*(b[j+1]-v))
  if(sec>=90&&sec<99){
    // Track a single carriage. The train moves one world crossing per 24 seconds.
    x=((870+2320*(t%5760)/5760)%2320)*40
    y=13640
    u=48-24*ease((sec-90)/9)
  }
  u=Math.round(u)
  const w=u*43,h=u*18
  return [t,Math.max(0,Math.min(68800-w,Math.round(x-w/2))),
    Math.max(0,Math.min(28800-h,Math.round(y-h/2))),w,h,dusk]
}
if(import.meta.main){
  const fps=Number(process.argv[2]??12)
  if(!Number.isInteger(fps)||fps<=0||240%fps)throw Error('Use an integer divisor of 240 Hz')
  for(let t=0;t<28800;t+=240/fps)console.log(view(t).join(' '))
}
