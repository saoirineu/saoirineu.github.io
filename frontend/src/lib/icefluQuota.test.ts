import { describe, expect, it } from 'vitest';

import {
  DEFAULT_QUOTA_CATALOG,
  churchCategory,
  normalizeQuotaCatalog,
  normalizeWorkQuota,
  workQuotaForCategory,
  workQuotaPayload
} from './icefluQuota';

describe('churchCategory', () => {
  it('uses the category saved on the church', () => {
    expect(churchCategory({ category: 'approaching', lineage: 'ICEFLU' })).toBe('approaching');
    expect(churchCategory({ category: 'other' })).toBe('other');
  });

  it('reads a church saved before categories from its line', () => {
    expect(churchCategory({})).toBe('iceflu');
    expect(churchCategory({ lineage: ' iceflu ' })).toBe('iceflu');
    expect(churchCategory({ lineage: 'Barquinha' })).toBe('other');
    expect(churchCategory({ category: 'unknown', lineage: 'UdV' })).toBe('other');
    expect(churchCategory(undefined)).toBe('iceflu');
  });
});

describe('normalizeQuotaCatalog', () => {
  it('starts from the December 2026 amounts', () => {
    expect(normalizeQuotaCatalog(undefined)).toEqual(DEFAULT_QUOTA_CATALOG);
    expect(DEFAULT_QUOTA_CATALOG).toEqual({
      sharePercent: 50,
      iceflu: { memberOfficialRate: 0, memberOtherRate: 20, visitorRate: 25 },
      approaching: { fardatoRate: 20, visitorRate: 25 },
      transport: { litreRate: 100, gelKgRate: 200 }
    });
  });

  it('keeps the percentage of a catalog saved before categories, not its flat rates', () => {
    expect(normalizeQuotaCatalog({ sharePercent: 40, memberRate: 22, visitorRate: 30 }))
      .toEqual({ ...DEFAULT_QUOTA_CATALOG, sharePercent: 40 });
  });

  it('reads the amounts an admin saved, filling any that are missing', () => {
    expect(normalizeQuotaCatalog({ sharePercent: 45, iceflu: { memberOfficialRate: 5 }, transport: { gelKgRate: 180 } })).toEqual({
      sharePercent: 45,
      iceflu: { memberOfficialRate: 5, memberOtherRate: 20, visitorRate: 25 },
      approaching: { fardatoRate: 20, visitorRate: 25 },
      transport: { litreRate: 100, gelKgRate: 180 }
    });
  });
});

describe('workQuotaForCategory', () => {
  it('gives a new work the rates of its church\'s category', () => {
    expect(workQuotaForCategory(DEFAULT_QUOTA_CATALOG, 'iceflu'))
      .toEqual({ category: 'iceflu', sharePercent: 50, memberOfficialRate: 0, memberOtherRate: 20, visitorRate: 25 });
    expect(workQuotaForCategory(DEFAULT_QUOTA_CATALOG, 'approaching'))
      .toEqual({ category: 'approaching', sharePercent: 50, fardatoRate: 20, visitorRate: 25 });
    expect(workQuotaForCategory(DEFAULT_QUOTA_CATALOG, 'other')).toEqual({ category: 'other' });
  });
});

describe('normalizeWorkQuota', () => {
  it('reads the rates of a record saved with a category', () => {
    const iceflu = { category: 'iceflu', sharePercent: 50, memberOfficialRate: 0, memberOtherRate: 20, visitorRate: 25 };
    expect(normalizeWorkQuota(iceflu)).toEqual(iceflu);
    expect(normalizeWorkQuota({ category: 'other' })).toEqual({ category: 'other' });
  });

  it('reads a record from before categories as legacy', () => {
    expect(normalizeWorkQuota({ sharePercent: 40, memberRate: 22, visitorRate: 30 }))
      .toEqual({ category: 'legacy', sharePercent: 40, memberRate: 22, visitorRate: 30 });
  });

  it('reads a record from before December 2026 with its single minimum as the visitor rate', () => {
    expect(normalizeWorkQuota({ sharePercent: 50, minimumPerPerson: 30 }))
      .toEqual({ category: 'legacy', sharePercent: 50, memberRate: 20, visitorRate: 30 });
  });
});

describe('workQuotaPayload', () => {
  it('stores legacy rates without a category, and the others as they are', () => {
    expect(workQuotaPayload({ category: 'legacy', sharePercent: 50, memberRate: 20, visitorRate: 30 }))
      .toEqual({ sharePercent: 50, memberRate: 20, visitorRate: 30 });
    expect(workQuotaPayload({ category: 'approaching', sharePercent: 50, fardatoRate: 20, visitorRate: 25 }))
      .toEqual({ category: 'approaching', sharePercent: 50, fardatoRate: 20, visitorRate: 25 });
  });
});
