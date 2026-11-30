import test from 'node:test';
import assert from 'node:assert/strict';
import * as sel from '../js/ui/selection.js';

test.beforeEach(() => sel.clear());

test('keys split at the first colon only', () => {
  assert.equal(sel.keyOf('expenses', 'a1'), 'expenses:a1');
  assert.deepEqual(sel.splitKey('settlements:x:y'), ['settlements', 'x:y']);
});

test('toggle ticks and unticks, select never unticks', () => {
  assert.equal(sel.toggle('expenses', 'a'), 1);
  assert.equal(sel.toggle('settlements', 'b'), 2);
  assert.equal(sel.toggle('expenses', 'a'), 1);
  assert.equal(sel.select('settlements', 'b'), 1);
  assert.equal(sel.isSelected('settlements', 'b'), true);
  assert.equal(sel.isSelected('expenses', 'a'), false);
});

test('prune forgets rows that no longer exist', () => {
  sel.select('expenses', 'keep');
  sel.select('expenses', 'gone');
  sel.prune((coll, id) => id === 'keep');
  assert.deepEqual([...sel.selected], ['expenses:keep']);
});

test('wording', () => {
  assert.equal(sel.countText(3), '3 selected');
  assert.equal(sel.confirmText(1), 'Delete this item?');
  assert.equal(sel.confirmText(4), 'Delete these 4 items?');
  assert.equal(sel.doneText(1), 'Deleted');
  assert.equal(sel.doneText(4), 'Deleted 4 items');
});
