import { describe, expect, it } from 'vitest';

import { DEFAULT_QUOTA_CATALOG, workQuotaForCategory, type WorkQuotaRates } from '../../lib/icefluQuota';
import type { SacramentItem, SacramentStock } from '../../lib/sacrament';
import type { Work } from '../../lib/works';
import {
  addSacramentRow,
  availableForWork,
  buildWorkInput,
  canAddSacramentRow,
  chooseFirstSacrament,
  computeWorkQuota,
  EXTERNAL_SACRAMENT_OPTION,
  filterWorks,
  formWorkQuota,
  freePlacesFor,
  initialWorkForm,
  isOfficialCalendar,
  parseCount,
  parseDecimal,
  parseQuotaCatalog,
  profileName,
  quotaCatalogToForm,
  removeSacramentRow,
  sacramentItemLabel,
  sacramentRowOptions,
  sortManagersByChurch,
  stocksForChurch,
  summarizeWorks,
  validateWorkForm,
  whiteAttendees,
  workQuota,
  workToForm,
  workTypeDisplay,
  workYears,
  type SacramentOption,
  type WorkFormState
} from './form';

const stock: SacramentStock = { id: 'stock-1', name: 'Stella Azzurra', churchIds: ['church-1'], scope: 'local' };
const item: SacramentItem = {
  id: 'item-1',
  stockId: 'stock-1',
  degree: '2',
  concentration: '3x1',
  form: 'liquid',
  originChurchName: 'Céu do Mapiá',
  feitioDate: '2025-03-10'
};
const gel: SacramentItem = { id: 'item-gel', stockId: 'stock-1', degree: '1', form: 'gel' };
const options: SacramentOption[] = [
  { item, stock, balance: 4 },
  { item: gel, stock, balance: 1 }
];
const workTypes = [
  { id: 'concentracao', label: 'Concentração (15 e 30)', category: 'official' as const, active: true },
  { id: 'cura', label: 'Trabalho de Cura', category: 'other' as const, active: true }
];
// An ICEFLU church under the December 2026 amounts: 50%, members €0 / €20, visitors €25.
const rates: Extract<WorkQuotaRates, { category: 'iceflu' }> = {
  category: 'iceflu', sharePercent: 50, memberOfficialRate: 0, memberOtherRate: 20, visitorRate: 25
};
const approaching: Extract<WorkQuotaRates, { category: 'approaching' }> = {
  category: 'approaching', sharePercent: 50, fardatoRate: 20, visitorRate: 25
};
const legacy: WorkQuotaRates = { category: 'legacy', sharePercent: 50, memberRate: 20, visitorRate: 25 };

function makeForm(overrides: Partial<WorkFormState> = {}): WorkFormState {
  return {
    ...initialWorkForm('church-1'),
    date: '2026-09-15',
    workTypeId: 'concentracao',
    totalAttendees: '20',
    initiatedAttendees: '12',
    sacraments: [{ itemId: 'item-1', quantity: '0,75' }],
    contributionsCollected: '400',
    ...overrides
  };
}

function makeWork(overrides: Partial<Work> = {}): Work {
  return {
    id: 'w1',
    churchId: 'church-1',
    churchName: 'Stella Azzurra',
    date: '2026-09-15',
    workTypeId: 'concentracao',
    workTypeLabel: 'Concentração (15 e 30)',
    officialCalendar: true,
    attendees: { total: 20, initiated: 12 },
    sacraments: [{ stockId: 'stock-1', itemId: 'item-1', quantity: 0.75, unit: 'L' }],
    externalSacrament: false,
    contributions: { collected: 400 },
    icefluQuota: rates,
    reviewStatus: 'pre-approved',
    ...overrides
  };
}

