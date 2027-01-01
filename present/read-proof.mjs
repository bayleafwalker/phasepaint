// A synchronous probe shared by the Firefox and WebKit automation drivers.
export function checkArticle(){
  const el=q=>document.querySelector(q);
  const pin=(name,t)=>el('#'+name+' [data-at="'+t+'"]').click();
  pin('mole',17014);
  pin('lock',15100);
  pin('post',6888);
  const result=()=>el('#post [data-id=retry-result]').getAttribute('opacity');
  const before=result();
  pin('post',6889);
  return [document.querySelectorAll('.plate svg').length,
    el('#mole .value').textContent,el('#lock .value').textContent,
    before,result(),performance.getEntriesByType('resource').length];
}
export const readings=[3,'Passing light','4.0 m rise','0','1',0];

export function checkWalk(){
  const $=q=>document.querySelector(q);
  const seek=t=>{
    $('#time').value=t;
    $('#time').dispatchEvent(new Event('input'));
  };
  const water=()=>$('[data-id=sea-control] path:last-child').getAttribute('transform');
  const beam=()=>$('[data-id=lamp-control] path:last-child').getAttribute('transform');
  seek(6800);
  const a=water(),b=beam();
  seek(8400);
  const held=a===water()&&b!==beam();
  seek(12300);
  const c=water(),d=beam();
  seek(15100);
  const signal=c!==water()&&d===beam()&&$('[data-id=window] g').getAttribute('opacity')==='1';
  $('#try').click();
  const at=+$('#time').value;
  seek(6889);
  $('#back').click();
  const back=+$('#time').value;
  $('#record').click();
  seek(11800);
  $('#cancel').click();
  return [held,signal,at,back,+$('#time').value,$('h1').textContent,
    performance.getEntriesByType('resource').length];
}
export const walkReadings=[true,true,17014,15100,15100,'Catch a passing light',0];

export async function checkDevice(){
  const $=q=>document.querySelector(q);
  const wait=async ready=>{
    for(let i=0;i<80;i++){
      if(ready())return;
      await new Promise(resolve=>setTimeout(resolve,50));
    }
    throw Error('Playback check timed out at '+$('#status')?.textContent);
  };
  await wait(()=>!$('#start').disabled);
  $('#long').click();
  $('#start').click();
  await wait(()=>+$('.scrub input').value>0&&+$('.scrub input').value<12000);
  const progress=$('#pass').textContent;
  $('#start').click();
  return [progress,$('#report').hidden,$('#status').textContent.includes('incomplete'),
    Array.from(document.querySelectorAll('.specimen div'),d=>[d.lang,getComputedStyle(d).direction,
      d.clientWidth===360&&d.clientHeight===170&&d.scrollWidth<=360&&d.scrollHeight<=170]),
    performance.getEntriesByType('resource').length];
}
export const deviceReadings=['Pass 1 of 18',false,true,
  [['fi','ltr',true],['ar','rtl',true],['ja','ltr',true],['en','ltr',true]],0];

export function checkSteps(){
  const input=document.querySelector('#step-fill input');
  input.value=12250;
  input.dispatchEvent(new Event('input'));
  return Array.from(document.querySelectorAll('section input'),i=>+i.value);
}
export const stepReadings=[2750,7000,12250,17700,22100,29450];

export function checkMail(){
  const $=q=>document.querySelector(q);
  const state=()=>[+$('.transport input').value,$('.cue h2').textContent,
    $('[data-id=letter]').textContent,+$('[data-id=count-later]').textContent,
    +$('[data-id=count-sooner]').textContent,$('#receipt strong').textContent];
  const result=[state()];
  $('[data-tick="14400"]').click();
  result.push(state());
  $('#forward').click();
  result.push(state());
  $('.envelopes').dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowDown'}));
  $('#jump').click();
  result.push(state());
  $('.envelopes').dispatchEvent(new KeyboardEvent('keydown',{key:'End'}));
  result.push(state());
  return result;
}
export const mailReadings=[
  [38460,'The same finish','Letter 201',220,1,'Delivered 15,780 ticks later'],
  [14400,'The first difference','Letter 201',1,0,'Delivered 15,780 ticks later'],
  [14401,'One tick later','Letter 201',1,0,'Delivered 15,780 ticks later'],
  [19800,'A lucky letter','Letter 261',1,1,'Delivered 9,360 ticks sooner'],
  [19800,'A lucky letter','Letter B180',1,1,'Delivered at the same tick'],
];
