import { openProgram } from '../../living/lifeblood/program.mjs';
import { mapToLed } from './led.mjs';
import { offsetWallSample, wallSample } from './hosts.mjs';

const MAX_PACK_GZIP = 1024 * 1024;
const MAX_PACK_BYTES = 32 * 1024 * 1024;
const MAX_WASM_BYTES = 1024 * 1024;

async function readBounded(stream, limit, label) {
  if (!stream) throw new Error(`${label} has no readable body`);
  const reader = stream.getReader();
  const chunks = [];
  let length = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      length += value.byteLength;
      if (length > limit) {
        await reader.cancel();
        throw new RangeError(`${label} exceeds the ${limit}-byte limit`);
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  const bytes = new Uint8Array(length);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return bytes;
}

async function fetchBounded(url, limit, label) {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${label} could not be loaded (${response.status})`);
  return readBounded(response.body, limit, label);
}

async function loadPainter() {
  const [wasm, compressed] = await Promise.all([
    fetchBounded('../../living/lifeblood/life.wasm', MAX_WASM_BYTES, 'Lifeblood Wasm'),
    fetchBounded('../../living/lifeblood/programs/north-mole.qfp.gz', MAX_PACK_GZIP, 'North Mole LFB1 pack'),
  ]);
  if (typeof DecompressionStream !== 'function') throw new Error('This browser does not support bounded gzip decoding');
  const decoded = await readBounded(
    new Blob([compressed]).stream().pipeThrough(new DecompressionStream('gzip')),
    MAX_PACK_BYTES,
    'North Mole LFB1 pack',
  );
  return openProgram(wasm, decoded);
}

function pixelHash(bytes) {
  let hash = 0x811c9dc5;
  for (let i = 0; i < bytes.length; i++) hash = Math.imul(hash ^ bytes[i], 0x01000193);
  return (hash >>> 0).toString(16).padStart(8, '0');
}

export async function mountPlayer(root, { node = false } = {}) {
  const canvas = root.querySelector('[data-painting]');
  const status = root.querySelector('[data-status]');
  const sampleOut = root.querySelector('[data-sample]');
  const nodeSampleOut = root.querySelector('[data-node-sample]');
  const utcOut = root.querySelector('[data-utc]');
  const fingerprint = root.querySelector('[data-fingerprint]');
  const skew = root.querySelector('[data-skew]');
  const skewOut = root.querySelector('[data-skew-value]');
  const ledCanvas = root.querySelector('[data-led]');
  const painter = await loadPainter();
  const nodePainter = node ? await loadPainter() : null;
  canvas.width = painter.width;
  canvas.height = painter.height;
  const context = canvas.getContext('2d', { alpha: false });
  const image = context.createImageData(painter.width, painter.height);
  let ledContext;
  if (node && ledCanvas) {
    ledCanvas.width = 32;
    ledCanvas.height = 32;
    ledContext = ledCanvas.getContext('2d', { alpha: false });
  }
  let lastHashSecond = null;
  let lastHashSample = null;
  let animation = 0;
  let lastSample = -1n;
  status.textContent = `North Mole · ${painter.width} × ${painter.height} · ${painter.hz} Hz · local Lifeblood`;
  root.dataset.ready = 'true';

  const draw = () => {
    const now = Date.now();
    const skewMs = skew ? Number(skew.value) : 0;
    const sample = wallSample(now, painter.hz);
    const rgba = painter.draw(sample);
    image.data.set(rgba);
    context.putImageData(image, 0, 0);
    lastSample = sample;
    if (sampleOut) sampleOut.textContent = sample.toString();
    if (utcOut) utcOut.textContent = new Date(now).toISOString();
    if (skewOut) skewOut.textContent = `${skewMs} ms`;
    const second = Math.floor(now / 1000);
    if (second !== lastHashSecond || (lastHashSample !== null && sample < lastHashSample)) {
      if (fingerprint) fingerprint.textContent = pixelHash(image.data);
      lastHashSecond = second;
    }
    lastHashSample = sample;
    if (ledContext) {
      const nodeSample = offsetWallSample(now, skewMs, nodePainter.hz);
      const nodeRgba = nodePainter.draw(nodeSample);
      if (nodeSampleOut) nodeSampleOut.textContent = nodeSample.toString();
      const pixels = mapToLed(nodeRgba, nodePainter.width, nodePainter.height, 32, 32, 2.2);
      const ledImage = ledContext.createImageData(32, 32);
      for (let source = 0, target = 0; source < pixels.length; source += 3, target += 4) {
        ledImage.data[target] = pixels[source];
        ledImage.data[target + 1] = pixels[source + 1];
        ledImage.data[target + 2] = pixels[source + 2];
        ledImage.data[target + 3] = 255;
      }
      ledContext.putImageData(ledImage, 0, 0);
    }
    animation = requestAnimationFrame(draw);
  };
  if (skew) skew.addEventListener('input', () => {
    if (skewOut) skewOut.textContent = `${skew.value} ms`;
    lastHashSecond = null;
    lastHashSample = null;
  });
  draw();
  window.addEventListener('pagehide', () => cancelAnimationFrame(animation), { once: true });
  return Object.freeze({ painter, get sample() { return lastSample; } });
}
