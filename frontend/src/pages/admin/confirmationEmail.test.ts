import { describe, expect, it } from 'vitest';

import type { ConfirmationEmailState } from '../../lib/users';
import {
  confirmationEmailView,
  confirmationEmailsInFlight,
  resendFeedbackFromError,
  resendFeedbackFromResult
} from './confirmationEmail';

const now = Date.parse('2026-12-09T15:00:00Z');

function state(overrides: Partial<ConfirmationEmailState>): ConfirmationEmailState {
  return {
    status: 'pending',
    attempts: 0,
    requestedAt: '2026-12-09T14:53:35Z',
    sentAt: null,
    nextAttemptAt: '2026-12-09T14:53:35Z',
    expiresAt: '2026-12-10T14:53:35Z',
    lastError: null,
    ...overrides
  };
}

describe('confirmationEmailView', () => {
  it('reports no email when none was ever queued', () => {
    expect(confirmationEmailView(null, now)).toEqual({ kind: 'none' });
    expect(confirmationEmailView(undefined, now)).toEqual({ kind: 'none' });
  });

  it('reports a delivered email with its time', () => {
    expect(confirmationEmailView(state({ status: 'sent', attempts: 3, sentAt: '2026-12-09T15:03:40Z' }), now))
      .toEqual({ kind: 'sent', at: '2026-12-09T15:03:40Z' });
  });

  it('reports an email still on its first attempt as sending', () => {
    expect(confirmationEmailView(state({}), now)).toEqual({ kind: 'sending' });
  });

  it('reports a refused email with the time of the next attempt', () => {
    const refused = state({
      attempts: 2,
      lastError: 'Mail relay responded 403: "Visitor anti-robot validation"',
      nextAttemptAt: '2026-12-09T15:03:40Z'
    });
    expect(confirmationEmailView(refused, now)).toEqual({
      kind: 'retrying',
      attempts: 2,
      nextAt: '2026-12-09T15:03:40Z',
      error: 'Mail relay responded 403: "Visitor anti-robot validation"'
    });
  });

  it('leaves the next attempt open when it is already due', () => {
    const due = state({ attempts: 2, lastError: 'refused', nextAttemptAt: '2026-12-09T14:59:00Z' });
    expect(confirmationEmailView(due, now)).toMatchObject({ kind: 'retrying', nextAt: null });
  });

  it('reports a pending email past its expiry as given up, before the queue marks it', () => {
    const expired = state({ attempts: 7, lastError: 'refused', expiresAt: '2026-12-09T14:00:00Z' });
    expect(confirmationEmailView(expired, now)).toEqual({ kind: 'gave-up', attempts: 7, error: 'refused' });
  });

  it('reports an email the queue gave up on', () => {
    expect(confirmationEmailView(state({ status: 'failed', attempts: 8, lastError: 'refused' }), now))
      .toEqual({ kind: 'gave-up', attempts: 8, error: 'refused' });
  });

  it('reports a cancelled email', () => {
    expect(confirmationEmailView(state({ status: 'cancelled', attempts: 1 }), now)).toEqual({ kind: 'cancelled' });
  });
});

describe('confirmationEmailsInFlight', () => {
  it('is true while any email is pending', () => {
    expect(confirmationEmailsInFlight([null, state({ status: 'sent' }), state({ status: 'pending' })])).toBe(true);
  });

  it('is false once every email is settled', () => {
    expect(confirmationEmailsInFlight([null, undefined, state({ status: 'sent' }), state({ status: 'failed' })])).toBe(false);
  });
});

describe('resendFeedbackFromResult', () => {
  it('maps each status of the callable', () => {
    const at = '2026-12-09T15:00:00Z';
    expect(resendFeedbackFromResult({ status: 'sent', email: 'a@b.c' }, at)).toEqual({ kind: 'sent', email: 'a@b.c', at });
    expect(resendFeedbackFromResult({ status: 'queued', email: 'a@b.c' }, at)).toEqual({ kind: 'queued', email: 'a@b.c' });
    expect(resendFeedbackFromResult({ status: 'already-verified', email: 'a@b.c' }, at)).toEqual({ kind: 'already-verified' });
  });
});

describe('resendFeedbackFromError', () => {
  it('explains the refusals the callable names', () => {
    for (const reason of ['rate-limited', 'link-throttled', 'not-found'] as const) {
      const error = Object.assign(new Error('refused'), { code: 'functions/resource-exhausted', details: { reason } });
      expect(resendFeedbackFromError(error)).toEqual({ kind: reason });
    }
  });

  it('passes any other error through with its message', () => {
    const error = Object.assign(new Error('Could not generate the confirmation link.'), { details: { reason: 'link-failed' } });
    expect(resendFeedbackFromError(error)).toEqual({ kind: 'error', detail: 'Could not generate the confirmation link.' });
    expect(resendFeedbackFromError('offline')).toEqual({ kind: 'error', detail: 'offline' });
  });
});
