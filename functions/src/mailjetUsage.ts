// How much of the Mailjet allowance the portal has used, for the /admin/users panel.

/**
 * The free plan's allowance, as the Mailjet dashboard showed it on 2026-12-11.
 * Mailjet's API does not report the plan, so change these when the plan changes.
 */
export const MAILJET_DAILY_LIMIT = 200;
export const MAILJET_MONTHLY_LIMIT = 6000;

/**
 * Days in the window shown against the monthly allowance. Mailjet counts its month
 * from a reset date that the API does not expose. Its months are 30 days or
 * shorter, so the last 30 days never count less than Mailjet's own month does.
 */
export const USAGE_WINDOW_DAYS = 30;

const DAY_MS = 24 * 60 * 60 * 1000;

const utcDay = (time: number) => new Date(time).toISOString().slice(0, 10);

/** Statcounters query for one row per UTC day, from the window's first day to now. */
export function mailjetUsageQuery(now: number): string {
  const from = `${utcDay(now - (USAGE_WINDOW_DAYS - 1) * DAY_MS)}T00:00:00Z`;
  const params = new URLSearchParams({
    CounterSource: 'APIKey',
    CounterTiming: 'Message',
    CounterResolution: 'Day',
    FromTS: from,
  });
  return `https://api.mailjet.com/v3/REST/statcounters?${params.toString()}`;
}

/** Mailjet's per-status counters, in the order the panel shows them. */
export const MAILJET_STATUS_FIELDS = {
  delivered: 'MessageSentCount',
  deferred: 'MessageDeferredCount',
  softBounced: 'MessageSoftBouncedCount',
  hardBounced: 'MessageHardBouncedCount',
  blocked: 'MessageBlockedCount',
  spam: 'MessageSpamCount',
  unsubscribed: 'MessageUnsubscribedCount',
} as const;

export type MailjetStatusCounts = Record<keyof typeof MAILJET_STATUS_FIELDS, number>;

export type MailjetUsage = {
  today: number;
  last30Days: number;
  dailyLimit: number;
  monthlyLimit: number;
  /** Where the last 30 days' messages stand now; each message counts in one status. */
  last30DaysByStatus: MailjetStatusCounts;
};

const emptyStatusCounts = (): MailjetStatusCounts => ({
  delivered: 0, deferred: 0, softBounced: 0, hardBounced: 0, blocked: 0, spam: 0, unsubscribed: 0,
});

const count = (value: unknown) => (typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : 0);

/**
 * Adds up the daily rows. Each row's Total counts every message Mailjet took
 * that day, whatever happened to it next, which is what the allowance counts.
 * Rows outside the window, and malformed rows, are ignored.
 */
export function summarizeMailjetUsage(body: unknown, now: number): MailjetUsage {
  const data = (body as { Data?: unknown } | null)?.Data;
  if (!Array.isArray(data)) throw new Error('Mailjet statistics have no Data list');

  const today = utcDay(now);
  const firstDay = utcDay(now - (USAGE_WINDOW_DAYS - 1) * DAY_MS);
  let todayCount = 0;
  let windowCount = 0;
  const byStatus = emptyStatusCounts();
  for (const row of data) {
    const record = row as ({ Timeslice?: unknown; Total?: unknown } & Record<string, unknown>) | null;
    if (typeof record?.Timeslice !== 'string' || typeof record.Total !== 'number') continue;
    if (!Number.isFinite(record.Total) || record.Total < 0) continue;
    const day = record.Timeslice.slice(0, 10);
    if (day < firstDay || day > today) continue;
    windowCount += record.Total;
    if (day === today) todayCount += record.Total;
    for (const [status, field] of Object.entries(MAILJET_STATUS_FIELDS) as [keyof MailjetStatusCounts, string][]) {
      byStatus[status] += count(record[field]);
    }
  }
  return {
    today: todayCount,
    last30Days: windowCount,
    dailyLimit: MAILJET_DAILY_LIMIT,
    monthlyLimit: MAILJET_MONTHLY_LIMIT,
    last30DaysByStatus: byStatus,
  };
}
