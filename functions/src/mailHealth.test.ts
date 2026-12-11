import assert from 'node:assert/strict';
import { test } from 'node:test';

import { summarizeQueue } from './mailHealth';

test('counts emails by outcome and recipients by route', () => {
  assert.deepEqual(summarizeQueue([
    { status: 'sent', to: ['a@gmail.com'], deliveries: [{ to: 'a@gmail.com', via: 'mailjet' }] },
    { status: 'sent', to: [], deliveries: [{ to: 'info@santodaime.it', via: 'relay' }, { to: 'b@gmail.com', via: 'mailjet' }] },
    { status: 'sent', to: ['old@gmail.com', 'info@santodaime.it'] },
    { status: 'pending', to: ['info@santodaime.it'], deliveries: [{ to: 'c@gmail.com', via: 'mailjet' }] },
    { status: 'pending', to: ['d@gmail.com'] },
    { status: 'failed', to: ['e@gmail.com'] },
    { status: 'cancelled', to: ['f@gmail.com'] },
  ]), {
    emails: 7, sent: 3, waiting: 2, failed: 1, cancelled: 1,
    recipients: { mailjet: 3, relay: 1, untracked: 2 },
  });
});

test('an empty window and odd documents count as nothing', () => {
  assert.deepEqual(summarizeQueue([]), {
    emails: 0, sent: 0, waiting: 0, failed: 0, cancelled: 0, recipients: { mailjet: 0, relay: 0, untracked: 0 },
  });
  assert.deepEqual(summarizeQueue([{ status: 'sent', deliveries: [null, { via: 'pigeon' }] }]).recipients, { mailjet: 0, relay: 0, untracked: 0 });
});
