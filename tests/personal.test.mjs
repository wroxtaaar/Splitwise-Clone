import test from 'node:test';
import assert from 'node:assert/strict';
const mem = new Map();
globalThis.localStorage = { getItem: (k) => (mem.has(k) ? mem.get(k) : null), setItem: (k, v) => mem.set(k, String(v)), removeItem: (k) => mem.delete(k) };
globalThis.document = { querySelector: () => null };

async function setup() {
  const store = await import('../js/store.js');
  const { setMe } = await import('../js/logic.js');
  const m = await import('../js/model.js');
  setMe('a');
  store.init('personal-test-' + Math.random());
  store.putMany('people', [{ id: 'a', name: 'Me', isUser: true }, { id: 'b', name: 'Papa', isUser: true }]);
  store.put('groups', { id: 'home', name: 'Home', members: ['a', 'b'] });
  store.put('groups', { id: 'pers', name: ' personal ', members: ['a', 'b'] });
  const exp = (id, groupId, amount) => ({
    id, description: id, amount, payer: 'a', groupId, date: '2026-12-01', splits: { b: amount }, createdBy: 'a',
  });
  // I paid 1000 in Home and 5000 in Personal; Papa owes me all of both
  store.putMany('expenses', [exp('e1', 'home', 1000), exp('e2', 'pers', 5000)]);
  return { store, m };
}

test('the Personal group is found by its name, ignoring case and spaces', async () => {
  const { m } = await setup();
  assert.equal(m.isPersonalGroup({ name: 'Personal' }), true);
  assert.equal(m.isPersonalGroup({ name: '  PERSONAL ' }), true);
  assert.equal(m.isPersonalGroup({ name: 'Personal trip' }), false);
  assert.equal(m.isPersonalGroup(null), false);
  assert.deepEqual([...m.personalGroupIds()], ['pers']);
});

test('the overall total leaves the Personal group out but the group keeps its own balance', async () => {
  const { m } = await setup();
  const o = m.overall();
  assert.equal(o.net, 1000);
  assert.equal(o.balances.b, 1000);
  assert.equal(o.personalLeftOut, true);
  assert.equal(m.groupSummary('pers').net, 5000);
  assert.equal(m.groupSummary('home').net, 1000);
});

test('without a Personal group nothing changes', async () => {
  const { store, m } = await setup();
  store.removeGroup('pers'); // takes its expenses with it
  const o = m.overall();
  assert.equal(o.net, 1000);
  assert.equal(o.personalLeftOut, false);
});

test('a payment that is not pinned to a group is never spread into Personal', async () => {
  const { m } = await setup();
  // Papa pays me 6000: only the 1000 owed in Home can be settled, the rest becomes a non-group payment
  const plan = m.planSettlement('b', 'a', 6000);
  assert.deepEqual(plan.filter((p) => p.groupId === 'pers'), []);
  assert.equal(plan.find((p) => p.groupId === 'home').amount, 1000);
  assert.equal(plan.reduce((t, p) => t + p.amount, 0), 6000);
});

test('a group with only me in it shows what I spent, with no balance', async () => {
  const { store, m } = await setup();
  store.put('groups', { id: 'solo', name: 'Personal', members: ['a'] });
  store.putMany('expenses', [
    { id: 's1', description: 'petrol', amount: 30000, payer: 'a', groupId: 'solo', date: '2026-12-07', splits: { a: 30000 }, createdBy: 'a' },
    { id: 's2', description: 'sim', amount: 35000, payer: 'a', groupId: 'solo', date: '2026-12-06', splits: { a: 35000 }, createdBy: 'a' },
  ]);
  const s = m.groupSummary('solo');
  assert.equal(s.solo, true);
  assert.equal(s.spent, 65000);
  assert.equal(s.net, 0);
  assert.equal(m.groupSummary('home').solo, false);
});
