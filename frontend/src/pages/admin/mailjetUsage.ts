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
