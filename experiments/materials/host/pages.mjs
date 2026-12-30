import {publication,checkedRow} from './figure.mjs';
import {cueFor} from './time.mjs';
const main=document.querySelector('#page'), printButton=document.querySelector('#print');
function add(parent,tag,text) {
  const child=document.createElement(tag);child.textContent=text;parent.append(child);return child;
}
try{
  const {score,load}=await publication('runs/views.json');
  if (printButton) {
    for(const entry of score.cues){
      const {cue,trace,info}=await load(entry.id);
      const values=checkedRow(trace,cue.atMs), box=add(main,'article','');
      add(box,'h2',cue.heading);
      add(box,'p',cue.caption);
      const measurements=add(box,'dl','');
      ['Arrived','Waiting','At work','On delay','Delivered','Dead'].forEach((label,i)=>{
        const col=add(measurements,'div','');
        add(col,'dt',label);add(col,'dd',String(values[i]));
      });
      const {rate,bad,limit,classified,outage}=info.rules;
      const title=[(cue.atMs/1000).toFixed(1)+' s',rate+'/s',bad?'1 in 10 invalid':'all valid',limit===1?'one attempt':'up to three tries'];
      if(outage)title.push('4–6 s outage');
      if(classified)title.push('skip permanent errors');
      const link=add(box,'a',title.join(' · '));
      link.href='figure.html#'+cue.id;
    }
    printButton.disabled=false;printButton.onclick=()=>window.print();
  } else {
    function show(){
      main.replaceChildren();
      const cue=cueFor(score.cues,location.hash.slice(1)||score.start);
      add(main,'h1',cue.heading);add(main,'p',cue.caption);
      const el=add(main,'phase-figure','');
      el.setAttribute('view',cue.id);
      document.querySelector('#back').href='index.html#'+cue.id;
    }
    show();
    window.onhashchange=()=>{try{show();}catch{main.textContent='Unknown view.';}};
  }
} catch{ main.textContent='Unable to open the requested recording. Check the publication files.'; }
