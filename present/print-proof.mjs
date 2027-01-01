import {execFileSync} from 'node:child_process';
import assert from 'node:assert/strict';

// Two landmarks in the 2:1 plate on each page. Text extraction alone
// cannot tell if the passing light or the last delivery mark is visible.
const marks=[
  [[.227,.566,255,212,130],[.713,.460,255,206,119]], // setting sun, lamp signal
  [[.825,.224,255,243,174],[.460,.532,246,96,61]],   // sun, boat halfway up
  [[.410,.750,255,137,120],[.569,.845,84,227,206]],  // miss, success
];
function raster(pdf,index){
  const image=execFileSync('pdftoppm',['-scale-to','1000','-f',String(index+1),'-singlefile','-'],
    {input:pdf,maxBuffer:4_000_000,timeout:15000});
  const [header,w,h]=image.toString('ascii',0,40).match(/^P6\n(\d+) (\d+)\n255\n/);
  const pixels=image.subarray(header.length);
  assert.equal(pixels.length,w*h*3);
  return {pixels,w:+w,h:+h};
}
function plate(pdf,index,expected=marks[index]){
  const {pixels,w,h}=raster(pdf,index);
  const rows=[];
  for(let y=0;y<h;y++){
    let left=+w,right=0,n=0;
    for(let x=0,i=y*w*3;x<w;x++,i+=3){
      if(Math.min(pixels[i],pixels[i+1],pixels[i+2])>=155)continue;
      if(!n++)left=x;
      right=x;
    }
    if(n>w*.6)rows.push({left,right,y});
  }
  assert(rows.length>h*.25,'Missing plate on page '+(index+1));
  const {left,right}=rows[rows.length>>1],top=rows[0].y,bottom=rows.at(-1).y;
  assert(left>w*.04&&right<w*.96&&Math.abs((right-left)/(bottom-top)-2)<.03,'Cropped plate');
  for(const [u,v,r,g,b] of expected){
    const cx=Math.round(left+u*(right-left)),cy=Math.round(top+v*(bottom-top));
    let hits=0;
    for(let y=cy-8;y<=cy+8;y++)for(let x=cx-8;x<=cx+8;x++){
      const i=(y*w+x)*3;
      if(Math.max(Math.abs(pixels[i]-r),Math.abs(pixels[i+1]-g),Math.abs(pixels[i+2]-b))<12)hits++;
    }
    assert(hits>=10,'Missing landmark '+u+','+v+' on page '+(index+1));
  }
}

export function checkDeviceSheet(pdf,format){
  const info=execFileSync('pdfinfo',['-'],{input:pdf,encoding:'utf8',timeout:15000});
  assert.match(info,/^Pages:\s+1$/m,format+' needs one page including the edition');
  const body=execFileSync('pdftotext',['-layout','-','-'],{input:pdf,encoding:'utf8',timeout:15000})
    .normalize('NFC').replace(/\s+/gu,' ');
  for(const word of ['12.250 s','Hyvää','Café','配達済み','夜間運行','Collect','arrives.'])
    assert.ok(body.includes(word),format+' lost '+word);
  assert.match(body,/\p{Script=Arabic}/u,format+' lost Arabic');
  assert.match(body,/Edition [a-f0-9]{12}/,format+' lost edition');
  assert.doesNotMatch(body,/Start check|Run again|Save offline|Save report/);
  plate(pdf,0,marks[1]);
}

// A guide can print at the reader's chosen positions. Check both plates
// on each page even when every diagram was offscreen before printing.
export function checkGuide(pdf,format,times){
  const body=execFileSync('pdftotext',['-layout','-','-'],{input:pdf,encoding:'utf8',timeout:15000});
  const pages=body.split('\f').filter(s=>s.trim()).map(s=>s.replace(/\s+/g,' '));
  assert.equal(pages.length,Math.ceil(times.length/2),format);
  assert.doesNotMatch(body,/Save a copy|Play step|Single instant|drag its timeline/);
  for(const [index,page] of pages.entries()){
    const steps=times.slice(index*2,index*2+2);
    for(const [i,t] of steps.entries()){
      assert(page.includes('Step '+(index*2+i+1)),format+' missing step '+(index*2+i+1));
      assert(page.includes((t/1000).toFixed(3)+' s'),format+' missing time '+t);
    }
    const {w,h,pixels}=raster(pdf,index);
    const bands=[];
    let rows=0,ink=0;
    for(let y=0;y<=h;y++){
      let n=0,colour=0;
      for(let x=0,i=y*w*3;x<w;x++,i+=3){
        const low=Math.min(pixels[i],pixels[i+1],pixels[i+2]);
        const high=Math.max(pixels[i],pixels[i+1],pixels[i+2]);
        if(low<180)n++;
        // The empty dark plate still has the correct dimensions. The
        // example drawings all contain brighter coloured ink inside it.
        if(high>100&&high-low>36)colour++;
      }
      if(n>w*.52){rows++;ink+=colour}
      else if(rows){if(rows>h*.17&&ink>rows*w*.01)bands.push(rows);rows=ink=0}
    }
    assert.equal(bands.length,steps.length,format+' missing diagram on page '+(index+1));
    for(const height of bands)assert(Math.abs(height/w-76/(format.endsWith('A4')?210:215.9))<.035,format+' cropped diagram');
  }
}

export function check(pdf,format){
  const body=execFileSync('pdftotext',['-layout','-','-'],{input:pdf,encoding:'utf8',timeout:15000});
  const pages=body.split('\f').filter(s=>s.trim()).map(s=>s.replace(/\s+/g,' '));
  assert.equal(pages.length,3,format);
  for(const [index,parts] of [
    ['Hold the sea still.','17.014 s','Lantern room','83 ms'],
    ['What lifts the boat?','2.0 m rise','Upper canal','Drain valve'],
    ['The last millisecond','6.889 s','Delivered','37','13']
  ].entries())for(const part of parts)assert(pages[index].includes(part),format+' page '+(index+1)+' is missing '+part);
  assert.doesNotMatch(body,/Catch the flash|Hold water|Drag either track|Start low/);
  const links=execFileSync('pdfinfo',['-url','-'],{input:pdf,encoding:'utf8',timeout:15000}).trim().split('\n').slice(1);
  assert.deepEqual(links.map(line=>line.trim().split(/\s+/)),['mole','lock','post'].map((id,i)=>
    [String(i+1),'Annotation','https://bayleafwalker.github.io/phasepaint/present/read.html#'+id]));
  for(const i of marks.keys())plate(pdf,i);
}
