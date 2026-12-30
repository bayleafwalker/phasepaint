// Transparent hit areas belong to the host. A show cannot navigate or run code.
export function inspect(svg,areas,move){
  if(!areas?.length)return ()=>{};
  svg.setAttribute('role','group');
  const layer=document.createElementNS(svg.namespaceURI,'g');
  layer.setAttribute('data-inspect','');
  svg.append(layer);
  const pct=(area,ms)=>Math.max(0,Math.min(1,(ms-area.at)/(area.end-area.at)));
  const sliders=[];
  for(const area of areas){
    const {rect:[x,y,w,h],at,end,axis,label}=area;
    const seek=t=>move(t,area.period!==undefined);
    const target=document.createElementNS(svg.namespaceURI,'rect');
    const range=end!==undefined;
    const attrs={x,y,width:w,height:h,rx:Math.min(10,h/3),fill:'#68efcf','fill-opacity':0,
      stroke:'#afffee','stroke-width':2,'stroke-opacity':0,tabindex:0,
      role:range?'slider':'button','aria-label':label};
    if(range){
      Object.assign(attrs,{'aria-valuemin':0,'aria-valuemax':100,'aria-orientation':axis==='y'?'vertical':'horizontal'});
      sliders.push([target,area]);
    }
    for(const [k,v] of Object.entries(attrs))target.setAttribute(k,v);
    target.style.cursor=!range?'pointer':axis==='y'?'ns-resize':'ew-resize';
    if(range)target.style.touchAction='none';
    const title=document.createElementNS(svg.namespaceURI,'title');
    title.textContent=label;
    target.append(title);
    layer.append(target);
    function hover(on){
      target.setAttribute('fill-opacity',on ? .09:0);
      target.setAttribute('stroke-opacity',on ? .85:0);
    }
    target.onfocus=target.onpointerenter=()=>hover(true);
    target.onblur=target.onpointerleave=()=>hover(false);
    const instant=f=>Math.round(at+(end-at)*(area.smooth ? .5-Math.sin(Math.asin(1-2*f)/3):f));
    function point(e){
      const b=target.getBoundingClientRect();
      let f=axis==='y'?(e.clientY-b.top)/b.height:(e.clientX-b.left)/b.width;
      f=Math.max(0,Math.min(1,f));
      // Inverse smoothstep maps a linear scale to eased movement.
      seek(instant(f));
    }
    if(range){
      // SVG geometry can lose capture to scrolling despite touch-action.
      // Claim only a single finger that starts on this slider.
      target.addEventListener('touchstart',e=>{
        if(e.touches.length===1&&e.cancelable)e.preventDefault();
      },{passive:false});
      target.onpointerdown=e=>{
        if(e.button!==0)return;
        target.setPointerCapture(e.pointerId);
        point(e);
      };
      target.onpointermove=e=>{if(target.hasPointerCapture(e.pointerId))point(e)};
    }else target.onclick=()=>seek(at);
    target.onkeydown=e=>{
      if(!range&&['Enter',' '].includes(e.key))seek(at);
      else if(range && ['Home','End','ArrowRight','ArrowLeft','ArrowUp','ArrowDown'].includes(e.key)){
        let f=+target.getAttribute('aria-valuenow');
        if(e.key==='Home')f=0;
        else if(e.key==='End')f=100;
        else f+=['ArrowUp','ArrowRight'].includes(e.key)?5:-5;
        f=Math.min(100,Math.max(0,f))/100;
        seek(instant(end>at?f:1-f));
      }else return;
      e.preventDefault();
    };
  }
  return (ms,air)=>{
    for(const [target,area] of sliders){
      const t=pct(area,area.period?air%area.period:ms);
      const f=area.smooth?t*t*(3-2*t):t;
      const value=String(Math.round(100*(area.end>area.at?f:1-f)));
      if(target.getAttribute('aria-valuenow')!==value)target.setAttribute('aria-valuenow',value);
    }
  };
}
