import { gzipSync } from 'node:zlib';
import {lifeProfile} from './lifeblood.mjs';
import {profileFor, sample, poseCount} from './drivers.mjs';
import { render, renderValidated, prepare } from './render.mjs';
import { validate } from './validate.mjs';
import { articulatedBounds } from './articulated.mjs';
import { maskCoverage } from './masks.mjs';

const WIDTH = 1720, HEIGHT = 720, PIXELS = WIDTH * HEIGHT, PERIOD = 384;
const words = values => {
  const out = Buffer.alloc(values.length * 4);
  values.forEach((value, i) => out.writeUInt32LE(value >>> 0, i * 4));
  return out;
};
const color = hex => [1, 3, 5].map(i => Number.parseInt(hex.slice(i, i + 2), 16));
const colorWord = hex => Number.parseInt(hex.slice(1), 16);
const gcd = (a, b) => b === 0 ? a : gcd(b, a % b);
const lcm = (a, b) => (a / gcd(a, b)) * b;

function sweptRect(scene, layer) {
  if (layer.kind === 'articulated') return articulatedBounds(scene, layer);
  const [left, top, width, height] = layer.rect;
  if (layer.kind !== 'pose') return [left, top, left + width, top + height];
  let minX = left, minY = top, maxX = left + width, maxY = top + height;
  for (const [dx, dy] of layer.path) {
    minX = Math.min(minX, left + dx); minY = Math.min(minY, top + dy);
    maxX = Math.max(maxX, left + dx + width); maxY = Math.max(maxY, top + dy + height);
  }
  return [minX, minY, maxX, maxY];
}
const intersects = (a, b) => a[0] < b[2] && b[0] < a[2] && a[1] < b[3] && b[1] < a[3];

function animatedComponents(scene, animated, profile) {
  const bounds = animated.map(({ layer }) => sweptRect(scene, layer));
  const seen = new Set(), components = [];
  for (let start = 0; start < animated.length; start++) {
    if (seen.has(start)) continue;
    const stack = [start], members = [];
    seen.add(start);
    while (stack.length) {
      const current = stack.pop();
      members.push(animated[current]);
      for (let other = 0; other < animated.length; other++) {
        if (seen.has(other) || !intersects(bounds[current], bounds[other])) continue;
        seen.add(other); stack.push(other);
      }
    }
    members.sort((a, b) => a.index - b.index);
    const clocks = new Set(members.map(({layer})=>layer.clock));
    const direct = profile.exact && clocks.size === 1;
    let period = 1;
    for (const { layer } of members) {
      const clock = profile.clocks.find(item => item.id === layer.clock);
      // A shared input needs only its authored boundaries. A crossing
      // between independent inputs needs the full joint sample sequence.
      const slots = direct ? poseCount(layer) ?? scene.clocks.find(c=>c.id===layer.clock).period : clock.period;
      if (slots > PERIOD) throw new Error(`unsupported native clock for ${layer.id}`);
      period = lcm(period, slots);
      if (period > PERIOD) {
        throw new Error(members.length > 1
          ? `overlapping animated layers have an LCM above ${PERIOD} ticks`
          : `unsupported native clock for ${layer.id}`);
      }
    }
    const driver = direct ? profile.clocks.find(c=>c.id===members[0].layer.clock)
      : {modulus:period,step:1%period,offset:0};
    components.push({ members, period, direct, driver });
  }
  return components;
}