describe('works form parsing', () => {
  it('accepts whole head counts only', () => {
    expect(parseCount('12')).toBe(12);
    expect(parseCount(' 0 ')).toBe(0);
    expect(parseCount('')).toBeNull();
    expect(parseCount('1.5')).toBeNull();
    expect(parseCount('-3')).toBeNull();
  });

  it('accepts decimal amounts with a dot or an Italian comma', () => {
    expect(parseDecimal('12,50')).toBe(12.5);
    expect(parseDecimal('12.5')).toBe(12.5);
    expect(parseDecimal('0')).toBe(0);
    expect(parseDecimal('1.234,50')).toBeNull();
    expect(parseDecimal('abc')).toBeNull();
    expect(parseDecimal('')).toBeNull();
  });

  it('derives visitors as total minus ICEFLU members', () => {
    expect(whiteAttendees({ totalAttendees: '20', initiatedAttendees: '12' })).toBe(8);
    expect(whiteAttendees({ totalAttendees: '20', initiatedAttendees: '20' })).toBe(0);
    expect(whiteAttendees({ totalAttendees: '5', initiatedAttendees: '6' })).toBeNull();
    expect(whiteAttendees({ totalAttendees: '', initiatedAttendees: '6' })).toBeNull();
  });
});

describe('works form validation', () => {
  const today = '2026-09-16';

  it('accepts a complete record, leaving place and hymnal optional', () => {
    expect(validateWorkForm(makeForm(), { today })).toEqual([]);
  });

  it('requires every field the spec does not mark optional', () => {
    expect(validateWorkForm(initialWorkForm(), { today })).toEqual([
      'church',
      'date',
      'workType',
      'totalAttendees',
      'initiatedAttendees',
      'sacramentItem',
      'sacramentQuantity',
      'contributionsCollected'
    ]);
  });

  it('records only works already held', () => {
    expect(validateWorkForm(makeForm({ date: '2026-09-17' }), { today })).toEqual(['dateInFuture']);
    expect(validateWorkForm(makeForm({ date: today }), { today })).toEqual([]);
  });

  it('asks for a description when the work type is "other"', () => {
    expect(validateWorkForm(makeForm({ workTypeId: 'other' }), { today })).toEqual(['workTypeOther']);
    expect(validateWorkForm(makeForm({ workTypeId: 'other', workTypeOther: 'Hinário' }), { today })).toEqual([]);
  });

  it('rejects more ICEFLU members than participants, and a zero Daime quantity', () => {
    expect(validateWorkForm(makeForm({ initiatedAttendees: '21' }), { today })).toEqual(['initiatedAboveTotal']);
    expect(validateWorkForm(makeForm({ sacraments: [{ itemId: 'item-1', quantity: '0' }] }), { today })).toEqual(['sacramentQuantity']);
  });

  it('checks every Sacrament row: each needs its batch and a quantity', () => {
    const second = { itemId: 'item-gel', quantity: '0,2' };
    expect(validateWorkForm(makeForm({ sacraments: [{ itemId: 'item-1', quantity: '0,75' }, second] }), { today })).toEqual([]);
    expect(validateWorkForm(makeForm({ sacraments: [{ itemId: 'item-1', quantity: '0,75' }, { itemId: '', quantity: '0,2' }] }), { today }))
      .toEqual(['sacramentItem']);
    expect(validateWorkForm(makeForm({ sacraments: [{ itemId: 'item-1', quantity: '0,75' }, { itemId: 'item-gel', quantity: '' }] }), { today }))
      .toEqual(['sacramentQuantity']);
  });
});

