import { validate } from './validate.mjs';

const encoder = new TextEncoder();
const decoder = new TextDecoder('utf-8', { fatal: true });
// The native compiler reads the same amount.
export const MAX_BYTES = 32 * 1024 * 1024;

async function sha256(bytes) {
  if (!globalThis.crypto?.subtle) throw new Error('Web Crypto SHA-256 is unavailable');
  const digest = new Uint8Array(await globalThis.crypto.subtle.digest('SHA-256', bytes));
  return [...digest].map((byte) => byte.toString(16).padStart(2, '0')).join('');
}

/** Pack a validated living scene into a bounded JSON envelope with a SHA-256 digest. */
export async function pack(scene) {
  validate(scene);
  const body = encoder.encode(JSON.stringify(scene));
  const bytes = encoder.encode(JSON.stringify({ v: 1, scene, sha256: await sha256(body) }));
  if (bytes.byteLength > MAX_BYTES) throw new RangeError(`bundle exceeds ${MAX_BYTES} bytes`);
  return bytes;
}

/** Unpack and validate a bundle, rejecting malformed, truncated, or altered bytes. */
export async function unpack(bytes) {
  if (!(bytes instanceof Uint8Array)) throw new TypeError('bundle must be a Uint8Array');
  if (bytes.byteLength === 0 || bytes.byteLength > MAX_BYTES) {
    throw new RangeError(`bundle must contain 1 to ${MAX_BYTES} bytes`);
  }
  let envelope;
  try {
    envelope = JSON.parse(decoder.decode(bytes));
  } catch (error) {
    throw new Error('bundle is not complete valid UTF-8 JSON', { cause: error });
  }
  if (!envelope || typeof envelope !== 'object' || Array.isArray(envelope) ||
      Object.keys(envelope).sort().join(',') !== 'scene,sha256,v' || envelope.v !== 1 ||
      typeof envelope.sha256 !== 'string' || !/^[0-9a-f]{64}$/.test(envelope.sha256)) {
    throw new TypeError('bundle envelope has an invalid shape');
  }
  const body = encoder.encode(JSON.stringify(envelope.scene));
  if (await sha256(body) !== envelope.sha256) throw new Error('bundle SHA-256 integrity check failed');
  return validate(envelope.scene);
}
