import assert from 'node:assert/strict';
import { test } from 'node:test';

import { computeCapacityRows, eventCapacityBuckets, holdsPlace, statusBlocksCapacity } from './eventCapacity';

test('only statuses that hold a place block capacity', () => {
  for (const status of ['pending', 'under-review', 'approved']) {
    assert.equal(statusBlocksCapacity(status), true, status);
  }
  for (const status of ['rejected', 'archived', 'payment-overdue', '', null, undefined, 7]) {
    assert.equal(statusBlocksCapacity(status), false, String(status));
  }
});

test('a refusal gives back the place of a pending registration', () => {
  const pending = { status: 'pending' };
  assert.equal(holdsPlace(pending), true);
  for (const answer of ['approved', 'approved-interview', 'approved-psychologist']) {
    assert.equal(holdsPlace({ ...pending, leaderApproval: answer }), true, answer);
  }
  assert.equal(holdsPlace({ ...pending, leaderApproval: 'rejected' }), false);
  assert.equal(holdsPlace({ ...pending, leaderApproval: 'approved', paymentApproval: 'rejected' }), false);
  assert.equal(holdsPlace({ ...pending, leaderApproval: 'approved', paymentApproval: 'approved' }), true);
});

test('a status set by an event admin counts whatever was answered', () => {
  const refused = { leaderApproval: 'rejected', paymentApproval: 'rejected' };
  for (const status of ['approved', 'under-review']) assert.equal(holdsPlace({ ...refused, status }), true, status);
  for (const status of ['rejected', 'archived', 'payment-overdue']) {
    assert.equal(holdsPlace({ status, leaderApproval: 'approved', paymentApproval: 'approved' }), false, status);
  }
});

test('total mode yields a single bucket', () => {
  assert.deepEqual(eventCapacityBuckets({ capacityMode: 'total', totalSlots: 40 }), [
    { id: 'total', capacity: 40 }
  ]);
});

test('rooms mode yields one bucket per named room', () => {
  assert.deepEqual(
    eventCapacityBuckets({
      capacityMode: 'rooms',
      rooms: [
        { name: 'Aurora', capacity: 4 },
        { name: 'Cedro', capacity: 2 }
      ]
    }),
    [
      { id: 'Aurora', capacity: 4 },
      { id: 'Cedro', capacity: 2 }
    ]
  );
});

test('malformed events degrade to an empty or zero bucket rather than throwing', () => {
  assert.deepEqual(eventCapacityBuckets(undefined), []);
  assert.deepEqual(eventCapacityBuckets({}), [{ id: 'total', capacity: 0 }]);
  assert.deepEqual(eventCapacityBuckets({ capacityMode: 'total', totalSlots: -5 }), [
    { id: 'total', capacity: 0 }
  ]);
  assert.deepEqual(eventCapacityBuckets({ capacityMode: 'rooms', rooms: 'nope' }), []);
  // A room with no name cannot be counted against, so it is dropped.
  assert.deepEqual(eventCapacityBuckets({ capacityMode: 'rooms', rooms: [{ capacity: 3 }] }), []);
});

test('a room type is counted by its id, whatever its name becomes', () => {
  const event = {
    capacityMode: 'rooms',
    rooms: [
      { id: 'Aurora', name: 'Camera 1/2', capacity: 4 },
      // Without an id of its own, the name stands in.
      { name: 'Cedro', capacity: 2 },
      { id: '', name: 'Luce', capacity: 1 }
    ]
  };
  assert.deepEqual(eventCapacityBuckets(event).map(bucket => bucket.id), ['Aurora', 'Cedro', 'Luce']);
  const rows = computeCapacityRows(eventCapacityBuckets(event), ['Aurora', 'Aurora', 'Cedro'].map(capacityBucket => ({ capacityBucket, status: 'pending' })));
  assert.deepEqual(rows.map(row => row.reserved), [2, 1, 0]);
});

test('a room type whose name cannot be a document id does not stop the others', () => {
  const rooms = ['Camera 3/4 posti', '.', '..', '__camera__', 'Camera 3-4 posti'].map(name => ({ name, capacity: 4 }));
  assert.deepEqual(eventCapacityBuckets({ capacityMode: 'rooms', rooms }), [{ id: 'Camera 3-4 posti', capacity: 4 }]);
});

test('reserved counts only blocking registrations in that bucket', () => {
  const rows = computeCapacityRows(
    [{ id: 'total', capacity: 10 }],
    [
      { capacityBucket: 'total', status: 'pending' },
      { capacityBucket: 'total', status: 'approved' },
      { capacityBucket: 'total', status: 'under-review' },
      { capacityBucket: 'total', status: 'pending', leaderApproval: 'rejected' },
      { capacityBucket: 'total', status: 'rejected' },
      { capacityBucket: 'total', status: 'archived' }
    ]
  );
  assert.deepEqual(rows, [{ id: 'total', capacity: 10, reserved: 3, available: 7 }]);
});

test('registrations are counted against their own bucket only', () => {
  const rows = computeCapacityRows(
    [
      { id: 'Aurora', capacity: 4 },
      { id: 'Cedro', capacity: 2 }
    ],
    [
      { capacityBucket: 'Aurora', status: 'pending' },
      { capacityBucket: 'Aurora', status: 'approved' },
      { capacityBucket: 'Cedro', status: 'pending' }
    ]
  );
  assert.deepEqual(rows, [
    { id: 'Aurora', capacity: 4, reserved: 2, available: 2 },
    { id: 'Cedro', capacity: 2, reserved: 1, available: 1 }
  ]);
});

test('registrations naming no bucket, or an unknown one, count against nothing', () => {
  const rows = computeCapacityRows(
    [{ id: 'Aurora', capacity: 4 }],
    [
      { status: 'pending' },
      { capacityBucket: '', status: 'pending' },
      { capacityBucket: 'Demolished Room', status: 'pending' },
      { capacityBucket: 42, status: 'pending' }
    ]
  );
  assert.deepEqual(rows, [{ id: 'Aurora', capacity: 4, reserved: 0, available: 4 }]);
});

test('an over-subscribed bucket reads as full, never as negative availability', () => {
  // Rooms can shrink after people have booked; availability must not go negative.
  const rows = computeCapacityRows(
    [{ id: 'Aurora', capacity: 2 }],
    Array.from({ length: 5 }, () => ({ capacityBucket: 'Aurora', status: 'pending' }))
  );
  assert.deepEqual(rows, [{ id: 'Aurora', capacity: 2, reserved: 2, available: 0 }]);
});

test('an empty event yields an empty, not a broken, snapshot', () => {
  assert.deepEqual(computeCapacityRows([], [{ capacityBucket: 'total', status: 'pending' }]), []);
  assert.deepEqual(computeCapacityRows([{ id: 'total', capacity: 3 }], []), [
    { id: 'total', capacity: 3, reserved: 0, available: 3 }
  ]);
});
