import { describe, expect, it } from 'vitest';

import { newRoomId, slugify, validateEventInput, type EventInput } from './events';

function baseInput(overrides: Partial<EventInput> = {}): EventInput {
  return {
    title: { pt: 'Encontro', en: 'Gathering', es: '', it: '' },
    slug: 'encontro-2026',
    status: 'draft',
    kind: 'multi',
    capacityMode: 'total',
    totalSlots: 80,
    cautionDepositRate: 0.3,
    payment: {},
    works: [{ id: 'w1', label: { pt: '', en: 'Work', es: '', it: '' }, dateTime: '2026-09-25T19:00' }],
    pricing: {
      lodgingNightRate: 70,
      mealsNightRate: 30,
      extraLinen: 20,
      worksByCount: { anyone: [0, 100], initiated: [0, 80], iceflu: [0, 60] }
    },
    ...overrides
  };
}

describe('slugify', () => {
  it('lowercases, strips accents, and dashes separators', () => {
    expect(slugify('Encontro Europeu 2026!')).toBe('encontro-europeu-2026');
    expect(slugify('Reunião de Concentração')).toBe('reuniao-de-concentracao');
    expect(slugify('  multiple   spaces  ')).toBe('multiple-spaces');
  });
});

describe('newRoomId', () => {
  it('is the name, so that it reads as the type even once the type is gone', () => {
    for (const name of ['Camera 3-4 posti', 'Camera n. 3', 'Quarto duplo (com banheiro)', '_camera_']) expect(newRoomId(name, [])).toBe(name);
  });

  it('is one Firestore and the rules accept, whatever the name', () => {
    expect(newRoomId('Camera 3/4 posti', [])).toBe('camera-3-4-posti');
    expect(newRoomId('__camera__', [])).toBe('camera');
    for (const name of ['/', '.', '..', '____']) expect(newRoomId(name, [])).toBe('quarto');
    for (const name of ['x'.repeat(121), 'x/'.repeat(121)]) {
      const taken = [newRoomId(name, [])];
      expect(newRoomId(name, taken).length).toBeLessThanOrEqual(120);
    }
  });

  it('never repeats one already taken', () => {
    expect(newRoomId('Tenda', ['Tenda'])).toBe('Tenda 2');
    expect(newRoomId('Tenda', ['Tenda', 'Tenda 2', ''])).toBe('Tenda 3');
  });
});

describe('validateEventInput', () => {
  it('accepts a well-formed event', () => {
    expect(validateEventInput(baseInput())).toBeNull();
  });

  it('rejects a fully empty title', () => {
    expect(validateEventInput(baseInput({ title: { pt: '', en: '', es: '', it: '' } }))).toBe('title');
  });

  it('rejects a non-slug slug', () => {
    expect(validateEventInput(baseInput({ slug: 'Encontro 2026' }))).toBe('slug');
  });

  it('validates total capacity', () => {
    expect(validateEventInput(baseInput({ capacityMode: 'total', totalSlots: 0 }))).toBe('capacity');
  });

  it('validates room capacity', () => {
    expect(validateEventInput(baseInput({ capacityMode: 'rooms', totalSlots: undefined, rooms: [] }))).toBe('capacity');
    expect(
      validateEventInput(baseInput({ capacityMode: 'rooms', totalSlots: undefined, rooms: [{ id: 'A', name: 'A', capacity: 6, pricePerPlace: 40 }] }))
    ).toBeNull();
    // People choose a type by its name, so names cannot repeat.
    expect(validateEventInput(baseInput({
      capacityMode: 'rooms', totalSlots: undefined, rooms: [{ id: 'A', name: 'A', capacity: 6, pricePerPlace: 40 }, { id: 'B', name: 'A', capacity: 2, pricePerPlace: 30 }]
    }))).toBe('capacity');
  });

  it('needs a price per place for every room type (requester\'s note, 2026-12-14)', () => {
    const rooms = (pricePerPlace?: number) => baseInput({ capacityMode: 'rooms', totalSlots: undefined, rooms: [{ id: 'A', name: 'A', capacity: 6, pricePerPlace }] });
    expect(validateEventInput(rooms())).toBe('pricing');
    expect(validateEventInput(rooms(-1))).toBe('pricing');
    expect(validateEventInput(rooms(0))).toBeNull();
  });

  it('with contributions by membership, needs every rate and every work\'s category', () => {
    const rates = { italia: { cura: 30, official: 20 }, foreign: { cura: 40, official: 25 }, visitor: 50 };
    const byMembership = (overrides: Partial<EventInput> = {}, membershipRates = rates) => baseInput({
      works: [{ id: 'w1', label: { pt: '', en: 'Work', es: '', it: '' }, dateTime: '2026-09-25T19:00', category: 'cura' }],
      pricing: { ...baseInput().pricing, worksMode: 'byMembership', membershipRates },
      ...overrides
    });
    expect(validateEventInput(byMembership())).toBeNull();
    expect(validateEventInput(byMembership({
      works: [{ id: 'w1', label: { pt: '', en: 'Work', es: '', it: '' }, dateTime: '2026-09-25T19:00' }]
    }))).toBe('workCategory');
    expect(validateEventInput(byMembership({}, { ...rates, visitor: -1 }))).toBe('pricing');
  });

  it('validates the caution deposit range', () => {
    expect(validateEventInput(baseInput({ cautionDepositRate: 1.5 }))).toBe('cautionDepositRate');
    expect(validateEventInput(baseInput({ cautionDepositRate: -0.1 }))).toBe('cautionDepositRate');
  });

  it('requires at least one work and exactly one for single-work events', () => {
    expect(validateEventInput(baseInput({ works: [] }))).toBe('works');
    expect(validateEventInput(baseInput({ works: [{ id: 'a', label: { pt: '', en: 'A', es: '', it: '' }, dateTime: '2026-09-25T' }] }))).toBe('works');
    expect(
      validateEventInput(
        baseInput({
          kind: 'single',
          works: [
            { id: 'a', label: { pt: '', en: 'A', es: '', it: '' }, dateTime: '2026-09-25T19:00' },
            { id: 'b', label: { pt: '', en: 'B', es: '', it: '' }, dateTime: '2026-09-26T19:00' }
          ]
        })
      )
    ).toBe('works');
    expect(validateEventInput(baseInput({ kind: 'single' }))).toBeNull();
  });
});
