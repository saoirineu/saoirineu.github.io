import assert from 'node:assert/strict';
import { test } from 'node:test';

import { sameWorkExit, workExitChanges, workExitTransactionId, workExitTransactions } from './workSacrament';

const liquid = { stockId: 'stock-1', itemId: 'item-1', itemLabel: '2º grau', quantity: 0.75, unit: 'L' };
const gel = { stockId: 'stock-2', itemId: 'item-gel', itemLabel: 'gel', quantity: 0.2, unit: 'kg' };

// A record saved before 2026-12-11 names a single batch.
const work = {
  churchId: 'it-stella-azzurra',
  churchName: 'Stella Azzurra',
  date: '2026-09-15',
  workTypeId: 'concentracao',
  workTypeLabel: 'Concentração',
  createdBy: 'manager-uid',
  sacrament: liquid
};
const { sacrament: _single, ...base } = work;
const multi = { ...base, sacraments: [liquid, gel] };

const only = (movements: ReturnType<typeof workExitTransactions>) => {
  assert.equal(movements.size, 1);
  return [...movements.values()][0];
};

test('the first batch keeps the id a single batch had; the others are numbered', () => {
  assert.equal(workExitTransactionId('abc'), 'work-abc');
  assert.equal(workExitTransactionId('abc', 0), 'work-abc');
  assert.equal(workExitTransactionId('abc', 1), 'work-abc-2');
  assert.equal(workExitTransactionId('abc', 2), 'work-abc-3');
});

test('a work with a batch and quantity yields one exit movement', () => {
  assert.deepEqual([...workExitTransactions('w1', work)], [['work-w1', {
    itemId: 'item-1',
    stockId: 'stock-1',
    type: 'exit',
    date: '2026-09-15',
    destinationChurchId: 'it-stella-azzurra',
    destinationChurchName: 'Stella Azzurra',
    quantity: 0.75,
    notes: 'Trabalho: Concentração (Stella Azzurra)',
    workId: 'w1',
    createdBy: 'manager-uid'
  }]]);
});

test('a work with several batches yields one movement per batch, each from its own stock', () => {
  const movements = workExitTransactions('w1', multi);
  assert.deepEqual([...movements.keys()], ['work-w1', 'work-w1-2']);
  assert.deepEqual(movements.get('work-w1-2'), { ...movements.get('work-w1'), itemId: 'item-gel', stockId: 'stock-2', quantity: 0.2 });
});

test('the list wins over a single batch left on the record', () => {
  assert.equal(only(workExitTransactions('w1', { ...multi, sacraments: [gel], sacrament: liquid })).itemId, 'item-gel');
});

test('the free-text label wins for works of type "other"', () => {
  const movement = only(workExitTransactions('w1', { ...work, workTypeId: 'other', workTypeLabel: 'Outro', workTypeOther: 'Hinário da Madrinha' }));
  assert.equal(movement.notes, 'Trabalho: Hinário da Madrinha (Stella Azzurra)');
});

test('deleted works and works without usable Daime yield no movement', () => {
  assert.equal(workExitTransactions('w1', undefined).size, 0);
  assert.equal(workExitTransactions('w1', { ...work, sacrament: undefined }).size, 0);
  assert.equal(workExitTransactions('w1', { ...base, sacraments: [] }).size, 0);
  assert.equal(workExitTransactions('w1', { ...work, sacrament: { ...liquid, itemId: '' } }).size, 0);
  assert.equal(workExitTransactions('w1', { ...work, sacrament: { ...liquid, stockId: 7 } }).size, 0);
  for (const quantity of [0, -1, Number.NaN, '1', null]) {
    assert.equal(workExitTransactions('w1', { ...work, sacrament: { ...liquid, quantity } }).size, 0, String(quantity));
  }
});

test('an unusable batch keeps the others at their positions', () => {
  const movements = workExitTransactions('w1', { ...base, sacraments: [{ ...liquid, quantity: 0 }, gel] });
  assert.deepEqual([...movements.keys()], ['work-w1-2']);
});

test('edits that do not touch the Daime change nothing', () => {
  const before = workExitTransactions('w1', multi);
  const reviewed = workExitTransactions('w1', { ...multi, reviewStatus: 'reviewed', hymnalText: 'O Cruzeiro' });
  assert.deepEqual(workExitChanges(before, reviewed), { write: [], remove: [] });
});

test('an old single batch saved again as a one-row list changes nothing', () => {
  assert.deepEqual(workExitChanges(workExitTransactions('w1', work), workExitTransactions('w1', { ...base, sacraments: [liquid] })), { write: [], remove: [] });
});

test('a changed quantity, batch, or date rewrites that movement only', () => {
  const before = workExitTransactions('w1', multi);
  const changes = workExitChanges(before, workExitTransactions('w1', { ...multi, sacraments: [liquid, { ...gel, quantity: 0.3 }] }));
  assert.deepEqual(changes.write.map(([id]) => id), ['work-w1-2']);
  assert.deepEqual(changes.remove, []);
  assert.equal(workExitChanges(before, workExitTransactions('w1', { ...multi, date: '2026-09-14' })).write.length, 2);
});

test('adding a batch writes its movement; removing one deletes the movement left over', () => {
  const single = workExitTransactions('w1', work);
  const both = workExitTransactions('w1', multi);
  assert.deepEqual(workExitChanges(single, both).write.map(([id]) => id), ['work-w1-2']);
  // Dropping the first batch moves the second into first place: the first id is rewritten, the second removed.
  const changes = workExitChanges(both, workExitTransactions('w1', { ...base, sacraments: [gel] }));
  assert.deepEqual(changes.write.map(([id, movement]) => [id, movement.itemId]), [['work-w1', 'item-gel']]);
  assert.deepEqual(changes.remove, ['work-w1-2']);
  assert.deepEqual(workExitChanges(both, workExitTransactions('w1', undefined)), { write: [], remove: ['work-w1', 'work-w1-2'] });
});

test('appearing or disappearing Daime is a change, absence on both sides is not', () => {
  const movement = only(workExitTransactions('w1', work));
  assert.equal(sameWorkExit(null, movement), false);
  assert.equal(sameWorkExit(movement, null), false);
  assert.equal(sameWorkExit(null, null), true);
});
