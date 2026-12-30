// Explicit source seams for the two direct-file editions.
import assert from 'node:assert/strict';

export function swap(s,needle,value,n=1) {
  const parts=s.split(needle);
  assert.equal(parts.length,n+1,'Changed host fragment: '+needle);
  return parts.join(value);
}

export function cut(s,left,right,replacement='') {
  const start=s.indexOf(left), end=s.indexOf(right,start+left.length);
  assert.ok(start>=0 && end>start && s.lastIndexOf(left)===start && s.lastIndexOf(right)===end,
    'Changed host block: '+left+' … '+right);
  return s.slice(0,start)+replacement+s.slice(end);
}

export function moduleBody(name,body,exports) {
  const seen=[];
  body=body.replace(/^export ((?:async )?(?:class|function|const) (\w+))/gm,(_,declaration,id)=>{
    seen.push(id);
    return declaration;
  });
  assert.deepEqual(seen,exports,'Review exports in '+name);
  return 'const '+name+'=(()=>{\n'+body+'\nreturn {'+seen.join(',')+'};\n})();\n';
}

export function tracePart(text){
  const trace=cut(text('recording/trace.mjs'),'export function record(','export function read(');
  return moduleBody('traceModule',trace,['read']);
}

export function drawingParts(text){
  return [
    moduleBody('drawingModule',text('studio/reader.mjs'),['validateDrawing','drawScene']),
    moduleBody('signalModule',text('host/signals.mjs'),['queueSignals']),
    moduleBody('captureModule',swap(swap(text('host/capture.mjs'),
      "import {read} from '../recording/trace.mjs';","const {read}=traceModule;"),
      "import {queueSignals} from './signals.mjs';","const {queueSignals}=signalModule;"),
      ['asBase64','makeCapture','openCapture']),
  ];
}
