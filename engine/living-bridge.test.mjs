import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { gunzipSync } from 'node:zlib';
import { compileNative } from '../experiments/living/native.mjs';
import { collect } from '../experiments/living/collection.mjs';
import { pack } from '../experiments/living/bundle.mjs';
import { MAX_SCENE_BYTES, MAX_LIVING_BYTES, SceneInputError, compileLivingCollection, compileLivingFile, lowerLivingScene, parseLivingScene, readLivingScene, selectLivingScene } from './living-bridge.mjs';

const fixturePath = new URL('../experiments/living/legacy.json', import.meta.url);
const source = fs.readFileSync(fixturePath);
const fixture = JSON.parse(source);

test('engine bridge reads and validates the canonical living fixture', () => {
  assert.deepEqual(readLivingScene(fixturePath), fixture);
  assert.deepEqual(parseLivingScene(source), fixture);
});

test('engine bridge keeps parse failures and schema paths explicit', () => {
  assert.throws(() => parseLivingScene(Buffer.from('{"version":1')), error =>
    error instanceof SceneInputError && error.code === 'json' && error.path === '$');
  const malformed = structuredClone(fixture);
  malformed.layers[1].clock = 'absent';
  assert.throws(() => parseLivingScene(Buffer.from(JSON.stringify(malformed))), error =>
    error instanceof SceneInputError && error.code === 'schema' && error.path === 'layers[1].clock');
});

test('engine bridge rejects oversized input before JSON parsing or allocation', () => {
  assert.throws(() => parseLivingScene(Buffer.alloc(MAX_SCENE_BYTES + 1)), error =>
    error instanceof SceneInputError && error.code === 'size-limit');
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'phasepaint-engine-'));
  const oversized = path.join(directory, 'oversized.json');
  try {
    const fd = fs.openSync(oversized, 'w');
    fs.ftruncateSync(fd, MAX_SCENE_BYTES + 1);
    fs.closeSync(fd);
    assert.throws(() => readLivingScene(oversized), error => error.code === 'size-limit');
  } finally {
    fs.rmSync(directory, { recursive: true, force: true });
  }
});

test('engine lowering delegates to the canonical native compiler byte for byte', () => {
  const lowered = lowerLivingScene(fixture);
  assert.deepEqual(lowered, compileNative(fixture));
  const qfp = gunzipSync(lowered);
  assert.equal(qfp.readUInt32LE(0), 0x31504651);
  assert.equal(qfp.readUInt32LE(4), 1720);
  assert.equal(qfp.readUInt32LE(8), 720);
  assert.equal(qfp.readUInt32LE(12), 384);
});

test('engine CLI input selects one verified scene from single and collection bundles', async () => {
  assert.deepEqual(await selectLivingScene(await pack(fixture)), fixture);
  const second = structuredClone(fixture);
  second.id = 'second';
  const collection = await collect([fixture, second]);
  await assert.rejects(() => selectLivingScene(collection), /collection has multiple scenes/);
  assert.deepEqual(await selectLivingScene(collection, 'second'), second);
  await assert.rejects(() => selectLivingScene(collection, 'missing'), /was not found/);
  assert.throws(() => parseLivingScene(Buffer.alloc(MAX_SCENE_BYTES + 1)), error => error.code === 'size-limit');
  await assert.rejects(() => selectLivingScene(Buffer.alloc(MAX_LIVING_BYTES + 1)), error => error.code === 'size-limit');
});

test('engine CLI writes a named QFP gzip and refuses a non-QFP or existing output', async () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'phasepaint-engine-cli-'));
  const inputPath = path.join(directory, 'fixture.living');
  const outputPath = path.join(directory, 'selected.qfp.gz');
  try {
    fs.writeFileSync(inputPath, await pack(fixture));
    const result = await compileLivingFile(inputPath, outputPath);
    assert.equal(result.id, fixture.id);
    assert.deepEqual(fs.readFileSync(outputPath), lowerLivingScene(fixture));
    await assert.rejects(() => compileLivingFile(inputPath, path.join(directory, 'wrong.qfp')),
      error => error instanceof SceneInputError && error.code === 'extension');
    await assert.rejects(() => compileLivingFile(inputPath, outputPath), /EEXIST/);
  } finally {
    fs.rmSync(directory, { recursive: true, force: true });
  }
});

