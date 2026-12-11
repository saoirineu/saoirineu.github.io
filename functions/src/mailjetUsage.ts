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

export type MailjetUsage = {
  today: number;
  last30Days: number;
  dailyLimit: number;
  monthlyLimit: number;
};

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
  for (const row of data) {
    const record = row as { Timeslice?: unknown; Total?: unknown } | null;
    if (typeof record?.Timeslice !== 'string' || typeof record.Total !== 'number') continue;
    if (!Number.isFinite(record.Total) || record.Total < 0) continue;
    const day = record.Timeslice.slice(0, 10);
    if (day < firstDay || day > today) continue;
    windowCount += record.Total;
    if (day === today) todayCount += record.Total;
  }
  return {
    today: todayCount,
    last30Days: windowCount,
    dailyLimit: MAILJET_DAILY_LIMIT,
    monthlyLimit: MAILJET_MONTHLY_LIMIT,
  };
}