describe('works payload', () => {
  it('resolves the batch, unit, and labels from the options', () => {
    const input = buildWorkInput({
      form: makeForm({ venueText: '  Casa  ', hymnalText: ' O Cruzeiro ' }),
      churchName: 'Stella Azzurra',
      workTypes,
      otherLabel: 'Altro',
      sacramentOptions: options,
      rates
    });

    expect(input).toEqual({
      churchId: 'church-1',
      churchName: 'Stella Azzurra',
      date: '2026-09-15',
      workTypeId: 'concentracao',
      workTypeLabel: 'Concentração (15 e 30)',
      workTypeOther: undefined,
      officialCalendar: true,
      venueText: 'Casa',
      hymnalText: 'O Cruzeiro',
      attendees: { total: 20, initiated: 12 },
      sacraments: [{
        stockId: 'stock-1',
        itemId: 'item-1',
        itemLabel: 'Stella Azzurra · 2° grau · 3x1 · Céu do Mapiá · 2025-03-10',
        quantity: 0.75,
        unit: 'L'
      }],
      externalSacrament: false,
      contributions: { collected: 400 },
      icefluQuota: rates
    });
  });

  it('books gel in kg', () => {
    const input = buildWorkInput({
      form: makeForm({ sacraments: [{ itemId: 'item-gel', quantity: '0.2' }] }),
      churchName: 'Stella Azzurra',
      workTypes,
      otherLabel: 'Altro',
      sacramentOptions: options,
      rates
    });
    expect(input.sacraments).toEqual([expect.objectContaining({ itemId: 'item-gel', unit: 'kg', quantity: 0.2 })]);
  });

  it('books each Sacrament row from its own batch, in the order entered', () => {
    const input = buildWorkInput({
      form: makeForm({ sacraments: [{ itemId: 'item-gel', quantity: '0,2' }, { itemId: 'item-1', quantity: '1,5' }] }),
      churchName: 'Stella Azzurra',
      workTypes,
      otherLabel: 'Altro',
      sacramentOptions: options,
      rates
    });
    expect(input.sacraments).toEqual([
      expect.objectContaining({ stockId: 'stock-1', itemId: 'item-gel', unit: 'kg', quantity: 0.2 }),
      expect.objectContaining({ stockId: 'stock-1', itemId: 'item-1', unit: 'L', quantity: 1.5 })
    ]);
  });

  it('stores the free-text description for "other" works', () => {
    const input = buildWorkInput({
      form: makeForm({ workTypeId: 'other', workTypeOther: ' Hinário da Madrinha ' }),
      churchName: 'Stella Azzurra',
      workTypes,
      otherLabel: 'Altro',
      sacramentOptions: options,
      rates
    });
    expect(input).toMatchObject({
      workTypeId: 'other',
      workTypeLabel: 'Altro',
      workTypeOther: 'Hinário da Madrinha',
      officialCalendar: false
    });
    expect(workTypeDisplay(input)).toBe('Hinário da Madrinha');
  });

  it('places the work in or outside the official calendar by its type\'s group', () => {
    expect(isOfficialCalendar('concentracao', workTypes)).toBe(true);
    expect(isOfficialCalendar('cura', workTypes)).toBe(false);
    expect(isOfficialCalendar('other', workTypes)).toBe(false);
    // A type removed from the catalog keeps what the record was saved with.
    expect(isOfficialCalendar('retired', workTypes, { workTypeId: 'retired', officialCalendar: true })).toBe(true);
    expect(isOfficialCalendar('retired', workTypes)).toBe(false);
  });

  it('gives a new record the rates in force, while a saved one keeps its own', () => {
    const newer = workQuotaForCategory({ ...DEFAULT_QUOTA_CATALOG, sharePercent: 40 }, 'approaching');
    const fresh = buildWorkInput({ form: makeForm(), churchName: 'Stella Azzurra', workTypes, otherLabel: 'Altro', sacramentOptions: options, rates: newer });
    expect(fresh.icefluQuota).toEqual(newer);

    const existing = makeWork();
    const edited = buildWorkInput({
      form: workToForm(existing),
      churchName: 'Stella Azzurra',
      workTypes,
      otherLabel: 'Altro',
      sacramentOptions: options,
      rates: newer,
      existing
    });
    expect(edited.icefluQuota).toEqual(rates);
  });

  it('keeps the saved batch and label when they are no longer offered', () => {
    const existing = makeWork({
      workTypeId: 'retired-type',
      workTypeLabel: 'Tipo antigo',
      sacraments: [{ stockId: 'old-stock', itemId: 'old-item', itemLabel: 'Old batch', quantity: 1, unit: 'L' }]
    });
    const input = buildWorkInput({
      form: { ...workToForm(existing), sacraments: [{ itemId: 'old-item', quantity: '1,5' }] },
      churchName: 'Stella Azzurra',
      workTypes,
      otherLabel: 'Altro',
      sacramentOptions: options,
      rates,
      existing
    });
    expect(input.workTypeLabel).toBe('Tipo antigo');
    expect(input.officialCalendar).toBe(true);
    expect(input.sacraments).toEqual([{ stockId: 'old-stock', itemId: 'old-item', itemLabel: 'Old batch', quantity: 1.5, unit: 'L' }]);
  });

  it('round-trips a saved record through the form', () => {
    const work = makeWork({ venueText: 'Casa', hymnalText: 'O Cruzeiro' });
    expect(workToForm(work)).toEqual(makeForm({
      venueText: 'Casa',
      hymnalText: 'O Cruzeiro',
      sacraments: [{ itemId: 'item-1', quantity: '0.75' }]
    }));
  });

  it('opens a record with no Sacrament on one empty row', () => {
    expect(workToForm(makeWork({ sacraments: [] })).sacraments).toEqual([{ itemId: '', quantity: '' }]);
  });
});

