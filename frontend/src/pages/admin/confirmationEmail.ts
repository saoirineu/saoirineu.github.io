import type { ConfirmationEmailState, ResendConfirmationStatus } from '../../lib/users';

// What the unconfirmed-signups panel says about a signup's confirmation email, and about
// an administrator's attempt to resend it. Our email goes through the mail queue, which
// retries when the hosting's bot protection refuses the relay (docs/email-delivery.md).

export type ConfirmationEmailView =
  /** No confirmation email of ours was ever queued for the account. */
  | { kind: 'none' }
  /** Queued, and the first attempt has not finished yet. */
  | { kind: 'sending' }
  | { kind: 'sent'; at: string | null }
  /** `nextAt` is null when the next attempt is already due (the retry runs every 5 minutes). */
  | { kind: 'retrying'; attempts: number; nextAt: string | null; error: string | null }
  | { kind: 'gave-up'; attempts: number; error: string | null }
  /** Stopped because it no longer applied; rare for an address that is still unconfirmed. */
  | { kind: 'cancelled' };

export function confirmationEmailView(state: ConfirmationEmailState | null | undefined, now: number): ConfirmationEmailView {
  if (!state) return { kind: 'none' };

  switch (state.status) {
    case 'sent':
      return { kind: 'sent', at: state.sentAt };
    case 'failed':
      return { kind: 'gave-up', attempts: state.attempts, error: state.lastError };
    case 'cancelled':
      return { kind: 'cancelled' };
  }

  // Still pending. The queue marks an expired email as failed only on its next pass.
  if (state.expiresAt && Date.parse(state.expiresAt) <= now) {
    return { kind: 'gave-up', attempts: state.attempts, error: state.lastError };
  }
  if (!state.attempts || !state.lastError) return { kind: 'sending' };

  const nextAt = state.nextAttemptAt && Date.parse(state.nextAttemptAt) > now ? state.nextAttemptAt : null;
  return { kind: 'retrying', attempts: state.attempts, nextAt, error: state.lastError };
}

/** Whether the panel should keep refreshing: some email is still on its way. */
export function confirmationEmailsInFlight(states: (ConfirmationEmailState | null | undefined)[]) {
  return states.some(state => state?.status === 'pending');
}

export type ResendFeedback =
  | { kind: 'sent'; email: string; at: string }
  | { kind: 'queued'; email: string }
  | { kind: 'already-verified' }
  | { kind: 'rate-limited' }
  | { kind: 'link-throttled' }
  | { kind: 'not-found' }
  | { kind: 'error'; detail: string };

export function resendFeedbackFromResult(result: { status: ResendConfirmationStatus; email: string }, at: string): ResendFeedback {
  switch (result.status) {
    case 'sent':
      return { kind: 'sent', email: result.email, at };
    case 'queued':
      return { kind: 'queued', email: result.email };
    default:
      return { kind: 'already-verified' };
  }
}

/** The callable puts a `reason` in the error details for the refusals worth explaining. */
export function resendFeedbackFromError(error: unknown): ResendFeedback {
  const details = typeof error === 'object' && error !== null && 'details' in error
    ? (error as { details?: unknown }).details
    : undefined;
  const reason = typeof details === 'object' && details !== null && 'reason' in details
    ? (details as { reason?: unknown }).reason
    : undefined;

  if (reason === 'rate-limited' || reason === 'link-throttled' || reason === 'not-found') return { kind: reason };
  return { kind: 'error', detail: error instanceof Error ? error.message : String(error ?? '') };
}
