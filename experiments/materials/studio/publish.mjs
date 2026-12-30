// Feed a saved drawing to a static publishing pipeline. With no arguments,
// write a standalone edition of the example to standard output.
import { readFile,stat } from 'node:fs/promises';
import { example } from './example.mjs';
import { exportReader } from './present.mjs';

const [path,opening]=process.argv.slice(2);
let drawing=example;
if (path) {
  if ((await stat(path)).size>2_000_000) throw Error('Maximum drawing size is 2 MB.');
  drawing=JSON.parse(await readFile(path,'utf8'));
}
process.stdout.write(exportReader(drawing,opening ?? drawing.cues[0]?.id));