describe('works Sacrament rows', () => {
  it('adds rows up to two', () => {
    const one = [{ itemId: 'item-1', quantity: '1' }];
    expect(canAddSacramentRow(one)).toBe(true);
    const two = addSacramentRow(one);
    expect(two).toEqual([{ itemId: 'item-1', quantity: '1' }, { itemId: '', quantity: '' }]);
    expect(canAddSacramentRow(two)).toBe(false);
    expect(addSacramentRow(two)).toEqual(two);
  });

  it('removes a row, but empties the last one instead of removing it', () => {
    const rows = [{ itemId: 'item-1', quantity: '1' }, { itemId: 'item-gel', quantity: '0,2' }];
    expect(removeSacramentRow(rows, 0)).toEqual([{ itemId: 'item-gel', quantity: '0,2' }]);
    expect(removeSacramentRow([rows[0]], 0)).toEqual([{ itemId: '', quantity: '' }]);
  });

  it('offers each row the batches the other rows have not taken', () => {
    const rows = [{ itemId: 'item-1', quantity: '1' }, { itemId: '', quantity: '' }];
    expect(sacramentRowOptions(options, rows, 0).map(option => option.item.id)).toEqual(['item-1', 'item-gel']);
    expect(sacramentRowOptions(options, rows, 1).map(option => option.item.id)).toEqual(['item-gel']);
    expect(sacramentRowOptions(options, [rows[0], { itemId: 'item-gel', quantity: '0,2' }], -1)).toEqual([]);
  });
});

