import assert from 'node:assert/strict';
import { test } from 'node:test';

import { buildUserApprovalEmailBody } from './approvalNotice';

const submitted = {
  approvalStatus: 'pending',
  approvalSubmittedAt: { seconds: 2, nanoseconds: 0 },
  fullName: 'Anna Bianchi',
  email: 'anna@example.com',
  identityDocumentPrimaryName: 'passport.jpg'
};

const notice = (before?: Record<string, unknown>, after: Record<string, unknown> = submitted) =>
  buildUserApprovalEmailBody({ uid: 'anna', before, after, reviewUrl: 'https://portal.example/admin/registrations' });

const FIRST = [
  'A user profile is ready for administrative approval.',
  '',
  'Name: Anna Bianchi',
  'Email: anna@example.com',
  'UID: anna',
  'Identity document: passport.jpg',
  '',
  'Review this registration here:',
  'https://portal.example/admin/registrations'
].join('\n');

const earlier = { approvalSubmittedAt: { seconds: 1, nanoseconds: 0 } };

test('a first submission says nothing about an earlier one', () => {
  for (const before of [undefined, {}, { approvalStatus: 'needs-profile', adminNote: 'Call them' }]) {
    assert.equal(notice(before), FIRST);
  }
});

test('after a revision request the notice opens with it and with the note', () => {
  assert.equal(
    notice({ ...earlier, approvalStatus: 'needs-info', adminNote: ' The photo is too dark to read. ' }),
    `Submitted again after a revision request.\nNote from the administration: The photo is too dark to read.\n\n${FIRST}`
  );
});

test('a revision request without a note leaves the note out', () => {
  for (const adminNote of [undefined, null, '', '  ']) {
    assert.equal(notice({ ...earlier, approvalStatus: 'needs-info', adminNote }), `Submitted again after a revision request.\n\n${FIRST}`);
  }
});

test('after an approval, or one that was revoked, the notice says so without the old note', () => {
  const adminNote = 'The photo is too dark to read.';
  assert.equal(notice({ ...earlier, approvalStatus: 'approved', adminNote }), `Submitted again after an earlier approval.\n\n${FIRST}`);
  assert.equal(notice({ ...earlier, approvalStatus: 'needs-profile', adminNote }), `Submitted again.\n\n${FIRST}`);
});

test('the name falls back to the other names, and what is missing is marked', () => {
  assert.ok(notice(undefined, { displayName: 'Anna B.' }).includes('\nName: Anna B.\n'));
  assert.ok(notice(undefined, { firstName: 'Anna', surname: 'Bianchi' }).includes('\nName: Anna Bianchi\n'));
  assert.ok(notice(undefined, {}).includes('\nName: —\nEmail: —\nUID: anna\nIdentity document: uploaded\n'));
});
