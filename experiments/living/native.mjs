import { gzipSync } from 'node:zlib';
import { render } from './render.mjs';
import { validate } from './validate.mjs';

const WIDTH = 1720, HEIGHT = 720, PIXELS = WIDTH * HEIGHT, PERIOD = 384;
const words = values => {
  const out = Buffer.alloc(values.length * 4);
  values.forEach((value, i) => out.writeUInt32LE(value >>> 0, i * 4));
  return out;
};
const color = hex => [1, 3, 5].map(i => Number.parseInt(hex.slice(i, i + 2), 16));

/** Compile the small diagnostic scene into a full size native QFP1 pack. */
export function compileNative(scene) {
  validate(scene);
  if (scene.width > 256 || scene.height > 128 || scene.width * scene.height > 32768) {
    throw new Error('native diagnostic scenes must be at most 256x128 and 32768 pixels');
  }
  const sky = scene.layers.find(layer => layer.kind === 'plate');
  if (scene.layers[0] !== sky || !sky || sky.rect[0] !== 0 || sky.rect[1] !== 0 ||
      sky.rect[2] !== scene.width || sky.rect[3] !== scene.height ||
      scene.layers.filter(layer => layer.kind === 'plate').length !== 1) {
    throw new Error('native proof requires one full-scene sky plate as the first layer');
  }
  const clocks = new Map(scene.clocks.map(clock => [clock.id, clock]));
  const animated = scene.layers.filter(layer => layer.kind !== 'plate');
  const occupied = new Map();
  for (const layer of animated) {
    const clock = clocks.get(layer.clock);
    if (!clock || clock.period > PERIOD) throw new Error(`unsupported native clock for ${layer.id}`);
    for (let tick = 0; tick < clock.period; tick++) {
      const frame = render(scene, tick, layer.id);
      for (let pixel = 0; pixel < scene.width * scene.height; pixel++) {
        if (frame[pixel * 4 + 3] === 0) continue;
        const key = pixel;
        const owner = occupied.get(key);
        if (owner && owner !== layer.id) throw new Error(`animated layers overlap: ${owner} and ${layer.id}`);
        occupied.set(key, layer.id);
      }
    }
  }
  const plateColor = color(sky.color);
  const plate = Buffer.alloc(PIXELS * 4);
  for (let i = 0; i < PIXELS; i++) {
    plate[i * 4] = plateColor[0]; plate[i * 4 + 1] = plateColor[1];
    plate[i * 4 + 2] = plateColor[2]; plate[i * 4 + 3] = 255;
  }
  const tracks = animated.flatMap(layer => {
    const clock = scene.clocks.find(item => item.id === layer.clock);
    const frames = Array.from({ length: clock.period }, (_, tick) => render(scene, tick, layer.id));
    const byTrace = new Map();
    for (let y = 0; y < scene.height; y++) for (let x = 0; x < scene.width; x++) {
      const local = y * scene.width + x;
      const trace = frames.map(frame => frame[local * 4 + 3] ? 1 : 0).join('');
      if (!trace.includes('1')) continue;
      let positions = byTrace.get(trace);
      if (positions === undefined) { positions = []; byTrace.set(trace, positions); }
      positions.push(y * WIDTH + x);
    }
    const ink = color(layer.color);
    const signatures = [...byTrace];
    const parts = [];
    for (let start = 0; start < signatures.length; start += 256) {
      const group = signatures.slice(start, start + 256), paletteWords = group.length * 16;
      const pixels = group.flatMap(([trace, offsets], bank) => offsets.map(offset => [offset, bank]));
      const ramp = Buffer.alloc(paletteWords * 24 * 4);
      for (const [bank, [trace]] of group.entries()) for (let phase = 0; phase < PERIOD; phase++) {
        const nativeTick = Math.ceil(phase * clock.period / PERIOD) % clock.period;
        const on = trace[nativeTick] === '1';
        const at = ((phase >> 4) * paletteWords + bank * 16 + (phase & 15)) * 4;
        ramp[at] = ink[0]; ramp[at + 1] = ink[1]; ramp[at + 2] = ink[2]; ramp[at + 3] = on ? 255 : 0;
      }
      pixels.sort((a, b) => a[0] - b[0]);
      const offsets = pixels.map(([offset]) => offset), keys = pixels.map(([, bank]) => bank * 16);
      const stepTable = Array.from({ length: PERIOD }, (_, i) => i);
      parts.push({ period: clock.period,
        data: Buffer.concat([words([pixels.length, paletteWords, 24]), words(offsets), words(keys), ramp, words(stepTable)]) });
    }
    return parts;
  });
  if (tracks.length < 1 || tracks.length > 64) throw new Error('native proof requires 1..64 animated layers');
  const clockBlock = Buffer.concat([words([0x534b4c43]), words(tracks.map(track => track.period))]);
  const tint = Buffer.concat([words([0x544e4954]), words(tracks.map(() => 1))]);
  const header = words([0x31504651, WIDTH, HEIGHT, PERIOD, tracks.length, 0]);
  return gzipSync(Buffer.concat([header, plate, ...tracks.map(track => track.data), Buffer.alloc(PERIOD * 4),
    clockBlock, tint]), { level: 6, mtime: 0 });
}

export function referenceFrame(scene, tick) {
  const frame = render(scene, tick);
  const out = Buffer.alloc(PIXELS * 4);
  const sky = color(scene.layers.find(layer => layer.kind === 'plate').color);
  for (let i = 0; i < PIXELS; i++) {
    out[i * 4] = sky[0]; out[i * 4 + 1] = sky[1]; out[i * 4 + 2] = sky[2]; out[i * 4 + 3] = 255;
  }
  for (let y = 0; y < scene.height; y++) {
    const from = y * scene.width * 4, to = y * WIDTH * 4;
    Buffer.from(frame.buffer, frame.byteOffset + from, scene.width * 4).copy(out, to);
  }
  return out;
}
