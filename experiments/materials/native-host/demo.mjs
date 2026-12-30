// A public multilingual exercise. Save both files to edit them in the desk.
import { example } from '../studio/example.mjs';
import { makeCapture } from '../host/capture.mjs';
import { simulate } from '../queue/model.mjs';
import { record } from '../recording/trace.mjs';

export function examples() {
  const drawing = structuredClone(example);
  drawing.id = 'postal-handout';
  drawing.title = 'Letters after dark across readers';
  const [inbox, worker, delivered] = drawing.items;
  Object.assign(inbox, { text: 'Saapuneet\nHyvää yötä', lang: 'fi', size: 19, h: 106 });
  Object.assign(worker, { text: 'صندوق الفرز\nوردية 357', lang: 'ar', size: 22, h: 106 });
  Object.assign(delivered, { text: '配達済み\n夜間運行', lang: 'ja', size: 24, h: 106 });
  const cue = drawing.cues.find(cue => cue.id === 'retry');
  cue.title = 'Read the route at ten seconds';
  cue.items.find(item => item.id === 'note-2').text = 'e\u0301 · a label with <literal text>';
  cue.items.push({
    id: 'retry-underline', type: 'ink', tone: 'amber', width: 5,
    points: [[70, 165], [150, 164], [201, 168]],
  });
  const rows = simulate().samples;
  const frames = record(rows.length, 8, 100, i => rows[i]);
  return { drawing, capture: makeCapture('Retries', 10000, frames) };
}
