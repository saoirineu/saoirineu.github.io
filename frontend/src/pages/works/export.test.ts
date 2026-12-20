import { Timestamp } from 'firebase/firestore';
import { describe, expect, it } from 'vitest';

import type { Work } from '../../lib/works';
import { worksCopyByLocale } from './copy';
import { workExportRows } from './export';

const copy = worksCopyByLocale.it;
const rates = {
  category: 'approaching' as const, sharePercent: 50, fardatoRate: 20, visitorRate: 25,
  freePlaces: { threshold: 10, atMost: 1, above: 2 }
};

function makeWork(overrides: Partial<Work> = {}): Work {
  return {
    id: 'w1',
    churchId: 'church-1',
    churchName: 'Stella Azzurra',
    date: '2026-12-13',
    workTypeId: 'concentracao',
    workTypeLabel: 'Concentrazione',
    officialCalendar: false,
    venueText: 'Sede',
    hymnalText: 'O Cruzeiro',
    attendees: { total: 20, initiated: 12 },
    sacraments: [{ stockId: 'stock-1', itemId: 'item-1', itemLabel: '2° grau', quantity: 0.5, unit: 'L' }],
    externalSacrament: false,
    contributions: { collected: 300 },
    icefluQuota: rates,
    reviewStatus: 'pre-approved',
    ...overrides
  };
}

describe('works export', () => {
  it('heads the columns in the page\'s language', () => {
    const [header] = workExportRows([], copy, 'it');
    expect(header.slice(0, 3)).toEqual([copy.date, copy.church, copy.workType]);
    expect(header).toContain(copy.freePlaces);
    expect(header[header.length - 1]).toBe(copy.finalized);
  });

  it('writes amounts and counts as numbers, and the date as a date', () => {
    const [, row] = workExportRows([makeWork({
      reviewStatus: 'reviewed',
      finalizedAt: Timestamp.fromDate(new Date(2026, 11, 17, 10, 30))
    })], copy, 'it');
    expect(row).toEqual([
      { date: '2026-12-13' },
      'Stella Azzurra',
      'Concentrazione',
      copy.offCalendar,
      'Sede',
      'O Cruzeiro',
      20,
      12,
      8,
      // Two free places: (12 − 2) × €20 + 8 × €25 = €400, above half of €300.
      2,
      '0,50 L · 2° grau',
      { money: 300 },
      { money: 150 },
      { money: 400 },
      { money: 400 },
      copy.reviewed,
      { date: '2026-12-17' }
    ]);
  });

  it('leaves contributions and quota empty for Daime from another source', () => {
    const [, row] = workExportRows([makeWork({ externalSacrament: true, sacraments: [], contributions: { collected: 0 } })], copy, 'it');
    expect(row[9]).toBeNull();
    expect(row[10]).toBe(copy.externalSacrament);
    expect(row.slice(11, 15)).toEqual([null, null, null, null]);
    expect(row[16]).toBeNull();
  });

  it('writes the dates in a batch label as the page shows them', () => {
    const work = makeWork({
      sacraments: [{ stockId: 'stock-1', itemId: 'item-1', itemLabel: 'Scorta · 1° grau · 2026-06-01', quantity: 2, unit: 'L' }]
    });
    expect(workExportRows([work], copy, 'it')[1][10]).toBe('2,00 L · Scorta · 1° grau · 01/giu/2026');
    expect(workExportRows([work], worksCopyByLocale.en, 'en')[1][10]).toBe('2.00 L · Scorta · 1° grau · Jun/01/2026');
  });
});
