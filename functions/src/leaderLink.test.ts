import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  awaitsLeader,
  leaderChangedBeforeAnswer,
  leaderReviewGuard,
  leaderReviewGuardAllows,
  normalizeLeaderAddress,
  sameLeader
} from './leaderLink';

const registration = { status: 'pending', centerLeaderEmail: 'leader@example.com' };

test('an address is compared as the link is signed: without capitals or outer spaces', () => {
  assert.equal(normalizeLeaderAddress('  Leader@Example.COM '), 'leader@example.com');
  assert.equal(normalizeLeaderAddress(undefined), '');
  assert.equal(sameLeader(registration, { centerLeaderEmail: ' LEADER@example.com' }), true);
  // Not the same inbox for the signature, unlike in the self-nomination check.
  assert.equal(sameLeader(registration, { centerLeaderEmail: 'leader+events@example.com' }), false);
});

test('the leader still has something to say until a final answer', () => {
  assert.equal(awaitsLeader(registration), true);
  assert.equal(awaitsLeader({ ...registration, leaderApproval: null }), true);
  assert.equal(awaitsLeader({ ...registration, leaderApproval: 'approved-interview' }), true);
  assert.equal(awaitsLeader({ ...registration, leaderApproval: 'approved-psychologist' }), true);
  assert.equal(awaitsLeader({ ...registration, leaderApproval: 'approved' }), false);
  assert.equal(awaitsLeader({ ...registration, leaderApproval: 'rejected' }), false);
  assert.equal(awaitsLeader(undefined), false);
});

test('a registration the administration has settled awaits nobody', () => {
  for (const status of ['approved', 'rejected', 'archived']) {
    assert.equal(awaitsLeader({ ...registration, status }), false, status);
  }
  for (const status of ['pending', 'under-review', 'payment-overdue']) {
    assert.equal(awaitsLeader({ ...registration, status }), true, status);
  }
});

test('naming another leader before anyone answered sends a link', () => {
  const corrected = { ...registration, centerLeaderEmail: 'other@example.com' };
  assert.equal(leaderChangedBeforeAnswer(registration, corrected), true);
  assert.equal(leaderChangedBeforeAnswer({ status: 'pending' }, registration), true);
});

test('an edit that keeps the leader, or removes them, sends nothing', () => {
  assert.equal(leaderChangedBeforeAnswer(registration, { ...registration, church: 'Another' }), false);
  assert.equal(leaderChangedBeforeAnswer(registration, { ...registration, centerLeaderEmail: ' Leader@Example.com ' }), false);
  assert.equal(leaderChangedBeforeAnswer(registration, { status: 'pending' }), false);
});

test('after an answer, naming another leader sends nothing by itself', () => {
  for (const leaderApproval of ['approved', 'rejected', 'approved-interview', 'approved-psychologist']) {
    const answered = { ...registration, leaderApproval };
    assert.equal(leaderChangedBeforeAnswer(answered, { ...answered, centerLeaderEmail: 'friend@example.com' }), false, leaderApproval);
  }
});

test('a queued link is dropped once it is out of date', () => {
  const guard = leaderReviewGuard('events/e/registrations/r', { ...registration, centerLeaderEmail: ' Leader@example.com' });
  assert.deepEqual(guard, { type: 'leaderReview', path: 'events/e/registrations/r', address: 'leader@example.com', answer: null });

  assert.equal(leaderReviewGuardAllows(guard, { exists: true, data: registration }), true);
  assert.equal(leaderReviewGuardAllows(guard, { exists: false }), false);
  assert.equal(leaderReviewGuardAllows(guard, { exists: true, data: { ...registration, centerLeaderEmail: 'other@example.com' } }), false);
  assert.equal(leaderReviewGuardAllows(guard, { exists: true, data: { ...registration, leaderApproval: 'approved-interview' } }), false);
  assert.equal(leaderReviewGuardAllows(guard, { exists: true, data: { ...registration, status: 'rejected' } }), false);
});

test('a link sent again for the interview outcome is dropped once it is recorded', () => {
  const awaitingOutcome = { ...registration, leaderApproval: 'approved-interview' };
  const guard = leaderReviewGuard('events/e/registrations/r', awaitingOutcome);
  assert.equal(leaderReviewGuardAllows(guard, { exists: true, data: awaitingOutcome }), true);
  assert.equal(leaderReviewGuardAllows(guard, { exists: true, data: { ...registration, leaderApproval: 'approved' } }), false);
});
