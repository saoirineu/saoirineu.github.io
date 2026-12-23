import { describe, expect, it } from 'vitest';

import {
  canSendLeaderLink,
  leaderLinkErrorMessage,
  leaderLinkSentMessage,
  needsSelfNominationConfirm,
  selfNominationQuestion
} from './leaderLink';

/** As the Firebase SDK reports a refusal of ours. */
const refusal = (reason: string) => Object.assign(new Error('refused'), { code: 'functions/failed-precondition', details: { reason } });

describe('canSendLeaderLink', () => {
  const registration = { status: 'pending', centerLeaderEmail: 'leader@example.com' } as const;

  it('offers the link until the leader gives a final answer', () => {
    expect(canSendLeaderLink(registration)).toBe(true);
    expect(canSendLeaderLink({ ...registration, leaderApproval: 'approved-interview' })).toBe(true);
    expect(canSendLeaderLink({ ...registration, leaderApproval: 'approved-psychologist' })).toBe(true);
    expect(canSendLeaderLink({ ...registration, leaderApproval: 'approved' })).toBe(false);
    expect(canSendLeaderLink({ ...registration, leaderApproval: 'rejected' })).toBe(false);
  });

  it('does not offer it once the administration has settled the registration', () => {
    expect(canSendLeaderLink({ ...registration, status: 'under-review' })).toBe(true);
    for (const status of ['approved', 'rejected', 'archived'] as const) {
      expect(canSendLeaderLink({ ...registration, status })).toBe(false);
    }
  });

  it('needs an address to send it to', () => {
    expect(canSendLeaderLink({ status: 'pending' })).toBe(false);
    expect(canSendLeaderLink({ status: 'pending', centerLeaderEmail: '' })).toBe(false);
  });
});

describe('what the page says about a link sent again', () => {
  it('names the address, and tells sent from queued', () => {
    expect(leaderLinkSentMessage({ status: 'sent', email: 'leader@example.com' })).toBe('Link enviado para leader@example.com.');
    expect(leaderLinkSentMessage({ status: 'queued', email: 'leader@example.com' })).toMatch(/leader@example\.com está na fila/);
    expect(selfNominationQuestion('anna@example.com')).toContain('anna@example.com');
  });

  it('asks for a confirmation only when the person named themselves', () => {
    expect(needsSelfNominationConfirm(refusal('self-nominated'))).toBe(true);
    expect(needsSelfNominationConfirm(refusal('answered'))).toBe(false);
    expect(needsSelfNominationConfirm(new Error('offline'))).toBe(false);
  });

  it('explains every refusal of the function', () => {
    const reasons = ['not-found', 'no-address', 'answered', 'address-changed', 'self-nominated', 'rate-limited'];
    const messages = reasons.map(reason => leaderLinkErrorMessage(refusal(reason)));
    expect(new Set(messages).size).toBe(reasons.length);
    expect(messages.some(message => message.includes('refused'))).toBe(false);
  });

  it('passes any other error through', () => {
    expect(leaderLinkErrorMessage(new Error('offline'))).toBe('Não foi possível enviar o link: offline');
    expect(leaderLinkErrorMessage(refusal('new-reason'))).toBe('Não foi possível enviar o link: refused');
  });
});
