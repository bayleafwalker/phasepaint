const ID = /^[a-z][a-z0-9-]{0,47}$/;

function integer(value, name) {
  if (typeof value === 'bigint') return value;
  if (Number.isSafeInteger(value)) return BigInt(value);
  throw new TypeError(`${name} must be a BigInt or safe integer`);
}

function pair(value, name, { positive = false } = {}) {
  if (!Array.isArray(value) || value.length !== 2) throw new TypeError(`${name} must be [numerator, denominator]`);
  const numerator = integer(value[0], `${name}[0]`);
  const denominator = integer(value[1], `${name}[1]`);
  if (denominator <= 0n) throw new RangeError(`${name} denominator must be positive`);
  if (positive && numerator <= 0n) throw new RangeError(`${name} numerator must be positive`);
  return [numerator, denominator];
}

function hzValue(hz) {
  if (!Number.isSafeInteger(hz) || hz <= 0) throw new RangeError('hz must be a positive safe integer');
  return BigInt(hz);
}

function sampleValue(sample) {
  if (typeof sample === 'bigint') return sample;
  if (Number.isSafeInteger(sample)) return BigInt(sample);
  throw new TypeError('sample must be a BigInt or safe integer');
}

function mod(a, b) { return ((a % b) + b) % b; }
function gcd(a, b) {
  a = a < 0n ? -a : a;
  b = b < 0n ? -b : b;
  while (b !== 0n) [a, b] = [b, a % b];
  return a;
}
function lcm(a, b) { return a / gcd(a, b) * b; }

function driversValue(drivers) {
  if (!Array.isArray(drivers) || drivers.length > 64) throw new RangeError('drivers must be an array of at most 64 items');
  const ids = new Set();
  return drivers.map((driver, index) => {
    if (!driver || typeof driver !== 'object' || Array.isArray(driver)) throw new TypeError(`drivers[${index}] must be an object`);
    if (typeof driver.id !== 'string' || !ID.test(driver.id)) throw new TypeError(`drivers[${index}].id must be a lowercase slug`);
    if (ids.has(driver.id)) throw new TypeError(`duplicate driver id: ${driver.id}`);
    ids.add(driver.id);
    return {
      id: driver.id,
      seconds: pair(driver.seconds, `drivers[${index}].seconds`, { positive: true }),
      offset: pair(driver.offset, `drivers[${index}].offset`)
    };
  });
}

/** Return exact cyclic phases for a sample index, with no floating-point work. */
export function phasesAt(drivers, sample, hz) {
  const checked = driversValue(drivers);
  const at = sampleValue(sample);
  const rate = hzValue(hz);
  const result = {};
  for (const driver of checked) {
    const [secondsNumerator, secondsDenominator] = driver.seconds;
    const [offsetNumerator, offsetDenominator] = driver.offset;
    const periodDenominator = rate * secondsNumerator;
    const denominator = lcm(periodDenominator, offsetDenominator);
    const numerator = mod(
      at * secondsDenominator * (denominator / periodDenominator) +
        offsetNumerator * (denominator / offsetDenominator),
      denominator
    );
    result[driver.id] = [numerator, denominator];
  }
  return result;
}

/** Map an exact cyclic phase to one of count evenly spaced integer slots. */
export function phaseIndex(phase, count) {
  const [numerator, denominator] = pair(phase, 'phase');
  if (!Number.isSafeInteger(count) || count < 1) throw new RangeError('count must be a positive safe integer');
  return Number(mod(numerator, denominator) * BigInt(count) / denominator);
}

function compareFractions(a, b) {
  return a[0] * b[1] - b[0] * a[1];
}

/** Test a cyclic half-open interval [start,end); start > end crosses phase zero. */
export function activeAt(phase, start, end) {
  const p = pair(phase, 'phase');
  const lo = pair(start, 'start');
  const hi = pair(end, 'end');
  const unit = [mod(p[0], p[1]), p[1]];
  const low = [mod(lo[0], lo[1]), lo[1]];
  const high = [mod(hi[0], hi[1]), hi[1]];
  const width = compareFractions(low, high);
  if (width === 0n) return false;
  if (width < 0n) return compareFractions(unit, low) >= 0n && compareFractions(unit, high) < 0n;
  return compareFractions(unit, low) >= 0n || compareFractions(unit, high) < 0n;
}

function roundPositive(numerator, denominator) {
  return (2n * numerator + denominator) / (2n * denominator);
}

function reducedSigned(numerator, denominator) {
  if (denominator < 0n) { numerator = -numerator; denominator = -denominator; }
  const divisor = gcd(numerator, denominator) || 1n;
  return [String(numerator / divisor), String(denominator / divisor)];
}

/** Export nearest integer-tick clocks and exact signed relative speed errors. */
export function exportProfile(drivers, hz) {
  const checked = driversValue(drivers);
  const rate = hzValue(hz);
  const clocks = [];
  const errors = [];
  let loop = 1n;
  for (const driver of checked) {
    const [secondsNumerator, secondsDenominator] = driver.seconds;
    const idealPeriodNumerator = rate * secondsNumerator;
    const period = roundPositive(idealPeriodNumerator, secondsDenominator);
    if (period < 1n || period > 0xffff_ffffn) throw new RangeError(`drivers.${driver.id} period is outside the export range`);
    const [offsetNumerator, offsetDenominator] = driver.offset;
    const offsetInCycleNumerator = mod(offsetNumerator, offsetDenominator) * period;
    const offset = Number(mod(roundPositive(offsetInCycleNumerator, offsetDenominator), period));
    clocks.push({ id: driver.id, period: Number(period), offset });
    // Quantized speed / requested speed - 1 = hz*seconds / (period*seconds.den) - 1.
    errors.push({
      id: driver.id,
      speedError: reducedSigned(idealPeriodNumerator - period * secondsDenominator, period * secondsDenominator)
    });
    loop = lcm(loop, period);
  }
  return { hz, clocks, errors, loop: String(loop) };
}
