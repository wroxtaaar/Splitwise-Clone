// Derived data the screens need, built from the store and the pure logic.
import { ME, netBalances, pairBalance, simplifyDebts, myEffect } from './logic.js';
import * as store from './store.js';

export const NO_GROUP = 'none';

export function personName(id, { you = 'You' } = {}) {
  if (id === ME) return you;
  return store.getRecord('people', id)?.name || 'Someone';
}

export const friends = () => store.people().filter((p) => p.id !== ME).sort((a, b) => a.name.localeCompare(b.name));
export const allGroups = () => store.groups().filter((g) => (g.members || []).includes(ME)).sort((a, b) => a.name.localeCompare(b.name));

// Non-group expenses are private to the account that added them. Records predating
// createdBy remain visible for backwards compatibility because their author is unknown.
// An entry in a group is for that group's members only; a group the record names but that is unknown here stays visible.
const inMyGroup = (gid) => { const g = store.getRecord('groups', gid); return !g || (g.members || []).includes(ME); };
export const canSeeExpense = (e) => (e.groupId ? inMyGroup(e.groupId) : !e.createdBy || e.createdBy === ME);
export const canSeeSettlement = (s) => !s.groupId || inMyGroup(s.groupId);
export const visibleExpenses = () => store.expenses().filter(canSeeExpense);
export const visibleSettlements = () => store.settlements().filter(canSeeSettlement);

/** People I actually share something with: members of my groups, or anyone in an entry or payment I can see. */
export function myFriends() {
  const ids = new Set();
  allGroups().forEach((g) => (g.members || []).forEach((id) => ids.add(id)));
  visibleExpenses().forEach((e) => { ids.add(e.payer); Object.keys(e.splits || {}).forEach((i) => ids.add(i)); });
  visibleSettlements().forEach((x) => { ids.add(x.from); ids.add(x.to); });
  return friends().filter((p) => ids.has(p.id));
}

export function scope(groupId) {
  const match = (g) => (groupId === NO_GROUP ? !g : g === groupId);
  return {
    expenses: visibleExpenses().filter((e) => match(e.groupId)),
    settlements: visibleSettlements().filter((s) => match(s.groupId)),
  };
}

/** What each other person owes me (positive) or I owe them (negative), within a scope. */
export function myBalances(expensesIn, settlementsIn) {
  const out = {};
  const ids = new Set();
  expensesIn.forEach((e) => { ids.add(e.payer); Object.keys(e.splits || {}).forEach((i) => ids.add(i)); });
  settlementsIn.forEach((s) => { ids.add(s.from); ids.add(s.to); });
  ids.delete(ME);
  ids.forEach((id) => { out[id] = pairBalance(expensesIn, settlementsIn, ME, id); });
  return out;
}

/**
 * The group for personal spending. Whatever is in it stays visible inside the group itself, but it is left out of
 * the overall total, the per-friend balances and where an unpinned payment is spread.
 */
export const isPersonalGroup = (g) => !!g && String(g.name || '').trim().toLowerCase() === 'personal';
export const personalGroupIds = () => new Set(allGroups().filter(isPersonalGroup).map((g) => g.id));

export function overall() {
  const personal = personalGroupIds();
  const counted = (r) => !(r.groupId && personal.has(r.groupId));
  const balances = myBalances(visibleExpenses().filter(counted), visibleSettlements().filter(counted));
  let owed = 0;
  let owe = 0;
  for (const v of Object.values(balances)) { if (v > 0) owed += v; else owe += -v; }
  return { owed, owe, net: owed - owe, balances, personalLeftOut: personal.size > 0 };
}

/** Who owes whom directly, for every pair (used for non-group expenses, where simplifying would invent debts). */
function pairwiseDebts(expensesIn, settlementsIn) {
  const ids = new Set();
  expensesIn.forEach((e) => { ids.add(e.payer); Object.keys(e.splits || {}).forEach((i) => ids.add(i)); });
  settlementsIn.forEach((s) => { ids.add(s.from); ids.add(s.to); });
  const list = [...ids].sort();
  const out = [];
  for (let i = 0; i < list.length; i++) {
    for (let j = i + 1; j < list.length; j++) {
      const v = pairBalance(expensesIn, settlementsIn, list[i], list[j]); // what list[j] owes list[i]
      if (v > 0) out.push({ from: list[j], to: list[i], amount: v });
      else if (v < 0) out.push({ from: list[i], to: list[j], amount: -v });
    }
  }
  return out;
}

