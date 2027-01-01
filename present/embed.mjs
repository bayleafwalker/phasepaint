import {figure} from './figure.mjs';
const main=document.querySelector('main');
try{
  const params=new URLSearchParams(location.search);
  const id=['mole','post','tick'].includes(params.get('show'))?params.get('show'):'lock';
  const response=await fetch('./examples/'+id+'.json');
  if(!response.ok)throw Error('Missing show data');
  const data=await response.json();
  document.title=data.title;
  const at=Math.min(data.duration,Math.max(0,Number(params.get('at'))||0));
  const air=Math.min(1e12,Math.max(0,Number(params.get('air')??at)||0));
  figure(main,data,{at,air,play:!params.has('at'),labels:params.get('labels')!=='0'});
}catch(e){main.textContent='Cannot display this figure. '+e.message}
