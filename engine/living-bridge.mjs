import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { validate } from '../experiments/living/validate.mjs';
import { compileNative, exportNative } from '../experiments/living/native.mjs';
import { readCollection } from '../experiments/living/collection.mjs';

export const MAX_SCENE_BYTES = 64 * 1024;
export const MAX_LIVING_BYTES = 1024 * 1024;

export class SceneInputError extends Error {
  constructor(path, code, message) {
    super(`${path}: ${message}`);
    this.name = 'SceneInputError';
    this.path = path;
    this.code = code;
  }
}

/** Parse and validate the canonical living-scene JSON without allocating past its limit. */
export function parseLivingScene(input) {
  const bytes = Buffer.isBuffer(input) ? input : Buffer.from(input);
  if (bytes.length > MAX_SCENE_BYTES) {
    throw new SceneInputError('$', 'size-limit', `input exceeds ${MAX_SCENE_BYTES} bytes`);
  }
  let scene;
  try {
    scene = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
  } catch (error) {
    throw new SceneInputError('$', 'json', `invalid or truncated JSON (${error.message})`);
  }
  try {
    validate(scene);
  } catch (error) {
    const message = String(error.message || error);
    const colon = message.indexOf(':');
    throw new SceneInputError(colon < 0 ? '$' : message.slice(0, colon), 'schema', colon < 0 ? message : message.slice(colon + 1).trim());
  }
  return scene;
}

/** Read a bounded manifest by descriptor so an oversized file is rejected before allocation. */
export function readLivingScene(path) {
  return parseLivingScene(readBounded(path, MAX_SCENE_BYTES));
}

/** Lower a validated canonical scene through the existing offline native compiler. */
export function lowerLivingScene(scene) {
  validate(scene);
  return compileNative(scene);
}

function readBounded(pathname, limit) {
  const fd = fs.openSync(pathname, 'r');
  try {
    const size = fs.fstatSync(fd).size;
    if (size > limit) throw new SceneInputError('$', 'size-limit', `input exceeds ${limit} bytes`);
    const bytes = Buffer.alloc(size);
    let offset = 0;
    while (offset < size) {
      const count = fs.readSync(fd, bytes, offset, size - offset, offset);
      if (count === 0) throw new SceneInputError('$', 'truncated-input', 'file ended during read');
      offset += count;
    }
    return bytes;
  } finally {
    fs.closeSync(fd);
  }
}

/** Open a verified .living single-scene bundle or collection and select one scene. */
export async function selectLivingScene(bytes, sceneId) {
  if (bytes.byteLength > MAX_LIVING_BYTES) {
    throw new SceneInputError('$', 'size-limit', `input exceeds ${MAX_LIVING_BYTES} bytes`);
  }
  let scenes;
  try {
    scenes = await readCollection(new Uint8Array(bytes));
  } catch (error) {
    throw new SceneInputError('$', 'bundle', error.message);
  }
  if (sceneId === undefined && scenes.length === 1) return scenes[0];
  if (sceneId === undefined) {
    throw new SceneInputError('--scene', 'required', `collection has multiple scenes: ${scenes.map(scene => scene.id).join(', ')}`);
  }
  const scene = scenes.find(candidate => candidate.id === sceneId);
  if (!scene) throw new SceneInputError('--scene', 'missing-reference', `scene ${sceneId} was not found`);
  return scene;
}

/** Compile one .living input to a named native QFP gzip output. */
export async function compileLivingFile(inputPath, outputPath, sceneId, options) {
  if (!outputPath.endsWith('.qfp.gz')) {
    throw new SceneInputError('--out', 'extension', 'output filename must end in .qfp.gz');
  }
  const input = readBounded(inputPath, MAX_LIVING_BYTES);
  const scene = await selectLivingScene(input, sceneId);
  const { pack: output, profile } = exportNative(scene, options);
  fs.writeFileSync(outputPath, output, { flag: 'wx' });
  return { id: scene.id, outputPath, bytes: output.length, profile };
}

/** Compile every scene in a verified .living file to stock native packs. */
export async function compileLivingCollection(inputPath, outputDirectory, options) {
  const input = readBounded(inputPath, MAX_LIVING_BYTES);
  let scenes;
  try {
    scenes = await readCollection(new Uint8Array(input));
  } catch (error) {
    throw new SceneInputError('$', 'bundle', error.message);
  }
  fs.mkdirSync(outputDirectory, { recursive: false });
  const outputs = [];
  try {
    for (const scene of scenes) {
      validate(scene);
      const outputPath = path.join(outputDirectory, `${scene.id}.qfp.gz`);
      const { pack: bytes, profile } = exportNative(scene, options);
      fs.writeFileSync(outputPath, bytes, { flag: 'wx' });
      outputs.push({ id: scene.id, outputPath, bytes: bytes.length, profile });
    }
    return outputs;
  } catch (error) {
    fs.rmSync(outputDirectory, { recursive: true, force: true });
    throw error;
  }
}

export async function main(args = process.argv.slice(2)) {
  let inputPath;
  let outputPath;
  let collectionDirectory;
  let sceneId;
  let hz, exact=false;
  let driverFile;
  for (let i = 0; i < args.length; i++) {
    if (['--scene','--out','--collection-dir','--hz','--drivers'].includes(args[i]) &&
        (!args[i+1] || args[i+1].startsWith('--'))) {
      throw new SceneInputError(args[i], 'argument', 'missing value');
    }
    if (args[i] === '--exact') exact=true;
    else if (args[i] === '--hz') {
      const rate = args[++i];
      if (!/^[1-9][0-9]{0,3}$/.test(rate) || Number(rate) > 1000)
        throw new SceneInputError('--hz', 'argument', 'expected a rate from 1 to 1000');
      hz = Number(rate);
    }
    else if (args[i] === '--drivers') driverFile = args[++i];
    else if (args[i] === '--scene') sceneId = args[++i];
    else if (args[i] === '--out') outputPath = args[++i];
    else if (args[i] === '--collection-dir') collectionDirectory = args[++i];
    else if (args[i].startsWith('-')) throw new SceneInputError(args[i], 'argument', 'unknown option');
    else if (inputPath === undefined) inputPath = args[i];
    else throw new SceneInputError(args[i], 'argument', 'unexpected positional argument');
  }
  if (!inputPath || (outputPath === undefined) === (collectionDirectory === undefined) ||
      (collectionDirectory !== undefined && (sceneId !== undefined || driverFile !== undefined))) {
    throw new SceneInputError('usage', 'usage', 'node engine/living-bridge.mjs INPUT.living [--exact] [--hz RATE] (--out OUTPUT.qfp.gz [--scene ID] [--drivers FILE.json] | --collection-dir NEW_DIRECTORY)');
  }
  if (collectionDirectory) return compileLivingCollection(inputPath, collectionDirectory, {hz,exact});
  const drivers = driverFile ? JSON.parse(readBounded(driverFile, MAX_SCENE_BYTES)) : undefined;
  return compileLivingFile(inputPath, outputPath, sceneId, {hz, drivers,exact});
}

if (typeof process !== 'undefined' && process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().then(outputs => {
    for (const result of Array.isArray(outputs) ? outputs : [outputs]) {
      process.stdout.write(`Compiled ${result.id} (${result.bytes} bytes) to ${result.outputPath}\n`);
      process.stdout.write(JSON.stringify(result.profile)+'\n');
    }
  }).catch(error => {
    process.stderr.write(`${error.message}\n`);
    process.exitCode = 1;
  });
}
