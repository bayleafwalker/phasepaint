import { existsSync, mkdtempSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { parseArgs } from 'node:util';
import { asBase64, openCapture } from '../host/capture.mjs';
import { PERIOD, phase, preset, camera, worlds } from '../spatial/world.mjs';
import { boundedShader, palette } from '../spatial/gpu.mjs';
import { examples } from './demo.mjs';
import { snapshot } from './scene.mjs';

const location = relative => fileURLToPath(new URL(relative, import.meta.url));

function readLocal(path) {
  const stat = statSync(path);
  if (!stat.isFile() || stat.size > 2_000_000) throw Error('Expected a local file up to 2 MB');
  const data = readFileSync(path);
  if (data.length > 2_000_000) throw Error('The local file grew beyond 2 MB');
  return data;
}

function integer(value) {
  if (!/^\d+$/.test(value) || !Number.isSafeInteger(Number(value)))
    throw RangeError('Expected a nonnegative safe integer');
  return Number(value);
}

function paintingView(id, tick, rectangle, size = [860, 360]) {
  if (!Object.hasOwn(worlds, id)) throw Error('Unknown world ' + id);
  const world = worlds[id];
  if (!Array.isArray(size) || size.length !== 2 ||
    !size.every(n => Number.isInteger(n) && n > 0 && n <= 2048))
    throw Error('Expected a viewport of at most 2,048 samples per axis');
  let view = preset(world, 'active');
  if (rectangle) {
    if (rectangle.length !== 4) throw Error('Supply x,y,width,height for the camera');
    const [x, y, w, h] = rectangle;
    view = camera(world, x, y, w, h);
    if (view.x !== x || view.y !== y) throw Error('Camera lies outside the world');
  }
  const frame = phase(tick);
  const angle = Math.PI * 2 * frame / PERIOD;
  return {
    name: world.name, world: id, worldSize: [world.w, world.h],
    camera: view, live: world.live, size, tick, frame, phase: frame / PERIOD,
    offset: [Math.round(128 * Math.sin(angle)), Math.round(64 * Math.cos(angle)) - 64],
    inks: asBase64(palette(frame)), frozen: asBase64(palette(0)),
    shader: boundedShader(readFileSync(location('../../giga/plate.frag'), 'utf8')),
  };
}

export function publish({
  output, drawing, capture, capturePath, cue, time = 620, sample,
  world, tick = 5760000000137, rect, size,
}) {
  output = resolve(output);
  if (existsSync(output)) throw Error('Choose a new output directory');
  let recording, problem;
  try {
    if (capturePath) capture = readLocal(capturePath);
    if (capture) recording = openCapture(capture);
  } catch (error) {
    // Keep the drawing usable while making the absence of a sample obvious.
    // No path from a private workspace becomes part of the handout.
    problem = 'Recording unavailable. Reopen or replace the local recording and export again.';
  }
  const ms = sample ?? recording?.atMs;
  const signals = recording ? recording.at(ms) : null;
  const scene = snapshot(drawing, cue ?? drawing?.cues?.[0]?.id, time, signals);
  const observed = recording ? Math.min(ms, recording.durationMs) : null;
  const point = recording ? observed - observed % recording.step : null;
  scene.recording = recording
    ? 'Recorded point at ' + point + ' ms. Drawing clock at ' + time + ' ms.'
    : (problem ?? 'No recording selected.') + ' Bound values are unavailable.';
  if (world) scene.painting = paintingView(world, tick, rect, size);
  const temporary = mkdtempSync(join(dirname(output), '.' + basename(output) + '-'));
  try {
    const result = spawnSync(process.env.PP_NATIVE_PYTHON || '/usr/bin/python3',
      ['-B', location('./render.py'), temporary], {
        input: JSON.stringify(scene), encoding: 'utf8', maxBuffer: 8 * 1024 * 1024, timeout: 60_000,
      });
    if (result.error) throw result.error;
    if (result.status !== 0) throw Error(result.stderr.trim() || 'The native renderer exited without an output');
    const rendered = JSON.parse(result.stdout);
    const objectIds = scene.items.map(item => item.id);
    const connectors = Object.fromEntries(scene.items.filter(item => item.type === 'link')
      .map(({ id, endpoints, path, mark }) => [id, { endpoints, path, mark }]));
    const report = {
      format: 'phasepaint.handout/1', drawing: drawing.id, revision: drawing.revision,
      cue: scene.cue, time, point, requestedMs: ms ?? null,
      recording: recording ? 'available' : problem ? 'invalid' : 'absent',
      readings: Object.fromEntries(scene.items.filter(item => item.reading)
        .map(item => [item.id, item.reading])),
      objectIds, connectors, ...rendered,
    };
    writeFileSync(join(temporary, 'inspection.json'), JSON.stringify(report, null, 2) + '\n');
    writeFileSync(join(temporary, 'Editable.drawing.json'), JSON.stringify(drawing, null, 2) + '\n');
    if (existsSync(output)) throw Error('The output directory appeared during export');
    renameSync(temporary, output);
    return report;
  } finally {
    rmSync(temporary, { recursive: true, force: true });
  }
}

// Export every authored cue into one portable directory. Each cue keeps its
// own inspection report and editable source, while the manifest makes the
// stable cue/object IDs discoverable without opening a PDF.
export function publishAll({ output, drawing, capture, capturePath, time = 620,
  sample, world, tick = 5760000000137, rect, size }) {
  output = resolve(output);
  if (existsSync(output)) throw Error('Choose a new output directory');
  const temporary = mkdtempSync(join(dirname(output), '.' + basename(output) + '-'));
  const reports = {};
  try {
    for (const cue of drawing.cues) {
      reports[cue.id] = publish({
        output: join(temporary, cue.id), drawing, capture, capturePath,
        cue: cue.id, time, sample, world, tick, rect, size,
      });
    }
    const manifest = {
      format: 'phasepaint.handout-bundle/1', drawing: drawing.id,
      revision: drawing.revision,
      cues: drawing.cues.map(cue => ({
        id: cue.id, title: cue.title, caption: cue.caption,
        directory: cue.id, objectIds: reports[cue.id].objectIds,
        readings: reports[cue.id].readings,
        // Keep the large-painting handoff inspectable without opening every
        // PDF. A native host may seek a terapixel world directly, so the
        // manifest carries the requested tick and the resulting viewport
        // digest as data rather than relying on filenames or screenshots.
        painting: reports[cue.id].painting ? {
          world: reports[cue.id].painting.world,
          tick: reports[cue.id].painting.tick,
          worldSize: reports[cue.id].painting.worldSize,
          camera: reports[cue.id].painting.camera,
          sha256RGBA: reports[cue.id].painting.sha256RGBA,
          driver: reports[cue.id].painting.driver,
        } : null,
      })),
    };
    writeFileSync(join(temporary, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n');
    if (existsSync(output)) throw Error('The output directory appeared during export');
    renameSync(temporary, output);
    return manifest;
  } finally {
    rmSync(temporary, { recursive: true, force: true });
  }
}

function main() {
  const { values } = parseArgs({ options: {
    out: { type: 'string' }, drawing: { type: 'string' }, cue: { type: 'string' },
    run: { type: 'string' }, sample: { type: 'string' }, time: { type: 'string' },
    world: { type: 'string' }, tick: { type: 'string' }, view: { type: 'string' },
    demo: { type: 'boolean' }, allCues: { type: 'boolean' }, 'all-cues': { type: 'boolean' }, help: { type: 'boolean' },
  } });
  if (values.help) {
    console.log('node handout.mjs --out NEW_DIR (--demo | --drawing FILE) [--all-cues] [--cue ID] [--run CAPTURE] [--sample MS] [--time MS] [--world mail|field] [--tick TICK] [--view X,Y,W,H]');
    return;
  }
  const allCues = values.allCues || values['all-cues'];
  if (!values.out || (allCues
    ? (!values.demo && !values.drawing) || (values.demo && values.drawing)
    : Boolean(values.demo) === Boolean(values.drawing)))
    throw Error('Supply --out and either --demo or --drawing. Use --help for the other controls.');
  if ((values.view || values.tick) && !values.world)
    throw Error('Select --world before supplying a view or painting tick');
  const original = values.demo ? examples() : {
    drawing: JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(readLocal(values.drawing))),
  };
  const options = {
    ...original, output: values.out, capturePath: values.run,
    cue: values.cue ?? (values.demo ? 'retry' : undefined),
    sample: values.sample === undefined ? undefined : integer(values.sample),
    time: values.time === undefined ? undefined : integer(values.time),
    world: values.world,
    tick: values.tick === undefined ? undefined : integer(values.tick),
    rect: values.view?.split(',').map(integer),
  };
  if (allCues) {
    const manifest = publishAll(options);
    console.log('Wrote ' + resolve(values.out) + ' · ' + manifest.cues.length + ' cues');
  } else {
    const report = publish(options);
    console.log('Wrote ' + resolve(values.out) + ' · ' + report.cue + ' · recording ' + report.recording);
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    main();
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
