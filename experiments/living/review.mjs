import { render } from './render.mjs';

const MAX_LANDMARKS = 4096;

function fail(index, detail) {
  throw new Error(`landmarks[${index}]: ${detail}`);
}

/** Compare bounded exact RGBA landmarks against rendered scene frames. */
export function review(scene, landmarks) {
  if (!Array.isArray(landmarks)) throw new TypeError('landmarks must be an array');
  if (landmarks.length > MAX_LANDMARKS) {
    throw new RangeError(`landmarks may contain at most ${MAX_LANDMARKS} items`);
  }

  const frames = new Map();
  for (let i = 0; i < landmarks.length; i++) {
    const landmark = landmarks[i];
    const field = `landmarks[${i}]`;
    if (landmark === null || typeof landmark !== 'object' || Array.isArray(landmark)) fail(i, 'must be an object');
    const keys = Object.keys(landmark).sort();
    if (keys.length !== 4 || keys[0] !== 'rgba' || keys[1] !== 't' || keys[2] !== 'x' || keys[3] !== 'y') {
      fail(i, 'must have exactly these keys: rgba, t, x, y');
    }
    if (!Number.isSafeInteger(landmark.t) || landmark.t < 0) fail(i, 't must be a nonnegative safe integer');
    if (!Number.isSafeInteger(landmark.x) || landmark.x < 0 || landmark.x >= scene.width) fail(i, 'x is outside the scene');
    if (!Number.isSafeInteger(landmark.y) || landmark.y < 0 || landmark.y >= scene.height) fail(i, 'y is outside the scene');
    if (!Array.isArray(landmark.rgba) || landmark.rgba.length !== 4 || landmark.rgba.some(channel => !Number.isInteger(channel) || channel < 0 || channel > 255)) {
      fail(i, 'rgba must contain four integer channels from 0 to 255');
    }

    let frame = frames.get(landmark.t);
    if (!frame) {
      frame = render(scene, landmark.t);
      frames.clear();
      frames.set(landmark.t, frame);
    }
    const offset = (landmark.y * scene.width + landmark.x) * 4;
    const actual = Array.from(frame.subarray(offset, offset + 4));
    if (actual.some((channel, index) => channel !== landmark.rgba[index])) {
      throw new Error(`${field} at (t=${landmark.t}, x=${landmark.x}, y=${landmark.y}): expected [${landmark.rgba.join(', ')}], got [${actual.join(', ')}]`);
    }
  }
  return { ok: true, checked: landmarks.length };
}
