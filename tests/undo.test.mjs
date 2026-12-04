import test from 'node:test';
import assert from 'node:assert/strict';
const mem = new Map();
globalThis.localStorage = { getItem: (k) => (mem.has(k) ? mem.get(k) : null), setItem: (k, v) => mem.set(k, String(v)), removeItem: (k) => mem.delete(k) };
globalThis.document = { querySelector: () => null };

let n = 0;
async function setup() {
  const store = await import('../js/store.js');
  const { setMe } = await import('../js/logic.js');
  const m = await import('../js/model.js');
  const views = await import('../js/ui/views.js');
  setMe('a');
  store.init('undo-test-' + n++);
  store.putMany('people', [{ id: 'a', name: 'Wasiq', isUser: true }, { id: 'b', name: 'Papa', isUser: true }]);
  store.put('groups', { id: 'home', name: 'Home', members: ['a', 'b'] });
  const eid = store.put('expenses', { id: 'e1', description: 'Chai', amount: 2000, payer: 'a', groupId: 'home', date: '2026-12-01', splits: { b: 2000 }, createdBy: 'a' });
  return { store, m, views, eid };
}
const log = (store) => store.activityLog().sort((x, y) => y.at - x.at);

test('adding something is not an edit and adds no log entry', async () => {
  const { store } = await setup();
  assert.equal(store.activityLog().length, 0);
});

test('deleting an expense is logged with what it was, and Undo brings it back', async () => {
  const { store, eid } = await setup();
  store.removeRecord('expenses', eid);
  assert.equal(store.getRecord('expenses', eid), null);
  const [entry] = log(store);
  assert.equal(entry.kind, 'delete');
  assert.equal(entry.by, 'a');
  assert.equal(entry.items[0].rec.description, 'Chai');
  assert.equal(entry.items[0].rec.amount, 2000);

  assert.equal(store.undoActivity(entry.id), true);
  const back = store.getRecord('expenses', eid);
  assert.equal(back.description, 'Chai');
  assert.equal(back.amount, 2000);
  assert.deepEqual(back.splits, { b: 2000 });
  assert.equal(store.getRecord('activity', entry.id).undone, true);
  assert.equal(store.undoActivity(entry.id), false, 'a second Undo does nothing');
});

test('an edit is logged with what changed, and Undo puts the old values back', async () => {
  const { store, eid } = await setup();
  store.put('expenses', { id: eid, description: 'Chai and samosa', amount: 3500, splits: { b: 3500 } });
  const [entry] = log(store);
  assert.equal(entry.kind, 'edit');
  assert.deepEqual(entry.note.map((c) => [c.f, c.from, c.to]), [['description', 'Chai', 'Chai and samosa'], ['amount', 2000, 3500], ['other', undefined, undefined]]); // the split changed too
  assert.equal(store.getRecord('expenses', eid).amount, 3500);

  store.undoActivity(entry.id);
  const back = store.getRecord('expenses', eid);
  assert.equal(back.description, 'Chai');
  assert.equal(back.amount, 2000);
  assert.deepEqual(back.splits, { b: 2000 });
});

test('saving without changing anything is not logged', async () => {
  const { store, eid } = await setup();
  store.put('expenses', { id: eid, description: 'Chai', amount: 2000, groupId: 'home', category: undefined, notes: '' });
  assert.equal(store.activityLog().length, 0);
});

test('a change that is not one of the main fields is still logged, as "other"', async () => {
  const { store, eid } = await setup();
  store.put('expenses', { id: eid, splits: { a: 1000, b: 1000 } });
  const [entry] = log(store);
  assert.deepEqual(entry.note, [{ f: 'other' }]);
});

