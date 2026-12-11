import assert from 'node:assert/strict';
import { test } from 'node:test';

import { mailEventId, parseMailjetEvents, shouldResendViaRelay, webhookAuthorized, type MailjetEvent } from './mailjetEvents';

const bounce = {
  event: 'bounce', time: 1797010074, MessageID: 288230419384857349, Message_GUID: '1ab23cd4-e567-8901-2345-6789f0ab1c2d',
  email: 'maria@gmial.com', mj_campaign_id: 0, mj_contact_id: 0, customcampaign: '', CustomID: 'verification-abc', Payload: '',
  blocked: false, hard_bounce: true, error_related_to: 'recipient', error: 'user unknown', comment: 'Host not found',
};

test('reads Mailjet bounce reports, one or grouped', () => {
  const expected: MailjetEvent = {
    event: 'bounce', email: 'maria@gmial.com', time: 1797010074000, customId: 'verification-abc',
    messageGuid: '1ab23cd4-e567-8901-2345-6789f0ab1c2d', error: 'user unknown', errorRelatedTo: 'recipient',
    hardBounce: true, source: null,
  };
  assert.deepEqual(parseMailjetEvents(bounce), [expected]);
  assert.deepEqual(parseMailjetEvents([bounce, bounce]), [expected, expected]);
});

test('reads spam complaints with their source and keeps empty fields as null', () => {
  assert.deepEqual(parseMailjetEvents({ event: 'spam', time: 10, email: 'a@outlook.com', CustomID: '', source: 'JMRPP' }), [{
    event: 'spam', email: 'a@outlook.com', time: 10000, customId: null, messageGuid: null, error: null,
    errorRelatedTo: null, hardBounce: null, source: 'JMRPP',
  }]);
});

test('drops events the portal does not track and malformed entries', () => {
  assert.deepEqual(parseMailjetEvents([
    { event: 'sent', time: 1, email: 'a@b.c' },
    { event: 'open', time: 1, email: 'a@b.c' },
    { event: 'bounce', email: 'a@b.c' },
    { event: 'bounce', time: 1 },
    { event: 'bounce', time: '1', email: 'a@b.c' },
    null, 'bounce', 42,
  ]), []);
  assert.deepEqual(parseMailjetEvents(undefined), []);
});

test('one document per report, so a retried webhook is not counted twice', () => {
  const [event] = parseMailjetEvents(bounce);
  assert.equal(mailEventId(event), 'bounce-1ab23cd4-e567-8901-2345-6789f0ab1c2d');
  assert.equal(mailEventId({ ...event, messageGuid: null, email: 'Maria/X@Gmial.com' }), 'bounce-1797010074000-maria_x@gmial.com');
});

test('only blocks unrelated to spam or unknown users go to the relay', () => {
  const [base] = parseMailjetEvents({ ...bounce, event: 'blocked', error_related_to: 'recipient', error: 'preblocked' });
  assert.equal(shouldResendViaRelay(base), true);
  assert.equal(shouldResendViaRelay({ ...base, errorRelatedTo: 'spam' }), false);
  assert.equal(shouldResendViaRelay({ ...base, error: 'spam preblocked' }), false);
  assert.equal(shouldResendViaRelay({ ...base, error: 'user unknown' }), false);
  assert.equal(shouldResendViaRelay({ ...base, event: 'bounce' }), false);
});

test('the webhook accepts the token as Basic auth or as a query parameter, nothing else', () => {
  const basic = (user: string, password: string) => `Basic ${Buffer.from(`${user}:${password}`).toString('base64')}`;
  assert.equal(webhookAuthorized(basic('mailjet', 's3cret'), undefined, 's3cret'), true);
  assert.equal(webhookAuthorized(basic('anyone', 's3cret'), undefined, 's3cret'), true);
  assert.equal(webhookAuthorized(undefined, 's3cret', 's3cret'), true);
  assert.equal(webhookAuthorized(basic('mailjet', 'wrong'), undefined, 's3cret'), false);
  assert.equal(webhookAuthorized(basic('mailjet', 's3cret'), undefined, ''), false);
  assert.equal(webhookAuthorized(`Basic ${Buffer.from('s3cret').toString('base64')}`, undefined, 's3cret'), false);
  assert.equal(webhookAuthorized(undefined, ['s3cret'], 's3cret'), false);
  assert.equal(webhookAuthorized('Bearer s3cret', undefined, 's3cret'), false);
});