function compileComponent(scene, component, staticPlate, staticOrder, clocks) {
  const pixels = scene.width * scene.height;
  const ownerBytes = component.period * pixels;
  const owners = new Uint8Array(ownerBytes);
  const touched = new Uint8Array(pixels);
  for (let tick = 0; tick < component.period; tick++) {
    const row = tick * pixels;
    const input = Object.fromEntries(clocks.map(c => {
      if (component.direct) return [c.id,[tick,component.period]];
      if (c.modulus) return [c.id,[(tick*c.step+c.offset)%c.modulus,c.modulus]];
      return [c.id,[(tick+c.offset)%c.period,c.period]];
    }));
    for (const { layer, index } of component.members) {
      const frame = renderValidated(scene, input, layer.id);
      const owner = index + 1;
      for (let pixel = 0; pixel < pixels; pixel++) {
        if (frame[pixel * 4 + 3] === 0) continue;
        owners[row + pixel] = owner;
        if (owner > staticOrder[pixel]) touched[pixel] = 1;
      }
    }
  }

  // A signature stores the final visible RGB at this pixel for each tick.
  // This folds static plates and all overlapping animation into one opaque
  // track entry, avoiding the native format's transparent-to-base semantics.
  const layerColors = scene.layers.map(layer => colorWord(layer.color));
  const bySignature = new Map(), signatureColors = [];
  for (let pixel = 0; pixel < pixels; pixel++) {
    if (!touched[pixel]) continue;
    let signature = '';
    const y = Math.floor(pixel / scene.width), x = pixel % scene.width;
    const baseColor = staticPlate.readUInt32BE((y * WIDTH + x) * 4) >>> 8;
    for (let tick = 0; tick < component.period; tick++) {
      const owner = owners[tick * pixels + pixel];
      const visibleColor = owner > staticOrder[pixel] ? layerColors[owner - 1] : baseColor;
      let token = signatureColors.indexOf(visibleColor);
      if (token < 0) { token = signatureColors.length; signatureColors.push(visibleColor); }
      signature += String.fromCharCode(token);
    }
    let positions = bySignature.get(signature);
    if (positions === undefined) { positions = []; bySignature.set(signature, positions); }
    positions.push(y * WIDTH + x);
  }

  const signatures = [...bySignature];
  const parts = [];
  for (let start = 0; start < signatures.length; start += 256) {
    const group = signatures.slice(start, start + 256), paletteWords = group.length * 16;
    if (paletteWords > 4096) throw new Error('native palette exceeds 4096 words');
    const entries = group.flatMap(([trace, offsets], bank) => offsets.map(offset => [offset, bank, trace]));
    const ramp = Buffer.alloc(paletteWords * 24 * 4);
    for (const [bank, [trace]] of group.entries()) for (let phase = 0; phase < PERIOD; phase++) {
      const nativeTick = Math.ceil(phase * component.period / PERIOD) % component.period;
      const token = trace.charCodeAt(nativeTick);
      const rgb = signatureColors[token];
      const at = ((phase >> 4) * paletteWords + bank * 16 + (phase & 15)) * 4;
      ramp[at] = (rgb >> 16) & 255; ramp[at + 1] = (rgb >> 8) & 255;
      ramp[at + 2] = rgb & 255; ramp[at + 3] = 255;
    }
    entries.sort((a, b) => a[0] - b[0]);
    const offsets = entries.map(([offset]) => offset), keys = entries.map(([, bank]) => bank * 16);
    const stepTable = Array.from({ length: PERIOD }, (_, i) => i);
    parts.push({ period: component.period, driver:component.driver,
      data: Buffer.concat([words([entries.length, paletteWords, 24]), words(offsets), words(keys), ramp, words(stepTable)]) });
  }
  return parts;
}

/** Compile a bounded scene into a full size native QFP1 pack. */
export function compileNative(scene, options={}) {
  return exportNative(scene,options).pack;
}

