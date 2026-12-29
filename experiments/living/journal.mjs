const VERSION = 1;
const MAX_DELIVERIES = 4096;
const ID = /^[a-z][a-z0-9-]{0,47}$/;

function checkSceneId(sceneId) {
  if (typeof sceneId !== 'string' || !ID.test(sceneId)) throw new TypeError('sceneId must be a lowercase slug');
}

function checkDelivery(delivery, index) {
  if (!delivery || typeof delivery !== 'object' || Array.isArray(delivery) ||
      Object.keys(delivery).sort().join(',') !== 'id,tick' ||
      typeof delivery.id !== 'string' || !ID.test(delivery.id) ||
      !Number.isSafeInteger(delivery.tick) || delivery.tick < 0) {
    throw new TypeError(`deliveries[${index}] must contain a valid event id and nonnegative safe tick`);
  }
  return { id: delivery.id, tick: delivery.tick };
}

function checkSnapshot(value, sceneId) {
  if (!value || typeof value !== 'object' || Array.isArray(value) ||
      Object.keys(value).sort().join(',') !== 'deliveries,sceneId,throughTick,version' ||
      value.version !== VERSION || value.sceneId !== sceneId || !Array.isArray(value.deliveries) ||
      value.deliveries.length > MAX_DELIVERIES || !Number.isSafeInteger(value.throughTick) || value.throughTick < -1) {
    throw new TypeError('journal snapshot has an invalid shape');
  }
  const deliveries = value.deliveries.map(checkDelivery);
  const seen = new Set();
  for (const delivery of deliveries) {
    const key = `${delivery.id}\u0000${delivery.tick}`;
    if (seen.has(key)) throw new TypeError('journal snapshot contains duplicate deliveries');
    seen.add(key);
  }
  if (deliveries.some(item => item.tick > value.throughTick)) throw new TypeError('journal delivery is beyond its playback frontier');
  return { version: VERSION, sceneId, throughTick: value.throughTick, deliveries };
}

function merge(snapshot, occurrences, throughTick = snapshot.throughTick) {
  const state = checkSnapshot(snapshot, snapshot.sceneId);
  if (!Array.isArray(occurrences)) throw new TypeError('occurrences must be an array');
  if (!Number.isSafeInteger(throughTick) || throughTick < -1) throw new RangeError('throughTick must be -1 or a nonnegative safe integer');
  const seen = new Set(state.deliveries.map(item => `${item.id}\u0000${item.tick}`));
  const added = [];
  for (let i = 0; i < occurrences.length; i++) {
    const item = checkDelivery(occurrences[i], i);
    const key = `${item.id}\u0000${item.tick}`;
    if (seen.has(key)) continue;
    if (item.tick < state.throughTick) continue;
    seen.add(key);
    added.push(item);
  }
  const deliveries = [...state.deliveries, ...added]
    .sort((a, b) => a.tick - b.tick || a.id.localeCompare(b.id));
  const frontier = Math.max(state.throughTick, throughTick, ...added.map(item => item.tick));
  return { snapshot: { version: VERSION, sceneId: state.sceneId, throughTick: frontier, deliveries: deliveries.slice(-MAX_DELIVERIES) }, added };
}

/** Apply event occurrences to a serialized snapshot, deduplicating by id and absolute tick. */
export function replayJournal(snapshot, occurrences, throughTick = snapshot.throughTick) {
  return merge(snapshot, occurrences, throughTick).snapshot;
}

export function journalKey(sceneId) {
  checkSceneId(sceneId);
  return `phasepaint.lab.journal.${VERSION}.${sceneId}`;
}

function browserStorage() {
  try { return globalThis.localStorage ?? null; } catch { return null; }
}

/** Open a scene-local event journal. Persistence failure degrades to tab memory. */
export function openJournal(sceneId, storage = undefined, rate = null, scope = '') {
  checkSceneId(sceneId);
  if (rate !== null && (!Number.isInteger(rate) || rate < 1 || rate > 1000)) throw Error('Invalid journal rate');
  if (typeof scope !== 'string') throw Error('Invalid event scope');
  const key = journalKey(sceneId) + (rate === null ? '' : '.' + rate) + (scope ? '.events.' + scope : '');
  const target = storage === undefined ? browserStorage() : storage;
  let persistent = Boolean(target && typeof target.getItem === 'function' && typeof target.setItem === 'function');
  let error = persistent ? '' : 'Storage unavailable. Event deliveries are for this tab.';
  const empty = () => ({ version: VERSION, sceneId, throughTick: -1, deliveries: [] });
  let snapshot = empty();

  if (persistent) {
    try {
      const saved = target.getItem(key);
      if (saved !== null) snapshot = checkSnapshot(JSON.parse(saved), sceneId);
    } catch (cause) {
      persistent = false;
      error = 'Stored journal is unavailable or invalid. Event deliveries are for this tab.';
      snapshot = empty();
    }
  }

  return {
    get persistent() { return persistent; },
    get error() { return error; },
    get throughTick() { return snapshot.throughTick; },
    get count() { return snapshot.deliveries.length; },
    get snapshot() { return structuredClone(snapshot); },
    deliver(occurrences) {
      if (!Array.isArray(occurrences)) throw new TypeError('occurrences must be an array');
      if (!occurrences.length) return [];
      let base = snapshot;
      if (persistent) {
        try {
          const saved = target.getItem(key);
          if (saved !== null) {
            const latest = checkSnapshot(JSON.parse(saved), sceneId);
            // Merge both this tab's memory and the latest stored value before
            // writing; tabs that append sequentially retain each other's events.
            base = replayJournal(snapshot, latest.deliveries, latest.throughTick);
          }
        } catch {
          persistent = false;
          error = 'Storage unavailable. Event deliveries are for this tab.';
        }
      }
      const result = merge(base, occurrences);
      snapshot = result.snapshot;
      if (result.added.length && persistent) {
        try {
          target.setItem(key, JSON.stringify(snapshot));
        } catch {
          persistent = false;
          error = 'Storage unavailable. Event deliveries are for this tab.';
        }
      }
      return result.added.map(item => ({ ...item }));
    },
    reset() {
      snapshot = empty();
      if (persistent) {
        try { target.removeItem(key); }
        catch {
          persistent = false;
          error = 'Storage unavailable. Event deliveries are for this tab.';
        }
      }
    },
  };
}

export const JOURNAL_LIMIT = MAX_DELIVERIES;
