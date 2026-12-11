import type { MailEvent, MailjetStatusCounts } from '../../lib/mailUsage';
import type { SiteLocale } from '../../lib/siteLocale';

export type UsageLevel = 'ok' | 'high' | 'full';

/** Share of the allowance to flag before it runs out. */
export const HIGH_USAGE_SHARE = 0.8;

export type UsageMeter = {
  level: UsageLevel;
  /** Width of the bar, 0–100. */
  percent: number;
};

export function usageMeter(used: number, limit: number): UsageMeter {
  if (!(limit > 0)) return { level: 'full', percent: 100 };
  const share = Math.max(0, used) / limit;
  return {
    level: share >= 1 ? 'full' : share >= HIGH_USAGE_SHARE ? 'high' : 'ok',
    percent: Math.min(100, Math.round(share * 1000) / 10)
  };
}

/** Whole numbers with the site language's thousands separator: 6,000 in en, 6.000 elsewhere. */
export function formatCount(value: number, locale: SiteLocale): string {
  const separator = locale === 'en' ? ',' : '.';
  const sign = value < 0 ? '-' : '';
  return sign + String(Math.trunc(Math.abs(value))).replace(/\B(?=(\d{3})+(?!\d))/g, separator);
}

/** Messages that did not reach their recipient, or were reported, in Mailjet's 30-day counts. */
export function deliveryProblemCount(counts: MailjetStatusCounts): number {
  return counts.softBounced + counts.hardBounced + counts.blocked + counts.spam + counts.unsubscribed;
}

export type MailEventLabel = 'hardBounce' | 'softBounce' | 'blocked' | 'spam' | 'unsub';

/** Which label a report gets: a bounce is hard unless Mailjet says otherwise. */
export function mailEventLabel(event: Pick<MailEvent, 'event' | 'hardBounce'>): MailEventLabel | null {
  switch (event.event) {
    case 'bounce':
      return event.hardBounce === false ? 'softBounce' : 'hardBounce';
    case 'blocked':
    case 'spam':
    case 'unsub':
      return event.event;
    default:
      return null;
  }
}

/** Mailjet's own wording of why, e.g. "recipient / user unknown". */
export function mailEventReason(event: Pick<MailEvent, 'errorRelatedTo' | 'error' | 'source'>): string | null {
  const parts = [event.errorRelatedTo, event.error, event.source].filter((part): part is string => Boolean(part));
  return parts.length ? parts.join(' / ') : null;
}
