import assert from 'node:assert/strict';
import { test } from 'node:test';

import { mailjetUsageQuery, summarizeMailjetUsage } from './mailjetUsage';

const now = Date.parse('2026-12-11T17:40:00Z');

test('asks for daily message counters starting 29 days before today', () => {
  const url = new URL(mailjetUsageQuery(now));
  assert.equal(url.origin + url.pathname, 'https://api.mailjet.com/v3/REST/statcounters');
  assert.equal(url.searchParams.get('CounterSource'), 'APIKey');
  assert.equal(url.searchParams.get('CounterTiming'), 'Message');
  assert.equal(url.searchParams.get('CounterResolution'), 'Day');
  assert.equal(url.searchParams.get('FromTS'), '2026-11-12T00:00:00Z');
});

test('counts today and the last 30 days from the daily totals', () => {
  const body = { Count: 3, Data: [
    { Timeslice: '2026-11-12T00:00:00Z', Total: 5, MessageSentCount: 5 },
    { Timeslice: '2026-12-10T00:00:00Z', Total: 40, MessageSentCount: 39, MessageDeferredCount: 1 },
    { Timeslice: '2026-12-11T00:00:00Z', Total: 2, MessageSentCount: 1, MessageDeferredCount: 1 },
  ] };
  assert.deepEqual(summarizeMailjetUsage(body, now), {
    today: 2, last30Days: 47, dailyLimit: 200, monthlyLimit: 6000,
    last30DaysByStatus: { delivered: 45, deferred: 2, softBounced: 0, hardBounced: 0, blocked: 0, spam: 0, unsubscribed: 0 },
  });
});

test('adds up each status over the window', () => {
  const body = { Data: [
    { Timeslice: '2026-12-01T00:00:00Z', Total: 10, MessageSentCount: 6, MessageHardBouncedCount: 1, MessageSoftBouncedCount: 1, MessageBlockedCount: 1, MessageSpamCount: 1 },
    { Timeslice: '2026-12-11T00:00:00Z', Total: 3, MessageSentCount: 1, MessageDeferredCount: 1, MessageUnsubscribedCount: 1 },
    { Timeslice: '2026-11-01T00:00:00Z', Total: 9, MessageSpamCount: 9 },
  ] };
  assert.deepEqual(summarizeMailjetUsage(body, now).last30DaysByStatus, {
    delivered: 7, deferred: 1, softBounced: 1, hardBounced: 1, blocked: 1, spam: 1, unsubscribed: 1,
  });
});

test('a day with no messages has no row and counts as zero', () => {
  assert.deepEqual(summarizeMailjetUsage({ Data: [] }, now), {
    today: 0, last30Days: 0, dailyLimit: 200, monthlyLimit: 6000,
    last30DaysByStatus: { delivered: 0, deferred: 0, softBounced: 0, hardBounced: 0, blocked: 0, spam: 0, unsubscribed: 0 },
  });
});

test('ignores rows outside the window and malformed rows', () => {
  const body = { Data: [
    { Timeslice: '2026-11-11T00:00:00Z', Total: 100 },
    { Timeslice: '2026-12-12T00:00:00Z', Total: 100 },
    { Timeslice: '2026-12-11T00:00:00Z', Total: '7' },
    { Timeslice: '2026-12-11T00:00:00Z', Total: -1 },
    { Total: 3 },
    null,
    { Timeslice: '2026-12-11T00:00:00Z', Total: 4 },
  ] };
  assert.deepEqual(summarizeMailjetUsage(body, now), {
    today: 4, last30Days: 4, dailyLimit: 200, monthlyLimit: 6000,
    last30DaysByStatus: { delivered: 0, deferred: 0, softBounced: 0, hardBounced: 0, blocked: 0, spam: 0, unsubscribed: 0 },
  });
});

test('refuses a response without a Data list', () => {
  for (const body of [null, {}, { Data: 'x' }, { ErrorMessage: 'nope', StatusCode: 400 }]) {
    assert.throws(() => summarizeMailjetUsage(body, now), { message: 'Mailjet statistics have no Data list' });
  }
});
