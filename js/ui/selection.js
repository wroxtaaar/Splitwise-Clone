// Which expenses/payments are ticked for "delete several". Keys look like "expenses:<id>" / "settlements:<id>".
// Pure state plus wording, so it can be unit tested without a page.
export const selected = new Set();

export const keyOf = (coll, id) => `${coll}:${id}`;

/** "expenses:abc" -> ["expenses", "abc"] (splits at the first colon only). */
export function splitKey(key) {
  const i = key.indexOf(':');
  return [key.slice(0, i), key.slice(i + 1)];
}

export const isSelected = (coll, id) => selected.has(keyOf(coll, id));

/** Tick or untick one row. Returns how many rows are ticked afterwards. */
export function toggle(coll, id) {
  const key = keyOf(coll, id);
  if (!selected.delete(key)) selected.add(key);
  return selected.size;
}

/** Long press: tick the row (never untick it). */
export function select(coll, id) {
  selected.add(keyOf(coll, id));
  return selected.size;
}

export const clear = () => selected.clear();

/** Forget rows that no longer exist (deleted here or on the other phone). `exists(coll, id)` says whether one does. */
export function prune(exists) {
  for (const key of [...selected]) {
    const [coll, id] = splitKey(key);
    if (!exists(coll, id)) selected.delete(key);
  }
}

export const countText = (n) => `${n} selected`;
export const confirmText = (n) => (n === 1 ? 'Delete this item?' : `Delete these ${n} items?`);
export const doneText = (n) => (n === 1 ? 'Deleted' : `Deleted ${n} items`);
