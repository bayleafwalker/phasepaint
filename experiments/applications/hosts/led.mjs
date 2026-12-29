import { offsetWallSample, frameHash } from './hosts.mjs';

// Exact nearest-integer table for 255 × (input/255)^(11/5).
// Compare the fifth powers at half-integer boundaries once on startup.
const gamma22=Uint8Array.from({length:256},(_,x)=>{
  const power=32n*BigInt(x)**11n
  let lo=0,hi=255
  while(lo<hi){
    const mid=(lo+hi)>>1
    if(power>=BigInt(2*mid+1)**5n*255n**6n)lo=mid+1
    else hi=mid
  }
  return lo
})

/** Map an RGBA painting into a centered, nearest-neighbour LED matrix viewport. */
export function mapToLed(source, sourceWidth, sourceHeight, width = 32, height = 32, gamma = 2.2) {
  if (!Number.isSafeInteger(sourceWidth) || !Number.isSafeInteger(sourceHeight) || sourceWidth < 1 || sourceHeight < 1) {
    throw new RangeError('source dimensions must be positive safe integers');
  }
  if ((!(source instanceof Uint8Array) && !(source instanceof Uint8ClampedArray)) ||
      source.length !== sourceWidth * sourceHeight * 4) {
    throw new TypeError('source must be an RGBA frame of the declared size');
  }
  if (!Number.isSafeInteger(width) || !Number.isSafeInteger(height) || width < 1 || height < 1) {
    throw new RangeError('LED matrix dimensions must be positive safe integers');
  }
  if (width * height > 4096) throw new RangeError('LED matrix must contain at most 4096 pixels');
  if (!Number.isFinite(gamma) || gamma < 1 || gamma > 3) throw new RangeError('gamma must be from 1 to 3');
  const drawnWidth = Math.max(1,Math.min(width,Math.floor(sourceWidth*height/sourceHeight)));
  const drawnHeight = Math.max(1,Math.min(height,Math.floor(sourceHeight*width/sourceWidth)));
  const left = Math.floor((width - drawnWidth) / 2);
  const top = Math.floor((height - drawnHeight) / 2);
  const output = new Uint8Array(width * height * 3);
  for (let y = 0; y < drawnHeight; y++) {
    const sy = Math.min(sourceHeight - 1, Math.floor((y + .5) * sourceHeight / drawnHeight));
    for (let x = 0; x < drawnWidth; x++) {
      const sx = Math.min(sourceWidth - 1, Math.floor((x + .5) * sourceWidth / drawnWidth));
      const from = (sy * sourceWidth + sx) * 4;
      const to = ((top + y) * width + left + x) * 3;
      for (let channel = 0; channel < 3; channel++) {
        const value = source[from + channel];
        output[to + channel] = gamma===2.2 ? gamma22[value] :
          gamma===1 ? value : Math.round(255 * Math.pow(value/255, gamma));
      }
    }
  }
  return output;
}

/** Simulate one disconnected node: only its wall clock and local compiled painting are inputs. */
export function ledFrame(host, milliseconds, { clockOffsetMs = 0, width = 32, height = 32, gamma = 2.2 } = {}) {
  if (!Number.isSafeInteger(clockOffsetMs)) throw new RangeError('clockOffsetMs must be a safe integer');
  const sample = offsetWallSample(milliseconds, clockOffsetMs, host.profile.hz);
  const phases = host.runtime.sample(host.profile.clocks, sample);
  const rgba = host.paint(phases);
  const rgb = mapToLed(rgba, host.scene.width, host.scene.height, width, height, gamma);
  return { sample, phases, rgb, hash: frameHash(rgb) };
}