describe('works ICEFLU quota', () => {
  // 20 participants, 12 ICEFLU members, 8 visitors.
  const base = { collected: 400, total: 20, initiated: 12, officialCalendar: true, rates };

  it('charges ICEFLU members nothing at official-calendar works, visitors €25', () => {
    expect(computeWorkQuota({ ...base, collected: 0 })).toEqual({
      share: 0, initiated: 12, initiatedRate: 0, visitors: 8, visitorRate: 25, everyoneAsVisitors: false, freePlaces: null, minimum: 200, owed: 200
    });
  });

  it('charges ICEFLU members €20 at any other work, visitors still €25', () => {
    // 12 × €20 + 8 × €25 = €440, above the €200 share.
    expect(computeWorkQuota({ ...base, officialCalendar: false })).toEqual({
      share: 200, initiated: 12, initiatedRate: 20, visitors: 8, visitorRate: 25, everyoneAsVisitors: false, freePlaces: null, minimum: 440, owed: 440
    });
  });

  it('charges a church joining ICEFLU €20 per fardado and €25 per visitor, in or out of the calendar', () => {
    for (const officialCalendar of [true, false]) {
      expect(computeWorkQuota({ ...base, officialCalendar, rates: approaching })).toMatchObject({
        initiated: 12, initiatedRate: 20, visitors: 8, visitorRate: 25, minimum: 440, owed: 440
      });
    }
  });

  it('owes the share of everything collected when it is above the minimum', () => {
    expect(computeWorkQuota({ ...base, collected: 1000 })).toMatchObject({ share: 500, minimum: 200, owed: 500 });
  });

  it('owes nothing, and works out nothing, for a non-ICEFLU church', () => {
    expect(computeWorkQuota({ ...base, rates: { category: 'other' } })).toBeNull();
    expect(workQuota(makeWork({ icefluQuota: { category: 'other' } }))).toBeNull();
    expect(summarizeWorks([makeWork({ icefluQuota: { category: 'other' } })]).quota).toBe(0);
  });

  it('works out a record from before categories by the rules it was saved under', () => {
    // Official calendar: 12 × €20 + 8 × €25; outside it, all 20 as visitors.
    expect(computeWorkQuota({ ...base, rates: legacy })).toMatchObject({ initiated: 12, visitors: 8, minimum: 440, owed: 440 });
    expect(computeWorkQuota({ ...base, officialCalendar: false, rates: legacy }))
      .toMatchObject({ initiated: 0, visitors: 20, everyoneAsVisitors: true, minimum: 500, owed: 500 });
  });

  it('owes nothing for a work with no participants and no contributions', () => {
    expect(computeWorkQuota({ ...base, collected: 0, total: 0, initiated: 0 })).toMatchObject({ share: 0, minimum: 0, owed: 0 });
  });

  it('rounds the share to the cent', () => {
    const quota = computeWorkQuota({ ...base, collected: 255.5, rates: { ...approaching, sharePercent: 12.5, fardatoRate: 0, visitorRate: 0 } });
    expect(quota).toMatchObject({ share: 31.94, owed: 31.94 });
  });

  it('reads a saved record with the rates it keeps', () => {
    expect(workQuota(makeWork())).toMatchObject({ share: 200, minimum: 200, owed: 200 });
    expect(workQuota(makeWork({ icefluQuota: { ...rates, sharePercent: 100 } }))).toMatchObject({ share: 400, owed: 400 });
  });

  it('previews the complete quota when the form figures are valid', () => {
    expect(formWorkQuota(makeForm(), false, rates)).toEqual({
      share: 200, initiated: 12, initiatedRate: 20, visitors: 8, visitorRate: 25, everyoneAsVisitors: false, freePlaces: null, minimum: 440, owed: 440
    });
  });

  it('shows the share before participant counts are entered', () => {
    const form = { ...initialWorkForm(), contributionsCollected: '1000' };
    expect(formWorkQuota(form, true, rates)).toMatchObject({ share: 500, initiated: null, visitors: null, minimum: null, owed: null });
  });

  it('waits for the work type before working out an ICEFLU church\'s minimum, not a joining church\'s', () => {
    expect(formWorkQuota(makeForm(), null, rates))
      .toMatchObject({ share: 200, initiatedRate: null, initiated: null, minimum: null, owed: null });
    expect(formWorkQuota(makeForm(), null, approaching))
      .toMatchObject({ share: 200, initiatedRate: 20, initiated: 12, minimum: 440, owed: 440 });
  });

  it.each([
    { contributionsCollected: '' },
    { contributionsCollected: 'invalid' },
    { contributionsCollected: '-1' }
  ])('keeps the minimum visible while the contributions are incomplete or invalid: %j', overrides => {
    expect(formWorkQuota(makeForm(overrides), false, rates)).toMatchObject({ share: null, minimum: 440, owed: null });
  });

  it('needs a valid pair of counts in both cases', () => {
    for (const official of [true, false]) {
      for (const overrides of [{ totalAttendees: '' }, { initiatedAttendees: 'invalid' }, { initiatedAttendees: '21' }]) {
        expect(formWorkQuota(makeForm(overrides), official, rates))
          .toMatchObject({ share: 200, initiated: null, visitors: null, minimum: null, owed: null });
      }
    }
  });

  it('accepts zero participants', () => {
    expect(formWorkQuota(makeForm({ totalAttendees: '0', initiatedAttendees: '0' }), false, rates))
      .toMatchObject({ share: 200, initiated: 0, visitors: 0, minimum: 0, owed: 200 });
  });

  it('previews nothing for a non-ICEFLU church', () => {
    expect(formWorkQuota(makeForm(), true, { category: 'other' })).toBeNull();
  });

  it('accepts admin amounts with a percentage up to 100 and every rate filled', () => {
    const form = quotaCatalogToForm(DEFAULT_QUOTA_CATALOG);
    expect(parseQuotaCatalog(form)).toEqual(DEFAULT_QUOTA_CATALOG);
    expect(parseQuotaCatalog({ ...form, sharePercent: '12,5', transportGelKgRate: '180,50' }))
      .toEqual({ ...DEFAULT_QUOTA_CATALOG, sharePercent: 12.5, transport: { litreRate: 100, gelKgRate: 180.5 } });
    expect(parseQuotaCatalog({ ...form, sharePercent: '101' })).toBeNull();
    expect(parseQuotaCatalog({ ...form, sharePercent: '' })).toBeNull();
    expect(parseQuotaCatalog({ ...form, icefluMemberOtherRate: 'venti' })).toBeNull();
    expect(parseQuotaCatalog({ ...form, approachingVisitorRate: '' })).toBeNull();
  });
});