test('engine CLI compiles every collection scene to stock named QFP files', async () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'phasepaint-engine-collection-'));
  const inputPath = path.join(directory, 'collection.living');
  const outputDirectory = path.join(directory, 'packs');
  const second = structuredClone(fixture);
  second.id = 'second';
  try {
    fs.writeFileSync(inputPath, await collect([fixture, second]));
    const outputs = await compileLivingCollection(inputPath, outputDirectory);
    assert.deepEqual(outputs.map(item => item.id), ['reed-light', 'second']);
    assert.deepEqual(fs.readFileSync(path.join(outputDirectory, 'reed-light.qfp.gz')), lowerLivingScene(fixture));
    assert.deepEqual(fs.readFileSync(path.join(outputDirectory, 'second.qfp.gz')), lowerLivingScene(second));
    await assert.rejects(() => compileLivingCollection(inputPath, outputDirectory), /EEXIST/);
  } finally {
    fs.rmSync(directory, { recursive: true, force: true });
  }
});

test('collection CLI reports every emitted file and rejects missing option values', async () => {
  const {spawnSync}=await import('node:child_process');
  const {fileURLToPath}=await import('node:url');
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'living-output-'));
  const invoke=(...args)=>spawnSync(process.execPath,[
    fileURLToPath(new URL('living-bridge.mjs',import.meta.url)),
    fileURLToPath(new URL('../experiments/living/collection.living',import.meta.url)), ...args
  ],{encoding:'utf8'});
  try {
    const run=invoke('--collection-dir',path.join(dir,'packs'));
    assert.equal(run.status,0,run.stderr);
    for(const id of ['reed-light','north-mole'])assert(run.stdout.includes('Compiled '+id+' ('));
    assert(!run.stdout.includes('undefined'));
    assert.equal(invoke('--out','--scene','reed-light').status,1);
  } finally { fs.rmSync(dir,{recursive:true,force:true}); }
});

test('custom CLI profile compiles actual reported ticks and rejects missing drivers', async t => {
  const {main} = await import('./living-bridge.mjs');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(),'living-profile-'));
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  const input = path.join(dir,'source.living'), file = path.join(dir,'drivers.json');
  const output = path.join(dir,'demo.qfp.gz');
  const scene = readLivingScene(new URL('../experiments/living/scene.json',import.meta.url));
  const drivers = [{id:'sway',seconds:[160,351],offset:[0,1]}, {id:'glow',seconds:[1,2],offset:[1,4]}];
  fs.writeFileSync(input,await pack(scene));
  const args=[input,'--out',output,'--drivers',file,'--hz'];
  fs.writeFileSync(file,'[]');
  await assert.rejects(main([...args,'144']),/every clock/);
  await assert.rejects(main([...args,'0']),/rate/);
  assert.equal(fs.existsSync(output),false);
  fs.writeFileSync(file,JSON.stringify(drivers));
  const {profile}=await main([...args,'144']);
  assert.deepEqual(profile.errors[0].speedError,['-7','1287']);
  assert.equal(profile.loop,'792');
  assert.deepEqual(fs.readFileSync(output),compileNative(scene,{drivers,hz:144}));
  if(process.env.PLAYER){
    const {execFileSync}=await import('node:child_process');
    const {render}=await import('../experiments/living/render.mjs');
    for(const tick of [0,17,66,791,792]){
      const raw=execFileSync(process.env.PLAYER,['--seek','demo',String(tick)],{
        env:{...process.env,PP_PACK_DIR:dir},maxBuffer:6000000});
      const frame=render(scene,{sway:[tick,66],glow:[tick+18,72]});
      for(let y=0;y<scene.height;y++){
        assert.deepEqual(raw.subarray(y*6880,y*6880+256),Buffer.from(frame.subarray(y*256,(y+1)*256)));
      }
    }
  }
});