export function exportNative(scene, {drivers,hz,exact=false}={}) {
  validate(scene);
  if(typeof exact!=='boolean')throw Error('Expected boolean exact option');
  const profile=(exact?lifeProfile:profileFor)(scene,drivers,hz);
  if (scene.width > 256 || scene.height > 128 || scene.width * scene.height > 32768) {
    throw new Error('native diagnostic scenes must be at most 256x128 and 32768 pixels');
  }
  const first = scene.layers[0];
  if (!first || first.kind !== 'plate' || first.rect[0] !== 0 || first.rect[1] !== 0 ||
      first.rect[2] !== scene.width || first.rect[3] !== scene.height) {
    throw new Error('native proof requires a full-scene first plate');
  }

  prepare(scene);
  // Fold every static plate in scene order into the immutable native base.
  const plate = Buffer.alloc(PIXELS * 4);
  const staticOrder = new Int16Array(scene.width * scene.height);
  staticOrder.fill(1);
  const layers = scene.layers;
  const firstColor = color(first.color);
  for (let pixel = 0; pixel < PIXELS; pixel++) {
    const at = pixel * 4;
    plate[at] = firstColor[0]; plate[at + 1] = firstColor[1];
    plate[at + 2] = firstColor[2]; plate[at + 3] = 255;
  }
  for (let index = 0; index < layers.length; index++) {
    const layer = layers[index];
    if (layer.kind !== 'plate' && layer.kind !== 'mask') continue;
    const [left, top, width, height] = layer.rect, rgb = color(layer.color);
    const coverage = layer.kind === 'mask' ? maskCoverage(scene, layer) : null;
    for (let y = top; y < top + height; y++) for (let x = left; x < left + width; x++) {
      const pixel = y * scene.width + x;
      if (coverage && coverage[pixel] === 0) continue;
      const at = (y * WIDTH + x) * 4;
      plate[at] = rgb[0]; plate[at + 1] = rgb[1]; plate[at + 2] = rgb[2]; plate[at + 3] = 255;
      staticOrder[pixel] = index + 1;
    }
  }

  const animated = layers.flatMap((layer, index) => layer.kind === 'plate' || layer.kind === 'mask' ? [] : [{ layer, index }]);
  const components = animatedComponents(scene, animated, profile);
  const work = scene.width * scene.height * components.reduce(
    (sum, group) => sum + group.period * group.members.length, 0);
  if (work > 64_000_000) throw new RangeError('native bake exceeds 64 million layer pixels');
  const tracks = components.flatMap(component => compileComponent(scene, component, plate, staticOrder, profile.clocks));
  if (tracks.length < 1 || tracks.length > 64) throw new Error('native proof requires 1..64 animated tracks');
  const clockBlock = Buffer.concat([words([0x534b4c43]), words(tracks.map(track => track.period))]);
  const tint = Buffer.concat([words([0x544e4954]), words(tracks.map(() => 1))]);
  const header = words([0x31504651, WIDTH, HEIGHT, PERIOD, tracks.length, 0]);
  const blocks = [header, plate, ...tracks.map(track => track.data), Buffer.alloc(PERIOD * 4), clockBlock, tint];
  if (exact) blocks.push(words([0x3130464c,profile.hz,...tracks.flatMap(({driver,period})=>
    [driver.modulus,driver.step,driver.offset,period])]));
  if (blocks.reduce((sum, block) => sum + block.length, 0) > 32 * 1024 * 1024) {
    throw new RangeError('decoded pack exceeds the 32 MiB native loader limit');
  }
  return {pack:gzipSync(Buffer.concat(blocks), { level: 6, mtime: 0 }),profile};
}

export function referenceFrame(scene, tick) {
  const frame = render(scene, sample(scene,tick));
  const out = Buffer.alloc(PIXELS * 4);
  const sky = color(scene.layers[0].color);
  for (let i = 0; i < PIXELS; i++) {
    out[i * 4] = sky[0]; out[i * 4 + 1] = sky[1]; out[i * 4 + 2] = sky[2]; out[i * 4 + 3] = 255;
  }
  for (let y = 0; y < scene.height; y++) {
    const from = y * scene.width * 4, to = y * WIDTH * 4;
    Buffer.from(frame.buffer, frame.byteOffset + from, scene.width * 4).copy(out, to);
  }
  return out;
}
