import { describe, expect, it } from 'vitest';

import { deliveryProblemCount, formatCount, mailEventLabel, mailEventReason, usageMeter } from './emailHealth';

describe('usageMeter', () => {
  it('stays ok below 80% of the allowance', () => {
    expect(usageMeter(0, 200)).toEqual({ level: 'ok', percent: 0 });
    expect(usageMeter(3, 6000)).toEqual({ level: 'ok', percent: 0.1 });
    expect(usageMeter(159, 200)).toEqual({ level: 'ok', percent: 79.5 });
  });

  it('flags 80% and above as high, and the full allowance as full', () => {
    expect(usageMeter(160, 200)).toEqual({ level: 'high', percent: 80 });
    expect(usageMeter(200, 200)).toEqual({ level: 'full', percent: 100 });
  });

  it('caps the bar at 100% when the count passes the allowance', () => {
    expect(usageMeter(260, 200)).toEqual({ level: 'full', percent: 100 });
  });

  it('treats a missing allowance as full rather than dividing by zero', () => {
    expect(usageMeter(1, 0)).toEqual({ level: 'full', percent: 100 });
  });
});

describe('formatCount', () => {
  it('uses the site language thousands separator', () => {
    expect(formatCount(6000, 'en')).toBe('6,000');
    expect(formatCount(6000, 'it')).toBe('6.000');
    expect(formatCount(6000, 'pt')).toBe('6.000');
    expect(formatCount(1234567, 'es')).toBe('1.234.567');
  });

  it('leaves small numbers alone', () => {
    expect(formatCount(0, 'en')).toBe('0');
    expect(formatCount(200, 'it')).toBe('200');
  });
});

describe('deliveryProblemCount', () => {
  it('counts bounces, blocks, spam reports and unsubscribes, not deliveries or deferrals', () => {
    expect(deliveryProblemCount({ delivered: 40, deferred: 3, softBounced: 1, hardBounced: 2, blocked: 1, spam: 1, unsubscribed: 1 })).toBe(6);
    expect(deliveryProblemCount({ delivered: 40, deferred: 3, softBounced: 0, hardBounced: 0, blocked: 0, spam: 0, unsubscribed: 0 })).toBe(0);
  });
});

describe('mailEventLabel', () => {
  it('tells hard from soft bounces, treating an unknown kind of bounce as hard', () => {
    expect(mailEventLabel({ event: 'bounce', hardBounce: true })).toBe('hardBounce');
    expect(mailEventLabel({ event: 'bounce', hardBounce: false })).toBe('softBounce');
    expect(mailEventLabel({ event: 'bounce', hardBounce: null })).toBe('hardBounce');
  });

  it('keeps the other reports as they are and ignores unknown ones', () => {
    expect(mailEventLabel({ event: 'blocked', hardBounce: null })).toBe('blocked');
    expect(mailEventLabel({ event: 'spam', hardBounce: null })).toBe('spam');
    expect(mailEventLabel({ event: 'unsub', hardBounce: null })).toBe('unsub');
    expect(mailEventLabel({ event: null, hardBounce: null })).toBeNull();
  });
});

describe('mailEventReason', () => {
  it("joins Mailjet's wording and leaves out what is missing", () => {
    expect(mailEventReason({ errorRelatedTo: 'recipient', error: 'user unknown', source: null })).toBe('recipient / user unknown');
    expect(mailEventReason({ errorRelatedTo: null, error: null, source: 'JMRPP' })).toBe('JMRPP');
    expect(mailEventReason({ errorRelatedTo: null, error: null, source: null })).toBeNull();
  });
});
