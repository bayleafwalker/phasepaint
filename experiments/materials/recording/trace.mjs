// Fixed-width restart rows with sparse replacements. See FORMAT.md.
const HEADER = 16, BLOCK = 256, LIMIT = 64 * 1024 * 1024;
function check(ok) { if (!ok) throw new RangeError('Malformed sampled run'); }
function dimensions(step, count, width) {
  check(Number.isInteger(step) && step > 0 && step <= 86400000);
  check(Number.isInteger(count) && count > 0 && count <= 4194304);
  check(Number.isInteger(width) && width > 0 && width <= 16);
  return Math.ceil(count / BLOCK);
}

export function record(count, width, step, sample) {
  const blocks = dimensions(step, count, width);
  const first = HEADER + 4 * (blocks + 1);
  let bytes = new Uint8Array(Math.max(first + 1024, 4096));
  let view = new DataView(bytes.buffer);
  bytes.set([77, 84, 83, 49]);
  function word(at, value) { view.setUint32(at, value, true); }
  word(4, step); word(8, count); word(12, width);
  let p = first;
  const previous = new Uint32Array(width);
  for (let i = 0; i < count; ++i) {
    const row = sample(i);
    check(row?.length === width);
    const local = i % BLOCK;
    let mask = 0;
    for (let c = 0; c < width; ++c) {
      const n = row[c];
      check(Number.isInteger(n) && n >= 0 && n <= 0xffffffff);
      if (!local || n !== previous[c]) mask |= 1 << c;
      previous[c] = n;
    }
    if (!mask) continue;
    if (p + 3 + 4 * width > bytes.length && bytes.length < LIMIT) {
      const next = new Uint8Array(Math.min(LIMIT, 2 * bytes.length));
      next.set(bytes); bytes = next; view = new DataView(bytes.buffer);
    }
    if (!local) word(HEADER + 4 * (i / BLOCK), p);
    else {
      bytes[p++] = local;
      view.setUint16(p, mask, true); p += 2;
    }
    for (let c = 0; c < width; ++c) {
      if (mask & (1 << c)) { word(p, previous[c]); p += 4; }
    }
  }
  word(HEADER + 4 * blocks, p);
  return bytes.slice(0, p);
}

export function read(input) {
  check(input instanceof Uint8Array && input.length >= HEADER && input.length <= LIMIT);
  // A Buffer.slice() is a view. Own a copy before trusting checked offsets.
  const bytes = new Uint8Array(input), view = new DataView(bytes.buffer);
  const u32 = at => view.getUint32(at, true);
  check(u32(0) === 0x3153544d);
  const step = u32(4), count = u32(8), width = u32(12);
  const blocks = dimensions(step, count, width);
  const offset = b => u32(HEADER + b * 4);
  const first = HEADER + 4 * (blocks + 1);
  check(first <= bytes.length && first === offset(0) && bytes.length === offset(blocks));
  function decode(b, last, out) {
    let pos = offset(b), end = offset(b + 1), prev = 0;
    check(pos + 4 * width <= end && end <= bytes.length);
    for (let c = 0; c < width; ++c, pos += 4) if (out) out[c] = u32(pos);
    while (pos < end) {
      check(pos + 3 <= end);
      const n = bytes[pos++];
      check(n > prev && b * BLOCK + n < count);
      if (n > last) break;
      prev = n;
      const mask = view.getUint16(pos, true); pos += 2;
      check(mask > 0 && mask < (1 << width));
      for (let c = 0; c < width; ++c) {
        if (mask & (1 << c)) {
          check(pos + 4 <= end);
          if (out) out[c] = u32(pos);
          pos += 4;
        }
      }
    }
    return out;
  }
  for (let b = 0; b < blocks; b++) decode(b, BLOCK, null);
  return Object.freeze({ step, count, width, durationMs: (count - 1) * step,
    at(ms) {
      check(Number.isSafeInteger(ms) && ms >= 0);
      const i = Math.min(count - 1, Math.floor(ms / step));
      return decode(Math.floor(i / BLOCK), i % BLOCK, new Array(width));
    }
  });
}
