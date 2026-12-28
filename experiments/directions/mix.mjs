/** Portable unsigned 32-bit mixer. Keep the operation order in sync with Blood, Rust and GLSL. */
export function mix32(a, b) {
  a >>>= 0; b >>>= 0;
  let x = (a ^ Math.imul(b, 0x9e3779b1)) >>> 0;
  x ^= x >>> 16;
  x = Math.imul(x, 0x7feb352d) >>> 0;
  x ^= x >>> 15;
  x = Math.imul(x, 0x846ca68b) >>> 0;
  x ^= x >>> 16;
  return x >>> 0;
}