describe('works Daime options', () => {
  it('offers only the stocks linked to the church, including shared ones', () => {
    const stocks: SacramentStock[] = [
      stock,
      { id: 'stock-2', name: 'Barcelona', churchIds: ['church-2'], scope: 'local' },
      { id: 'stock-3', name: 'Italia', scope: 'local' },
      { id: 'stock-4', name: 'Deposito nazionale', churchIds: ['church-2', 'church-1'], scope: 'local' }
    ];
    expect(stocksForChurch(stocks, 'church-1').map(entry => entry.id)).toEqual(['stock-1', 'stock-4']);
    expect(stocksForChurch(stocks, 'church-2').map(entry => entry.id)).toEqual(['stock-2', 'stock-4']);
    expect(stocksForChurch(stocks, '')).toEqual([]);
  });

  it('adds the record\'s own exit back when editing it', () => {
    expect(availableForWork(options[0])).toBe(4);
    expect(availableForWork(options[0], makeWork())).toBe(4.75);
    expect(availableForWork(options[1], makeWork())).toBe(1);
    const both = makeWork({ sacraments: [
      { stockId: 'stock-1', itemId: 'item-1', quantity: 0.75, unit: 'L' },
      { stockId: 'stock-1', itemId: 'item-gel', quantity: 0.2, unit: 'kg' }
    ] });
    expect(availableForWork(options[0], both)).toBe(4.75);
    expect(availableForWork(options[1], both)).toBe(1.2);
  });

  it('labels a batch without optional details by stock and id', () => {
    expect(sacramentItemLabel({ id: 'x', stockId: 's', degree: '', form: 'liquid' }, { name: 'Italia' })).toBe('Italia · x');
  });
});

