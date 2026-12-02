import { describe, expect, it } from 'vitest';

import { DEFAULT_ICEFLU_QUOTA, normalizeIcefluQuota } from './icefluQuota';

describe('normalizeIcefluQuota', () => {
  it('reads the three rates', () => {
    expect(normalizeIcefluQuota({ sharePercent: 40, memberRate: 22, visitorRate: 30 }))
      .toEqual({ sharePercent: 40, memberRate: 22, visitorRate: 30 });
  });

  it('falls back to the defaults: 50%, €20 per member, €25 per visitor', () => {
    expect(normalizeIcefluQuota(undefined)).toEqual(DEFAULT_ICEFLU_QUOTA);
    expect(DEFAULT_ICEFLU_QUOTA).toEqual({ sharePercent: 50, memberRate: 20, visitorRate: 25 });
  });

  it('reads rates saved before December 2026: the single minimum was per visitor', () => {
    expect(normalizeIcefluQuota({ sharePercent: 50, minimumPerPerson: 30 }))
      .toEqual({ sharePercent: 50, memberRate: 20, visitorRate: 30 });
  });
});
