import test from 'node:test';
import assert from 'node:assert/strict';
import { JOURNAL_LIMIT, journalKey, openJournal, replayJournal } from './journal.mjs';

function memoryStorage(initial = {}) {
  const values = new Map(Object.entries(initial));
  const writes = [];
  return {
    values,
    writes,
    getItem(key) { return values.get(key) ?? null; },
    setItem(key, value) { writes.push([key, value]); values.set(key, value); },
    removeItem(key) { values.delete(key); },
  };
}

test('journal delivers each event occurrence once and persists a versioned scene record', () => {
  const storage = memoryStorage();
  const journal = openJournal('reed-light', storage);
  assert.equal(journal.persistent, true);
  assert.deepEqual(journal.deliver([{ id: 'high', tick: 21 }, { id: 'high', tick: 21 }]), [{ id: 'high', tick: 21 }]);
  assert.deepEqual(journal.deliver([{ id: 'high', tick: 21 }]), []);
  assert.deepEqual(journal.deliver([{ id: 'high', tick: 184 }]), [{ id: 'high', tick: 184 }]);
  assert.deepEqual(journal.snapshot, {
    version: 1, sceneId: 'reed-light', throughTick: 184,
    deliveries: [{ id: 'high', tick: 21 }, { id: 'high', tick: 184 }],
  });
  assert.equal(storage.writes.length, 2);
  assert.deepEqual(JSON.parse(storage.values.get(journalKey('reed-light'))), journal.snapshot);
  assert.equal(openJournal('other-scene', storage).snapshot.deliveries.length, 0);
});

test('journal reopens, merges another tab latest state, and replays idempotently', () => {
  const storage = memoryStorage();
  const first = openJournal('reed-light', storage);
  const second = openJournal('reed-light', storage);
  first.deliver([{ id: 'high', tick: 21 }]);
  second.deliver([{ id: 'low', tick: 32 }]);
  const reopened = openJournal('reed-light', storage);
  assert.deepEqual(reopened.snapshot.deliveries, [{ id: 'high', tick: 21 }, { id: 'low', tick: 32 }]);
  const replayA = replayJournal(reopened.snapshot, [{ id: 'high', tick: 21 }, { id: 'high', tick: 184 }]);
  const replayB = replayJournal(reopened.snapshot, [{ id: 'high', tick: 21 }, { id: 'high', tick: 184 }]);
  assert.deepEqual(replayA, replayB);
  assert.deepEqual(replayA.deliveries, [
    { id: 'high', tick: 21 }, { id: 'low', tick: 32 }, { id: 'high', tick: 184 },
  ]);
});

test('journal keeps working in memory when storage access or writes fail', () => {
  const deniedRead = { getItem() { throw new Error('denied'); }, setItem() {} };
  const readFallback = openJournal('reed-light', deniedRead);
  assert.equal(readFallback.persistent, false);
  assert.match(readFallback.error, /for this tab/);
  assert.deepEqual(readFallback.deliver([{ id: 'high', tick: 21 }]), [{ id: 'high', tick: 21 }]);
  assert.equal(readFallback.snapshot.deliveries.length, 1);

  const deniedWrite = { getItem() { return null; }, setItem() { throw new Error('quota'); } };
  const writeFallback = openJournal('reed-light', deniedWrite);
  assert.deepEqual(writeFallback.deliver([{ id: 'high', tick: 21 }]), [{ id: 'high', tick: 21 }]);
  assert.equal(writeFallback.persistent, false);
  assert.equal(writeFallback.snapshot.deliveries.length, 1);
});

test('corrupt journals are preserved and degrade to a session-only journal', () => {
  const key = journalKey('reed-light');
  const storage = memoryStorage({ [key]: '{broken' });
  const journal = openJournal('reed-light', storage);
  assert.equal(journal.persistent, false);
  assert.match(journal.error, /invalid/);
  journal.deliver([{ id: 'high', tick: 21 }]);
  assert.equal(storage.writes.length, 0);
  assert.equal(storage.values.get(key), '{broken');
});

test('journal validates identities and enforces its storage bound without partial delivery', () => {
  const journal = openJournal('reed-light', memoryStorage());
  assert.throws(() => journal.deliver([{ id: 'bad id', tick: 1 }]), /valid event id/);
  assert.throws(() => journal.deliver([{ id: 'high', tick: -1 }]), /nonnegative safe tick/);
  const full = { version: 1, sceneId: 'reed-light', throughTick: JOURNAL_LIMIT - 1,
    deliveries: Array.from({ length: JOURNAL_LIMIT }, (_, tick) => ({ id: 'high', tick })) };
  const rolled = replayJournal(full, [{ id: 'high', tick: JOURNAL_LIMIT }]);
  assert.equal(rolled.deliveries.length, JOURNAL_LIMIT);
  assert.equal(rolled.deliveries[0].tick, 1);
  assert.equal(rolled.deliveries.at(-1).tick, JOURNAL_LIMIT);
  assert.equal(rolled.throughTick, JOURNAL_LIMIT);
  assert.deepEqual(replayJournal(rolled, [{ id: 'high', tick: 0 }, { id: 'high', tick: 1 }]), rolled);
});

test('delivery frontier suppresses older replay and journal reset clears both state and storage', () => {
  const storage = memoryStorage();
  const journal = openJournal('reed-light', storage);
  journal.deliver([{ id: 'high', tick: 40 }]);
  assert.equal(journal.throughTick, 40);
  assert.deepEqual(journal.deliver([{ id: 'high', tick: 21 }]), []);
  assert.deepEqual(journal.deliver([{ id: 'high', tick: 41 }]), [{ id: 'high', tick: 41 }]);
  assert.equal(journal.throughTick, 41);
  const reopened = openJournal('reed-light', storage);
  assert.equal(reopened.throughTick, 41);
  assert.deepEqual(reopened.deliver([{ id: 'high', tick: 21 }]), []);
  reopened.reset();
  assert.equal(reopened.throughTick, -1);
  assert.deepEqual(reopened.snapshot.deliveries, []);
  assert.equal(storage.values.has(journalKey('reed-light')), false);
});

test('different sampling rates keep independent delivery frontiers',()=>{
  const store=new Map()
  const storage={getItem:k=>store.get(k)??null,setItem:(k,v)=>store.set(k,v)}
  openJournal('bay',storage,144).deliver([{id:'bell',tick:252}])
  assert.equal(openJournal('bay',storage).count,0)
  assert.equal(openJournal('bay',storage,144).throughTick,252)
  assert.throws(()=>openJournal('bay',storage,0),/rate/)
})

test('revised event windows cannot consume each other’s entries', () => {
  const storage = memoryStorage();
  const old = openJournal('same', storage, 144, 'old');
  old.deliver([{id:'arrival',tick:40}]);
  const next = openJournal('same', storage, 144, 'new');
  assert.equal(next.count, 0);
  assert.equal(next.deliver([{id:'arrival',tick:10}]).length, 1);
  assert.equal(openJournal('same', storage, 144, 'old').throughTick, 40);
});

test('reset in another tab cannot resurrect old deliveries on the next append',()=>{
  const storage=memoryStorage()
  const a=openJournal('bay',storage), b=openJournal('bay',storage)
  a.deliver([{id:'lamp',tick:1}])
  b.deliver([{id:'bird',tick:2}])
  a.reset()
  b.deliver([{id:'wind',tick:3}])
  assert.deepEqual(openJournal('bay',storage).snapshot.deliveries,[{id:'wind',tick:3}])
})
