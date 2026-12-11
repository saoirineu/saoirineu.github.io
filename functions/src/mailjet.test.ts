import assert from 'node:assert/strict';
import { test } from 'node:test';

import { assertMailjetSuccess, buildMailjetPayload } from './mailjet';

test('builds one untracked plain-text message with all recipients in To', () => {
  const subject = 'Confirmação — Portal Integração ICEFLU';
  const text = 'Confirme seu e-mail:\nhttps://portal.example/confirm?token=example\n';
  assert.deepEqual(buildMailjetPayload({
    to: ['first@example.com ', 'second@example.com', 'first@example.com'], subject, text,
  }), {
    Messages: [{
      From: { Email: 'info@santodaime.it', Name: 'Portal Integração ICEFLU' },
      ReplyTo: { Email: 'info@santodaime.it' },
      To: [{ Email: 'first@example.com' }, { Email: 'second@example.com' }],
      Subject: subject,
      TextPart: text,
      TrackOpens: 'disabled',
      TrackClicks: 'disabled',
    }],
  });
});

test('accepts a single recipient address', () => {
  const payload = buildMailjetPayload({ to: 'one@example.com', subject: 'Subject', text: 'Body' });
  assert.deepEqual(payload.Messages[0].To, [{ Email: 'one@example.com' }]);
});

test('accepts an HTTP success with one successful message', () => {
  assert.doesNotThrow(() => assertMailjetSuccess(200, { Messages: [{ Status: 'success' }] }));
});

test('rejects HTTP errors, even with no JSON or a successful-looking message', () => {
  assert.throws(() => assertMailjetSuccess(429, null), { message: 'Mailjet HTTP 429' });
  assert.throws(() => assertMailjetSuccess(503, { Messages: [{ Status: 'success' }] }), { message: 'Mailjet HTTP 503' });
  assert.throws(() => assertMailjetSuccess(401, { ErrorCode: 'mj-0015' }), { message: 'Mailjet HTTP 401 (mj-0015)' });
});

test('reports a per-message rejection without echoing provider error text', () => {
  const body = { Messages: [{
    Status: 'error',
    Errors: [{ ErrorCode: 'send-0008', ErrorMessage: 'Rejected test@example.com' }],
  }] };
  assert.throws(() => assertMailjetSuccess(200, body), { message: 'Mailjet HTTP 200: message rejected (send-0008)' });
});

test('rejects missing, malformed, unexpected or ambiguous message results', () => {
  for (const body of [null, {}, { Messages: [] }, { Messages: 'success' }, { Messages: [null] },
    { Messages: [{ Status: 'pending' }] }, { Messages: [{ Status: 'success' }, { Status: 'error' }] }]) {
    assert.throws(() => assertMailjetSuccess(200, body), { message: 'Mailjet HTTP 200: missing or unexpected message status' });
  }
});