/**
 * Balances inside a group are simplified (fewest payments). Non-group expenses stay pairwise.
 * `lines` are the debts that involve me, so the list row and the detail page always agree.
 */
export function groupSummary(groupId) {
  const { expenses, settlements } = scope(groupId);
  const debts = groupId === NO_GROUP ? pairwiseDebts(expenses, settlements) : simplifyDebts(netBalances(expenses, settlements));
  const lines = debts
    .filter((d) => d.from === ME || d.to === ME)
    .map((d) => (d.from === ME ? { id: d.to, amount: -d.amount } : { id: d.from, amount: d.amount }))
    .sort((a, b) => Math.abs(b.amount) - Math.abs(a.amount));
  const net = lines.reduce((s, l) => s + l.amount, 0);
  // A group with only me in it (like Personal) is a record of my own spending: show what I spent, not a balance.
  const real = groupId === NO_GROUP ? null : store.getRecord('groups', groupId);
  const solo = !!real && (real.members || []).length <= 1;
  const spent = solo ? expenses.reduce((sum, e) => sum + (e.amount || 0), 0) : 0;
  return { net, lines, debts, expenses, settlements, solo, spent };
}

/** Everything that happened between me and one friend, newest first. */
export function friendLedger(friendId) {
  const items = [];
  for (const e of visibleExpenses()) {
    const effect =
      e.payer === ME ? (e.splits || {})[friendId] || 0
      : e.payer === friendId ? -((e.splits || {})[ME] || 0)
      : 0;
    if (effect !== 0) items.push({ kind: 'expense', record: e, effect });
  }
  for (const s of visibleSettlements()) {
    if (s.from === friendId && s.to === ME) items.push({ kind: 'settlement', record: s, effect: -s.amount });
    else if (s.from === ME && s.to === friendId) items.push({ kind: 'settlement', record: s, effect: s.amount });
  }
  items.sort(byRecent);
  return { items, balance: items.reduce((s, i) => s + i.effect, 0) };
}

export const byRecent = (a, b) =>
  (b.record?.date || b.date || '').localeCompare(a.record?.date || a.date || '') ||
  (b.record?.createdAt || b.createdAt || 0) - (a.record?.createdAt || a.createdAt || 0);

/**
 * Newest first. An expense or payment shows once, when it was added; every later edit or delete is its own
 * entry ("kind: log") with an Undo, like in Splitwise.
 */
export function activityFeed() {
  const items = [
    ...visibleExpenses().map((record) => ({ kind: 'expense', record, at: record.createdAt || record.updatedAt || 0 })),
    ...visibleSettlements().map((record) => ({ kind: 'settlement', record, at: record.createdAt || record.updatedAt || 0 })),
    ...store.activityLog().filter((l) => !(l.rec || l.record || {}).groupId || inMyGroup((l.rec || l.record).groupId)).map((record) => ({ kind: 'log', record, at: record.at || record.createdAt || 0 })),
  ];
  return items.sort((a, b) => b.at - a.at);
}

export const myEffectOn = (e) => myEffect(e, ME);

/**
 * A payment from `from` to `to` that isn't pinned to one group is spread over the groups where
 * `from` actually owes `to` (largest first), so every group balance goes down. Any excess is
 * recorded as a non-group payment.
 */
export function planSettlement(from, to, amount) {
  const scopes = [...allGroups().filter((g) => !isPersonalGroup(g)).map((g) => g.id), NO_GROUP]; // never into Personal
  const owed = scopes
    .map((id) => {
      const { expenses, settlements } = scope(id);
      return { id, owes: pairBalance(expenses, settlements, to, from) };
    })
    .filter((s) => s.owes > 0)
    .sort((a, b) => b.owes - a.owes);
  const plan = [];
  let left = amount;
  for (const s of owed) {
    if (left <= 0) break;
    const part = Math.min(left, s.owes);
    plan.push({ groupId: s.id === NO_GROUP ? null : s.id, amount: part });
    left -= part;
  }
  if (left > 0) {
    const loose = plan.find((p) => p.groupId === null);
    if (loose) loose.amount += left;
    else plan.push({ groupId: null, amount: left });
  }
  return plan;
}
