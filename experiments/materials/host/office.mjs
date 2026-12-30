import {example} from '../studio/example.mjs';
import {validateDrawing} from '../studio/reader.mjs';

// A presenter edits the desk's example once. The result is ordinary editable
// drawing data. A different drawing supplied by the presenter passes through
// unchanged, even if its objects happen to use these same IDs.
export function office(){
  const d=structuredClone(example);
  d.id='sorting-office';
  d.title='The sorting office';
  const retry=d.cues.find(c=>c.id==='retry');
  const review=d.cues.find(c=>c.id==='drain');
  const dead={...review.items.find(o=>o.id==='review'),id:'rejected',x:695};
  retry.items=retry.items.filter(o=>o.id!=='note-2');
  retry.items.push(dead,{...review.items.find(o=>o.id==='send-review'),id:'reject',to:dead.id});
  d.items.push({id:'counter',type:'text',x:695,y:46,w:200,h:96,tone:'graphite',
    size:22,text:'Received',align:'center',lang:'en'});
  const edits={
    'heading-1':{w:610,text:'Through the sorting office'},
    'heading-2':{w:610,text:'Where did the letters go?'},
    'heading-3':{w:610,text:'Set aside for review'},
    'folio':{w:610},
  };
  const bindings=new Map(Object.entries({
    counter:'arrived',inbox:'waiting',worker:'busy',delivered:'done',
    shelf:'delayed',review:'dead',rejected:'dead'
  }));
  for(const item of [...d.items,...d.cues.flatMap(c=>c.items)]){
    if(Object.hasOwn(edits,item.id))Object.assign(item,edits[item.id]);
    const signal=bindings.get(item.id);
    if(signal)item.binding={signal,type:'u32',unit:signal==='busy'?'workers':'messages'};
  }
  return validateDrawing(d);
}
