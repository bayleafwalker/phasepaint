import { MAX_POSES } from './clocks.mjs';
import { createHash } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { validate } from './validate.mjs';
import { ripple } from './ripple.mjs';

const FORMAT = 'phasepaint-generated-layer';
const VERSION = 1;
const MAX_SAMPLES = 8 * 1024 * 1024;

function sha256(bytes) {
  return createHash('sha256').update(bytes).digest('hex');
}

function layerAndClock(scene, layerId) {
  validate(scene);
  if (typeof layerId !== 'string') throw new TypeError('layerId must be a string');
  const layer = scene.layers.find((item) => item.id === layerId);
  if (!layer) throw new RangeError(`unknown layer id: ${layerId}`);
  if (layer.kind !== 'ripple') throw new TypeError(`layer ${layerId} is not a ripple recipe`);
  const clock = scene.clocks.find((item) => item.id === layer.clock);
  if (!clock) throw new TypeError(`ripple layer ${layerId} has no clock`);
  return { layer, clock };
}

/** Bake one seeded ripple recipe into a deterministic, cropped portable asset. */
export function generateLayer(scene, layerId) {
  const { layer, clock } = layerAndClock(scene, layerId);
  const [, , width, height] = layer.rect;
  const poses = layer.poses ?? clock.period;
  if (poses > MAX_POSES || width * height * poses > MAX_SAMPLES) {
    throw new RangeError(`bake exceeds ${MAX_POSES} phases or 8 MiB of coverage`);
  }
  const recipe = {
    kind: 'ripple',
    version: VERSION,
    seed: layer.seed,
    rect: [...layer.rect],
    clock: { ...clock },
    cycleLength: poses,
  };
  const crop = { width, height };
  const local = { ...layer, rect: [0, 0, width, height] };
  const frames = Array.from({ length: poses }, (_, tick) => {
    const cropped = ripple(crop, local, tick, poses);
    return { sha256: sha256(cropped), base64: Buffer.from(cropped).toString('base64') };
  });
  return {
    format: FORMAT,
    version: VERSION,
    source: {
      sceneSha256: sha256(Buffer.from(JSON.stringify(scene), 'utf8')),
      layerId,
    },
    recipe,
    asset: { width, height, frames },
  };
}

/** Rebuild and compare every provenance and frame field in a generated asset. */
export function verifyGeneratedLayer(scene, layerId, artifact) {
  const expected = generateLayer(scene, layerId);
  if (JSON.stringify(artifact) !== JSON.stringify(expected)) {
    throw new Error('generated layer does not match the scene, recipe, or frame hashes');
  }
  return { ok: true, layerId, frames: expected.asset.frames.length, width: expected.asset.width, height: expected.asset.height };
}

async function main(args) {
  const verify = args[0] === '--verify';
  const values = verify ? args.slice(1) : args;
  if (values.length !== 3) {
    throw new Error('usage: node generate.mjs [--verify] SCENE.json LAYER_ID ASSET.json');
  }
  const [scenePath, layerId, assetPath] = values;
  const scene = JSON.parse(await readFile(scenePath, 'utf8'));
  if (verify) {
    const artifact = JSON.parse(await readFile(assetPath, 'utf8'));
    console.log(JSON.stringify(verifyGeneratedLayer(scene, layerId, artifact)));
  } else {
    const artifact = generateLayer(scene, layerId);
    await writeFile(assetPath, `${JSON.stringify(artifact, null, 2)}\n`, { flag: 'wx' });
    console.log(`Baked ${layerId}: ${artifact.asset.frames.length} frames, ${artifact.asset.width}×${artifact.asset.height}`);
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  main(process.argv.slice(2)).catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
}
