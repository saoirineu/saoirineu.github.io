import { describe, expect, it } from 'vitest';

import { validateEventInput } from '../../lib/events';
import { buildEventInput, initialEventForm, joinWorkDateTime, parseNumberList, prefillEventForm, roomsWithout, splitWorkDateTime } from './form';

describe('events form helpers', () => {
  it('edits a work start as a date and a time', () => {
    expect(splitWorkDateTime('2026-09-25T19:00')).toEqual({ date: '2026-09-25', time: '19:00' });
    expect(splitWorkDateTime('')).toEqual({ date: '', time: '' });
    expect(joinWorkDateTime('2026-09-25', '19:00')).toBe('2026-09-25T19:00');
    expect(joinWorkDateTime('2026-09-25', '')).toBe('2026-09-25T');
    expect(joinWorkDateTime('', '')).toBe('');
  });

  it('parses comma-separated number lists, ignoring junk', () => {
    expect(parseNumberList('0, 100, 180')).toEqual([0, 100, 180]);
    expect(parseNumberList('')).toEqual([]);
    expect(parseNumberList('a, 5, , 7')).toEqual([5, 7]);
  });

  it('builds a valid EventInput, deriving slug from the title and deposit from percent', () => {
    const input = buildEventInput({
      ...initialEventForm,
      titleEn: 'Gathering',
      slug: '',
      totalSlots: '80',
      cautionDepositPercent: '30',
      works: [{ id: 'w1', labelEn: 'Work', labelPt: '', labelEs: '', labelIt: '', dateTime: '2026-09-25T19:00', category: '' }],
      worksAnyone: '0, 100'
    });

    expect(input.slug).toBe('gathering');
    expect(input.cautionDepositRate).toBeCloseTo(0.3);
    expect(input.pricing.worksByCount.anyone).toEqual([0, 100]);
    expect(validateEventInput(input)).toBeNull();
  });

  it('reads a decimal comma in prices, as phones in Italian type it', () => {
    const input = buildEventInput({
      ...initialEventForm,
      titleEn: 'Gathering',
      totalSlots: '80',
      cautionDepositPercent: '27,5',
      lodgingNightRate: '35,50',
      mealsNightRate: '12.5',
      extraLinen: ' 7,5 ',
      works: [{ id: 'w1', labelEn: 'Work', labelPt: '', labelEs: '', labelIt: '', dateTime: '2026-09-25T19:00', category: '' }]
    });
    expect(input.cautionDepositRate).toBeCloseTo(0.275);
    expect(input.pricing.lodgingNightRate).toBe(35.5);
    expect(input.pricing.mealsNightRate).toBe(12.5);
    expect(input.pricing.extraLinen).toBe(7.5);
  });

  it('prefers the explicit slug field when provided', () => {
    const input = buildEventInput({ ...initialEventForm, titleEn: 'X', slug: 'My Event 2026', totalSlots: '10' });
    expect(input.slug).toBe('my-event-2026');
  });

  it('includes resources only when present and round-trips them', () => {
    expect(buildEventInput({ ...initialEventForm, titleEn: 'X', totalSlots: '10' }).resources).toBeUndefined();

    const withResources = buildEventInput({
      ...initialEventForm,
      titleEn: 'X',
      totalSlots: '10',
      resources: {
        programUrl: { pt: '', en: '/program-en.pdf', es: '', it: '' },
        directionsUrl: { pt: '', en: '', es: '', it: '' }
      }
    });
    expect(withResources.resources?.programUrl?.en).toBe('/program-en.pdf');
    expect(withResources.resources?.directionsUrl).toBeUndefined();

    const values = prefillEventForm({ id: 'x', ...withResources });
    expect(values.resources.programUrl.en).toBe('/program-en.pdf');
  });

  it('round-trips through prefill', () => {
    const input = buildEventInput({
      ...initialEventForm,
      titleEn: 'Round Trip',
      totalSlots: '50',
      works: [{ id: 'w1', labelEn: 'Work', labelPt: '', labelEs: '', labelIt: '', dateTime: '2026-09-25T19:00', category: '' }],
      worksAnyone: '0, 90'
    });
    const record = { id: input.slug, ...input };
    const values = prefillEventForm(record);
    expect(values.titleEn).toBe('Round Trip');
    expect(values.totalSlots).toBe('50');
    expect(values.cautionDepositPercent).toBe('30');
    expect(values.worksAnyone).toBe('0, 90');
    expect(validateEventInput(buildEventInput(values))).toBeNull();
  });

  it('builds room types with their price and inclusions, and prices old types at the general rate', () => {
    const input = buildEventInput({
      ...initialEventForm,
      titleEn: 'Slovenia',
      capacityMode: 'rooms',
      rooms: [
        { id: '', name: ' Doppia ', capacity: '10', pricePerPlace: '45,5', mealsIncluded: true, linenIncluded: false },
        { id: 'Dormitorio', name: 'Camerata', capacity: '20', pricePerPlace: '', mealsIncluded: false, linenIncluded: false }
      ],
      works: [{ id: 'w1', labelEn: 'Work', labelPt: '', labelEs: '', labelIt: '', dateTime: '2026-09-25T19:00', category: '' }]
    });
    expect(input.rooms).toEqual([
      { id: 'Doppia', name: 'Doppia', capacity: 10, pricePerPlace: 45.5, mealsIncluded: true, linenIncluded: false },
      { id: 'Dormitorio', name: 'Camerata', capacity: 20, pricePerPlace: undefined, mealsIncluded: false, linenIncluded: false }
    ]);
    // An empty price is refused, not taken as the hidden general rate.
    expect(validateEventInput(input)).toBe('pricing');
    expect(roomsWithout(initialEventForm.rooms, 'mealsIncluded')).toEqual([]);

    const legacy = prefillEventForm({
      ...input,
      id: 'old',
      rooms: [{ id: 'Cedro', name: 'Cedro', capacity: 6 }],
      pricing: { ...input.pricing, lodgingNightRate: 70 }
    });
    expect(legacy.rooms).toEqual([{ id: 'Cedro', name: 'Cedro', capacity: '6', pricePerPlace: '70', mealsIncluded: false, linenIncluded: false }]);
  });

  it('builds contributions by membership, with each work\'s category', () => {
    const values = {
      ...initialEventForm,
      titleEn: 'Stella Azzurra',
      totalSlots: '40',
      worksMode: 'byMembership' as const,
      rateItaliaCura: '30',
      rateItaliaOfficial: '20',
      rateForeignCura: '40',
      rateForeignOfficial: '25',
      rateVisitor: '50',
      works: [{ id: 'w1', labelEn: 'Cure', labelPt: '', labelEs: '', labelIt: '', dateTime: '2026-09-25T19:00', category: 'cura' as const }]
    };
    const input = buildEventInput(values);
    expect(input.pricing.worksMode).toBe('byMembership');
    expect(input.pricing.membershipRates).toEqual({ italia: { cura: 30, official: 20 }, foreign: { cura: 40, official: 25 }, visitor: 50 });
    expect(input.works[0].category).toBe('cura');
    expect(validateEventInput(input)).toBeNull();
    // An empty rate is refused.
    expect(validateEventInput(buildEventInput({ ...values, rateVisitor: '' }))).toBe('pricing');
    // Round trip.
    const back = prefillEventForm({ ...input, id: input.slug });
    expect(back).toMatchObject({ worksMode: 'byMembership', rateVisitor: '50', rateForeignOfficial: '25' });
    expect(back.works[0].category).toBe('cura');
    // Charged by count, works carry no category and there are no membership rates.
    const byCount = buildEventInput({ ...values, worksMode: 'byCount' });
    expect(byCount.pricing.membershipRates).toBeUndefined();
    expect(byCount.works[0].category).toBeUndefined();
  });
});