test('deleting a group takes its expenses and payments with it, and one Undo restores all of them', async () => {
  const { store, eid } = await setup();
  store.put('settlements', { id: 's1', from: 'b', to: 'a', amount: 500, groupId: 'home', date: '2026-12-02' });
  store.removeGroup('home');
  assert.equal(store.getRecord('groups', 'home'), null);
  assert.equal(store.getRecord('expenses', eid), null);
  const entries = log(store);
  assert.equal(entries.length, 1);
  assert.deepEqual(entries[0].items.map((i) => i.coll).sort(), ['expenses', 'groups', 'settlements']);

  store.undoActivity(entries[0].id);
  assert.equal(store.getRecord('groups', 'home').name, 'Home');
  assert.equal(store.getRecord('expenses', eid).description, 'Chai');
  assert.equal(store.getRecord('settlements', 's1').amount, 500);
});

test('deleting several selected rows is one entry with one Undo', async () => {
  const { store, eid } = await setup();
  const second = store.put('expenses', { description: 'Auto', amount: 9000, payer: 'a', groupId: 'home', date: '2026-12-03', splits: { b: 9000 } });
  store.removeMany([['expenses', eid], ['expenses', second]]);
  const entries = log(store);
  assert.equal(entries.length, 1);
  assert.equal(entries[0].items.length, 2);
  store.undoActivity(entries[0].id);
  assert.equal(store.expenses().length, 2);
});

test('removing a friend is logged, and Undo brings them back into their groups', async () => {
  const { store } = await setup();
  store.put('people', { id: 'c', name: 'Aaqib' });
  store.put('groups', { id: 'home', members: ['a', 'b', 'c'] });
  store.removePerson('c');
  assert.equal(store.getRecord('people', 'c'), null);
  assert.deepEqual(store.getRecord('groups', 'home').members, ['a', 'b']);
  const entry = log(store).find((e) => e.kind === 'delete');
  store.undoActivity(entry.id);
  assert.equal(store.getRecord('people', 'c').name, 'Aaqib');
  assert.deepEqual(store.getRecord('groups', 'home').members, ['a', 'b', 'c']);
});

test('the log syncs: it is uploaded, and another phone receives it and can undo from there', async () => {
  const { store, eid } = await setup();
  store.clearDirty(store.dirtyRecords());
  store.removeRecord('expenses', eid);
  const uploads = store.dirtyRecords().map((x) => x.coll).sort();
  assert.deepEqual(uploads, ['activity', 'expenses']);

  const entry = log(store)[0];
  const tomb = store.getState().expenses[eid];
  // the same rows arrive on the other phone
  store.init('undo-other-phone');
  store.mergeRemote([{ coll: 'expenses', id: eid, data: tomb }, { coll: 'activity', id: entry.id, data: entry }]);
  assert.equal(store.getRecord('expenses', eid), null);
  assert.equal(store.activityLog().length, 1);
  assert.equal(store.undoActivity(entry.id), true);
  assert.equal(store.getRecord('expenses', eid).description, 'Chai');
});

test('only the latest 100 entries are kept, and a backup does not carry the log', async () => {
  const { store, eid } = await setup();
  for (let i = 0; i < 105; i++) store.put('expenses', { id: eid, amount: 3000 + i });
  assert.equal(store.activityLog().length, 100);
  assert.equal(store.snapshot().activity, undefined);
});

test('the Activity screen shows each edit and delete once, with an Undo until it is used', async () => {
  const { store, views, m, eid } = await setup();
  store.put('expenses', { id: eid, amount: 3500 });
  store.removeRecord('expenses', eid);
  const feed = m.activityFeed();
  assert.deepEqual(feed.map((f) => f.kind), ['log', 'log']); // the expense itself is gone
  const html = views.activityView().body;
  assert.match(html, /You deleted/);
  assert.match(html, /You edited/);
  assert.match(html, /Amount: ₹20\.00 → ₹35\.00/);
  assert.equal((html.match(/data-act="undo-activity"/g) || []).length, 2);

  const id = log(store).find((e) => e.kind === 'delete').id;
  store.undoActivity(id);
  const after = views.activityView().body;
  assert.equal((after.match(/data-act="undo-activity"/g) || []).length, 1);
  assert.match(after, /Undone/);
  assert.match(after, /added/); // the restored expense is back in the feed
});
