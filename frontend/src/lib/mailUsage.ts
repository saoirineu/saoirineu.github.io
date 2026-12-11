import { httpsCallable } from 'firebase/functions';

import { functions } from './firebase';

/** Where Mailjet's messages of the last 30 days stand now; each message counts once. */
export type MailjetStatusCounts = {
  delivered: number;
  /** The receiving server asked Mailjet to try again later. */
  deferred: number;
  softBounced: number;
  hardBounced: number;
  blocked: number;
  spam: number;
  unsubscribed: number;
};

/** Mailjet's own message counts against the plan's allowance. */
export type MailjetUsage = {
  /** Messages Mailjet took today (UTC day). */
  today: number;
  /** Messages in the last 30 days, shown against the monthly allowance. */
  last30Days: number;
  dailyLimit: number;
  monthlyLimit: number;
  last30DaysByStatus: MailjetStatusCounts;
  /** ISO time the function read Mailjet's statistics. */
  fetchedAt: string;
};

/**
 * Reads Mailjet's statistics through a Cloud Function, which holds the API keys.
 * Only user administrators may call it, as for the unconfirmed-signups list.
 */
export async function fetchMailjetUsage(): Promise<MailjetUsage> {
  const callable = httpsCallable<Record<string, never>, MailjetUsage>(functions, 'mailjetUsageCallable');
  const result = await callable({});
  return result.data;
}

/** What the portal's mail queue did with the emails of the last 30 days. */
export type MailQueueSummary = {
  emails: number;
  sent: number;
  waiting: number;
  failed: number;
  cancelled: number;
  recipients: { mailjet: number; relay: number; untracked: number };
};

export type MailEventType = 'bounce' | 'blocked' | 'spam' | 'unsub';

/** One of Mailjet's delivery problem reports (bounce, block, spam complaint, unsubscribe). */
export type MailEvent = {
  id: string;
  event: MailEventType | null;
  email: string | null;
  /** ISO time Mailjet recorded it. */
  at: string | null;
  /** The mail queue kind of the email it is about, when Mailjet's report could be linked. */
  kind: string | null;
  error: string | null;
  errorRelatedTo: string | null;
  hardBounce: boolean | null;
  source: string | null;
  /** 'relay' when the portal sent a blocked email again through the santodaime.it server. */
  resent: 'relay' | 'failed' | null;
};

export type MailDeliveryLog = {
  queue: MailQueueSummary;
  /** The 30 most recent reports, newest first. */
  events: MailEvent[];
  fetchedAt: string;
};

/** The details behind the email panel, read by a Cloud Function (both collections are closed to clients). */
export async function fetchMailDeliveryLog(): Promise<MailDeliveryLog> {
  const callable = httpsCallable<Record<string, never>, MailDeliveryLog>(functions, 'mailDeliveryLogCallable');
  const result = await callable({});
  return result.data;
}
