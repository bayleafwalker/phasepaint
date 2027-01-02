// Panel profiles. Times and limits are from vendor pages (see README); colours are
// nominal sRGB values, not measured pigments.
const bw = ['000000','ffffff']
const six = [...bw,'ffff00','ff0000','0000ff','00ff00']
const base = {width:800,height:480,gray:false,xalign:8,yalign:1,interval:180,maxRects:8}
export const panels = {
  // Waveshare 7.5" V2: 4 s full, 0.4 s partial. Full after at most five partials.
  mono:    {...base,inks:bw,gray:true,block:6,fullSeconds:4,partialSeconds:0.4},
  // The same panel in four-grey mode, which has no partial refresh: block 0.
  gray4:   {...base,inks:['000000','555555','aaaaaa','ffffff'],gray:true,block:0,fullSeconds:2.1},
  // Waveshare 7.3" Spectra 6: every refresh is full.
  spectra6:{...base,inks:six,block:0,fullSeconds:25},
  acep7:   {...base,inks:[...six,'ff8000'],block:0,fullSeconds:35},
}