describe('works list helpers', () => {
  const works = [
    makeWork({ id: 'a', date: '2026-09-15', attendees: { total: 20, initiated: 12 } }),
    makeWork({
      id: 'b',
      date: '2025-12-15',
      churchId: 'church-2',
      reviewStatus: 'reviewed',
      sacraments: [{ stockId: 's', itemId: 'g', quantity: 0.25, unit: 'kg' }],
      contributions: { collected: 100 }
    }),
    makeWork({ id: 'c', date: '2026-01-06', sacraments: [] })
  ];

  it('totals participants, Daime by unit, and money', () => {
    // Official-calendar works of an ICEFLU church: each owes its 8 visitors × €25 = €200,
    // which also covers the share of the €400 records (€200) and of the €100 one (€50).
    expect(summarizeWorks(works)).toEqual({
      count: 3,
      attendees: 60,
      initiated: 36,
      liters: 0.75,
      kg: 0.25,
      collected: 900,
      quota: 600
    });
  });

  it('filters by church, review status, and year', () => {
    expect(filterWorks(works, { churchId: 'church-2', status: '', year: '' }).map(work => work.id)).toEqual(['b']);
    expect(filterWorks(works, { churchId: '', status: 'pre-approved', year: '2026' }).map(work => work.id)).toEqual(['a', 'c']);
    expect(workYears(works)).toEqual(['2026', '2025']);
  });
});

describe('free places (requester\'s note, 2026-12-17)', () => {
  const freePlaces = { threshold: 10, atMost: 1, above: 2 };
  const withFree = { ...approaching, freePlaces };

  it('gives one free place up to ten participants and two from eleven', () => {
    expect([1, 10, 11, 40].map(total => freePlacesFor(withFree, total))).toEqual([1, 1, 2, 2]);
    expect(freePlacesFor(withFree, 0)).toBe(0);
  });

  it('gives none to works recorded before free places existed, nor to non-ICEFLU churches', () => {
    expect(freePlacesFor(approaching, 20)).toBeNull();
    expect(freePlacesFor(legacy, 20)).toBeNull();
    expect(freePlacesFor({ category: 'other' }, 20)).toBeNull();
    expect(computeWorkQuota({ collected: 0, total: 20, initiated: 12, officialCalendar: false, rates: approaching }))
      .toMatchObject({ freePlaces: null, minimum: 440 });
  });

  it('takes them off the fardados only', () => {
    // 20 participants: two free places, so (12 − 2) × €20 + 8 × €25 = €400.
    expect(computeWorkQuota({ collected: 0, total: 20, initiated: 12, officialCalendar: false, rates: withFree }))
      .toMatchObject({ initiated: 12, visitors: 8, freePlaces: { entitled: 2, applied: 2 }, minimum: 400, owed: 400 });
    // 8 participants: one free place, (5 − 1) × €20 + 3 × €25 = €155.
    expect(computeWorkQuota({ collected: 0, total: 8, initiated: 5, officialCalendar: false, rates: withFree }))
      .toMatchObject({ freePlaces: { entitled: 1, applied: 1 }, minimum: 155 });
  });

  it('never takes off more than the fardados present, and never a visitor', () => {
    // 15 participants, 1 fardado: one of the two free places is used; the 14 visitors all pay.
    expect(computeWorkQuota({ collected: 0, total: 15, initiated: 1, officialCalendar: false, rates: withFree }))
      .toMatchObject({ freePlaces: { entitled: 2, applied: 1 }, minimum: 350 });
    expect(computeWorkQuota({ collected: 0, total: 6, initiated: 0, officialCalendar: false, rates: withFree }))
      .toMatchObject({ freePlaces: { entitled: 1, applied: 0 }, minimum: 150 });
  });

  it('applies to ICEFLU churches\' members the same way', () => {
    const iceflu = { ...rates, freePlaces };
    // Outside the calendar: (12 − 2) × €20 + 8 × €25; in it members pay nothing anyway.
    expect(computeWorkQuota({ collected: 0, total: 20, initiated: 12, officialCalendar: false, rates: iceflu })).toMatchObject({ minimum: 400 });
    expect(computeWorkQuota({ collected: 0, total: 20, initiated: 12, officialCalendar: true, rates: iceflu })).toMatchObject({ minimum: 200 });
  });

  it('shows in the form preview once the counts are valid', () => {
    expect(formWorkQuota(makeForm(), false, withFree)).toMatchObject({ freePlaces: { entitled: 2, applied: 2 }, minimum: 400 });
    expect(formWorkQuota(makeForm({ totalAttendees: '' }), false, withFree)).toMatchObject({ freePlaces: null, minimum: null });
  });

  it('comes with the rates of every new work', () => {
    const fresh = workQuotaForCategory(DEFAULT_QUOTA_CATALOG, 'approaching');
    expect(freePlacesFor(fresh, 11)).toBe(2);
  });
});

