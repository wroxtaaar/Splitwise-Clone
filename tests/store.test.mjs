import test from 'node:test';
import assert from 'node:assert/strict';

// minimal localStorage for Node
const mem = new Map();
globalThis.localStorage = { getItem: (k) => (mem.has(k) ? mem.get(k) : null), setItem: (k, v) => mem.set(k, String(v)), removeItem: (k) => mem.delete(k) };
const store = await import('../js/store.js');
// the edit / delete log is uploaded too; these tests are about the data records
const dirtyData = () => store.dirtyRecords().filter((x) => x.coll !== 'activity');

test('put marks records dirty and clearDirty respects later edits', () => {
  store.init('t1');
  const id = store.put('groups', { name: 'Home', members: ['a'] });
  assert.equal(store.dirtyRecords().length, 1);
  const batch = store.dirtyRecords();
  store.put('groups', { id, name: 'Home 2' }); // edited while the upload was in flight
  store.clearDirty(batch);
  assert.equal(dirtyData().length, 1, 'the newer edit must still be uploaded');
  store.clearDirty(store.dirtyRecords());
  assert.equal(store.dirtyRecords().length, 0);
});

test('mergeRemote keeps the newest record and drops the dirty flag when the server wins', () => {
  store.init('t2');
  const id = store.put('expenses', { description: 'a', amount: 100, payer: 'x', splits: {}, date: '2026-01-01' });
  const mine = store.getState().expenses[id];
  assert.equal(store.mergeRemote([{ coll: 'expenses', id, data: { ...mine, description: 'older', updatedAt: mine.updatedAt - 5 } }]), false);
  assert.equal(store.getRecord('expenses', id).description, 'a');
  assert.equal(store.mergeRemote([{ coll: 'expenses', id, data: { ...mine, description: 'newer', updatedAt: mine.updatedAt + 5 } }]), true);
  assert.equal(store.getRecord('expenses', id).description, 'newer');
  assert.equal(store.dirtyRecords().length, 0);
});

test('deleting leaves a tombstone that syncs and hides the record', () => {
  store.init('t3');
  const id = store.put('expenses', { description: 'x', amount: 1, payer: 'a', splits: {}, date: '2026-01-01' });
  store.clearDirty(store.dirtyRecords());
  store.removeRecord('expenses', id);
  assert.equal(store.getRecord('expenses', id), null);
  const [d] = dirtyData();
  assert.equal(d.rec.deleted, true);
  assert.equal(store.snapshot().expenses[id], undefined);
});

test('each user has separate local data, and state survives a reload', () => {
  store.init('u1');
  store.put('people', { id: 'u1', name: 'Wasiq', isUser: true });
  store.init('u2');
  assert.equal(store.people().length, 0);
  store.init('u1');
  assert.equal(store.people()[0].name, 'Wasiq');
});

test('the two signed-in people are never removed by a restore or by removePerson', () => {
  store.init('t5');
  store.put('people', { id: 'me1', name: 'Wasiq', isUser: true });
  store.put('people', { id: 'pa', name: 'Papa', isUser: true });
  const friend = store.put('people', { name: 'Friend' });
  store.removePerson('pa');
  assert.ok(store.getRecord('people', 'pa'));
  store.importBackup({ people: {}, groups: {}, expenses: {}, settlements: {} }, 'me1');
  assert.ok(store.getRecord('people', 'pa') && store.getRecord('people', 'me1'));
  assert.equal(store.getRecord('people', friend), null);
});

test('mergePerson moves expenses, payments and memberships to the other person', () => {
  store.init('t-merge');
  const a = store.put('people', { name: 'Papa', isUser: true });
  const b = store.put('people', { name: 'Mohd Sadiq' });
  const g = store.put('groups', { name: 'G', members: ['me', a, b] });
  const e1 = store.put('expenses', { description: 'x', amount: 1000, payer: 'me', splits: { [b]: 500, [a]: 500 }, date: '2026-01-01', groupId: g });
  const e2 = store.put('expenses', { description: 'y', amount: 300, payer: b, splits: { me: 300 }, date: '2026-01-01', groupId: g });
  const s1 = store.put('settlements', { from: b, to: 'me', amount: 100, date: '2026-01-01', groupId: g });
  assert.ok(store.personInUse(b));
  store.mergePerson(b, a);
  assert.deepEqual(store.getRecord('expenses', e1).splits, { [a]: 1000 });
  assert.equal(store.getRecord('expenses', e2).payer, a);
  assert.equal(store.getRecord('settlements', s1).from, a);
  assert.deepEqual(store.getRecord('groups', g).members, ['me', a]);
  assert.equal(store.getRecord('people', b), null);
});

test('removeMany deletes the chosen expenses and payments in one go and nothing else', () => {
  store.init('t-many');
  const g = store.put('groups', { name: 'G', members: ['me'] });
  const e1 = store.put('expenses', { description: 'a', amount: 100, payer: 'me', splits: { me: 100 }, date: '2026-01-01', groupId: g });
  const e2 = store.put('expenses', { description: 'b', amount: 200, payer: 'me', splits: { me: 200 }, date: '2026-01-02', groupId: g });
  const e3 = store.put('expenses', { description: 'c', amount: 300, payer: 'me', splits: { me: 300 }, date: '2026-01-03', groupId: g });
  const s1 = store.put('settlements', { from: 'me', to: 'x', amount: 50, date: '2026-01-01', groupId: g });
  let events = 0;
  store.subscribe?.(() => { events += 1; });
  store.removeMany([['expenses', e1], ['expenses', e2], ['settlements', s1], ['groups', g]]);
  assert.equal(store.getRecord('expenses', e1), null);
  assert.equal(store.getRecord('expenses', e2), null);
  assert.equal(store.getRecord('settlements', s1), null);
  assert.ok(store.getRecord('expenses', e3));
  assert.ok(store.getRecord('groups', g)); // only expenses and payments are deleted this way
  if (store.subscribe) assert.equal(events, 1);
});
