// The portal's own side of the email health panel: what the mail queue did with the
// emails of the last 30 days, and which route reached their recipients.

export type QueueSummary = {
  /** Emails queued in the window (a newer confirmation link replaces the older one). */
  emails: number;
  sent: number;
  /** Still waiting for a first attempt or a retry. */
  waiting: number;
  /** Given up after expiring. */
  failed: number;
  /** Dropped because they no longer applied (an address confirmed meanwhile, say). */
  cancelled: number;
  recipients: {
    mailjet: number;
    relay: number;
    /** Sent before 2026-12-11, when the queue started recording routes. */
    untracked: number;
  };
};

export function summarizeQueue(documents: Record<string, unknown>[]): QueueSummary {
  const summary: QueueSummary = {
    emails: 0, sent: 0, waiting: 0, failed: 0, cancelled: 0,
    recipients: { mailjet: 0, relay: 0, untracked: 0 },
  };
  for (const data of documents) {
    summary.emails += 1;
    if (data.status === 'sent') summary.sent += 1;
    else if (data.status === 'failed') summary.failed += 1;
    else if (data.status === 'cancelled') summary.cancelled += 1;
    else summary.waiting += 1;

    const deliveries = Array.isArray(data.deliveries) ? data.deliveries : [];
    for (const delivery of deliveries) {
      const via = (delivery as { via?: unknown } | null)?.via;
      if (via === 'mailjet' || via === 'relay') summary.recipients[via] += 1;
    }
    if (data.status === 'sent' && !deliveries.length && Array.isArray(data.to)) {
      summary.recipients.untracked += data.to.length;
    }
  }
  return summary;
}
