// Named signals are a view of one verified sample. Numeric zero is data.
// A missing sample produces no keys and therefore no fabricated readings.
export function queueSignals(trace, ms, model = 'fifo-v1') {
  if (model !== 'fifo-v1' || trace?.width !== 8 || trace.step !== 100 ||
      !Number.isInteger(trace.count) || trace.count < 1 || trace.count > 4194304 ||
      !Number.isSafeInteger(ms) || ms < 0 || typeof trace.at !== 'function') return {};
  let row;
  try { row = trace.at(ms); } catch { return {}; }
  if (!(Array.isArray(row) || row instanceof Uint32Array) || row.length !== 8) return {};
  for (const n of row) if (!Number.isInteger(n) || n < 0 || n > 0xffffffff) return {};
  const [total, waiting, busy, delayed, done, dead, , activity] = row;
  if (total !== waiting + busy + delayed + done + dead || busy > 5 || activity > 31) return {};
  const names = ['arrived', 'waiting', 'busy', 'delayed', 'done', 'dead'];
  return Object.fromEntries(names.map((name, i) => [name, {
    type: 'u32', unit: name === 'busy' ? 'workers' : 'messages', value: row[i],
  }]));
}
