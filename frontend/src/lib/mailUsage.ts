import { httpsCallable } from 'firebase/functions';

import { functions } from './firebase';

/** Mailjet's own message counts against the plan's allowance. */
export type MailjetUsage = {
  /** Messages Mailjet took today (UTC day). */
  today: number;
  /** Messages in the last 30 days, shown against the monthly allowance. */
  last30Days: number;
  dailyLimit: number;
  monthlyLimit: number;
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