describe('Sacrament from another source (requester\'s note, 2026-12-17)', () => {
  it('is offered with the batches, and stands for the whole work', () => {
    const two = { sacraments: [{ itemId: 'item-1', quantity: '1' }, { itemId: 'item-gel', quantity: '0,2' }] };
    expect(chooseFirstSacrament(two, EXTERNAL_SACRAMENT_OPTION)).toEqual({ sacraments: [{ itemId: '', quantity: '' }], externalSacrament: true });
    expect(chooseFirstSacrament(two, 'item-3')).toEqual({
      sacraments: [{ itemId: 'item-3', quantity: '1' }, { itemId: 'item-gel', quantity: '0,2' }],
      externalSacrament: false
    });
  });

  it('needs neither a batch nor contributions', () => {
    const form = makeForm({ externalSacrament: true, sacraments: [{ itemId: '', quantity: '' }], contributionsCollected: '' });
    expect(validateWorkForm(form, { today: '2026-12-31' })).toEqual([]);
    // The rest of the work is still checked.
    expect(validateWorkForm({ ...form, totalAttendees: '' }, { today: '2026-12-31' })).toEqual(['totalAttendees']);
  });

  it('saves no batch and no contributions, and skips the quota', () => {
    const input = buildWorkInput({
      form: makeForm({ externalSacrament: true, contributionsCollected: '400' }),
      churchName: 'Stella Azzurra',
      workTypes,
      otherLabel: 'Altro',
      sacramentOptions: options,
      rates
    });
    expect(input).toMatchObject({ externalSacrament: true, sacraments: [], contributions: { collected: 0 } });
    const work = makeWork({ externalSacrament: true, sacraments: [], contributions: { collected: 0 } });
    expect(workQuota(work)).toBeNull();
    expect(summarizeWorks([work])).toMatchObject({ count: 1, quota: 0, collected: 0 });
  });

  it('is kept when the record is edited', () => {
    const form = workToForm(makeWork({ externalSacrament: true, sacraments: [], contributions: { collected: 0 } }));
    expect(form).toMatchObject({ externalSacrament: true, sacraments: [{ itemId: '', quantity: '' }], contributionsCollected: '' });
  });
});

describe('church managers\' names', () => {
  it('come from the profile: first name and surname, else the full name, else the account', () => {
    expect(profileName({ firstName: ' Maria ', surname: 'Rossi', fullName: 'M. R.', displayName: 'mr' })).toBe('Maria Rossi');
    expect(profileName({ fullName: 'Maria Rossi', displayName: 'mr' })).toBe('Maria Rossi');
    expect(profileName({ displayName: 'mr' })).toBe('mr');
    expect(profileName({})).toBe('');
  });

  it('are listed by church, alphabetically', () => {
    const names: Record<string, string> = { a: 'Stella Azzurra', b: 'Casa Regina della Pace', c: 'céu do Panda' };
    const sorted = sortManagersByChurch([
      { churchIds: ['a'], name: 'Walter' },
      { churchIds: ['c'], name: 'Ana' },
      { churchIds: ['b'], name: 'Zeno' },
      { churchIds: ['b'], name: 'Bruno' }
    ], id => names[id]);
    expect(sorted.map(manager => manager.name)).toEqual(['Bruno', 'Zeno', 'Ana', 'Walter']);
  });
});
